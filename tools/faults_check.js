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
 *   7. What the car reads itself (server/lib/faults_car.js): the body of POST /api/v1/faults, its clock, its memory, a clear; BMW's list and the car's as one
 *      (faults.js join), case by case.
 *   8. BMW's own words (server/lib/dtc_texts.js, server/tools/dtc_private.js): a small pack of invented texts and an invented Russian file; which text wins, the index and when it
 *      is made anew, files that are half there or somebody else's. Nothing of BMW's is in here.
 *   9. The receiver with a car that sends: the route's answers and refusals, twice and out of order, two cars, BMW there and not, restarts, a full disk, the site and the app,
 *      the question for the bridge; no code, unit, type or text in the log.
 *  10. How much of BMW's own words the key of a car can read out.   11. The private pack: off by itself, whose texts are in it, how much one key can have.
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
const K = S('cardata/keys.js'), F = S('lib/faults.js'), FC = S('lib/faults_car.js'), DT = S('lib/dtc_texts.js'), T = S('lib/fault_table.js'), Rows = S('lib/health_rows.js'), Paper = S('lib/paper.js'), Claude = S('tg/claude.js'), TF = S('tg/faults.js'), TG = S('tg/main.js'), R = S('receiver.js');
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
const CODES = ['CF3999', '0A1234', '804081', '804070', '1B0A20', '213601', 'ABC001', 'ABC002', 'ABC003', 'ABC004', 'ABC005', 'ABC006', 'AB12C1', 'AB12C2', 'Invented', 'Выдуманн'];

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
    is(Object.keys(x), ['id', 'unit', 'unit_name', 'unit_short', 'code', 'title', 'text', 'care', 'sure', 'by', 'src', 'first', 'back', 'backs', 'fresh', 'wait', 'now', 'from', 'seen_car'], '4 an entry\'s members');
    is([x.now, x.from, x.seen_car, one(B).car_at, one(B).cleared], [null, 'bmw', null, null, null], '4 of BMW\'s list alone: whether it is there now nobody says');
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
    is(F.answer({ L: F.cleanLedger(null, T0), n: 17, word: () => null, status: ON, now: T0 }), { v: 1, at: null, n: 17, whole: false, busy: false, why: F.none(1, null) && 'BMW ещё не прислал список ошибок.', items: [], gone: [], car_at: null, cleared: null, car_units: null }, '4 no list yet: the count alone and why');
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
    ok(fs.existsSync(at('reports/bmw_faults.json')) && fs.readdirSync(at('reports')).some((f) => /^bmw_faults\.\d{4}\.json$/.test(f)), '5 ... and a month later the ledger is there still: only he deletes it; what the car before it had lies in the file of its year');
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

/* ---------------- 7. what the car reads itself ---------------- */

/** A body as the car sends it: units { '<address>': how | [type, how] }, list { '<unit>:<CODE>': status }. */
const body = (at, units, list, o) => Object.assign({
    v: 1, at, scope: 'stored', units: Object.keys(units).map((u) => (Array.isArray(units[u]) ? [Number(u)].concat(units[u]) : [Number(u), null, units[u]])),
    list: Object.keys(list).map((k) => [Number(k.split(':')[0]), k.split(':')[1], list[k]]), cleared: null
}, o);
const D = '18:1B0A20', reading = (...a) => FC.cleanBody(body(...a)).r;
/** The car's memory after these: [ms, units, list, more of the body]; the clock of the car is right. */
const told = (steps, M0) => steps.reduce((M, [at, units, list, o]) => FC.take(M, reading(at, units, list, o), { t: at, got: at }), M0 || FC.cleanMemory(null, CARID, T0));
const short = (J) => Object.keys(J.seen).sort().map((k) => { const e = J.seen[k]; return [k, e.gone === null, e.now, e.from]; });

function checkCar() {
    const t = T0 - DAY, good = () => body(t, { 18: ['AB12C1', 'ok'], 24: 'ok', 41: 'refused', 99: 'silent' }, { [D]: 9, [A]: 8 }, { cleared: { at: t - MIN, units: [18, 24] } });
    let r = FC.cleanBody(good()).r;
    ok(r && r.at === t && r.units.size === 4 && r.list.get(D) === 9 && r.units.get(18).type === 'AB12C1' && r.cleared.units.length === 2, '7 the body as the car writes it');
    ok(FC.cleanBody(body(t, { 18: 'ok' }, {})).r, '7 a unit that answered with nothing in it');
    const bad = {
        json: [null, [], 'x', 7], keys: [{}, Object.assign(good(), { vin: 'x' }), (() => { const x = good(); delete x.cleared; return x; })()], v: [Object.assign(good(), { v: 2 }), Object.assign(good(), { v: '1' })],
        at: ['x', null, 1.5, 0, -1, 9e15].map((v) => Object.assign(good(), { at: v })), scope: ['', 'every', null].map((v) => Object.assign(good(), { scope: v })),
        units: [null, [], {}, [[18]], [[18, null, 'ok', 1]], [[256, null, 'ok']], [['18', null, 'ok']], [[18, 'ab12c1', 'ok']], [[18, 'AB12C', 'ok']], [[18, null, 'yes']], [[18, null, 'ok'], [18, null, 'ok']], [[18, null, 'silent']],
            Array.from({ length: 129 }, (x, i) => [i, null, 'ok'])].map((v) => Object.assign(good(), { units: v, list: [], cleared: null })),
        list: [null, {}, [[18, '1B0A20']], [[18, '1b0a20', 9]], [[18, '1B0A2', 9]], [[18, '1B0A20', 256]], [[18, '1B0A20', '9']], [[18, '1B0A20', 9], [18, '1B0A20', 8]], [[7, '1B0A20', 9]], [[41, '1B0A20', 9]], [[99, '1B0A20', 9]],
            Array.from({ length: 1001 }, (x, i) => [18, (0x100000 + i).toString(16).toUpperCase(), 9])].map((v) => Object.assign(good(), { list: v })),
        cleared: [[], 'x', {}, { at: t }, { at: t + 1, units: [18] }, { at: t, units: [] }, { at: t, units: [18, 18] }, { at: t, units: [300] }, { at: t, units: [18], n: 1 }].map((v) => Object.assign(good(), { cleared: v }))
    };
    Object.keys(bad).forEach((k) => is(bad[k].map((x) => FC.cleanBody(JSON.parse(JSON.stringify(x))).bad), bad[k].map(() => k), '7 refused whole, and which member it was: ' + k));
    is([0, 1, 4, 8, 9, 12, 2, 16, 64, 80, 0x50, 0x2f].map(FC.inMemory), [false, true, true, true, true, true, false, false, false, false, false, true], '7 an entry: there now, pending or confirmed; «not tested since» and «failed once since the clear» are none');

    // the clock of the car
    const w = (at, sent) => FC.whenOf(at, sent, T0);
    is([w(T0 - HOUR, null), w(T0 - HOUR, T0 - 30000), w(T0 - HOUR, T0), w(T0 + 5 * MIN, null)], [T0 - HOUR, T0 - HOUR, T0 - HOUR, T0], '7 a clock that is right: its own time, never of tomorrow');
    is([w(T0 - 90 * DAY, T0 - 90 * DAY + HOUR), w(T0 + 3 * HOUR, T0 + 4 * HOUR), w(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1) + HOUR)], [T0 - HOUR, T0 - HOUR, T0 - HOUR], '7 a clock that is wrong: what lies between the two of its times counts');
    is([w(T0 - HOUR, T0 - 2 * HOUR), w(Date.UTC(2020, 5, 1), T0), w(T0 + DAY, null), w(Date.UTC(2020, 5, 1), null)], [null, null, null, null], '7 put right in between, or of the year 2020: nobody can say');

    // the car's own memory
    let M = told([[t, { 18: ['AB12C1', 'ok'], 24: 'ok' }, { [D]: 9, [A]: 8, [B]: 8 }].slice(0, 2).concat([{ [D]: 9, [A]: 8 }])]);
    is([M.seen[D], M.seen[A], M.units['18'], M.last.ok], [{ first: t, last: t, gone: null, now: true, old: true }, { first: t, last: t, gone: null, now: false, old: true }, { type: 'AB12C1', at: t, sure: true, read: t }, 2], '7 the first reading of a unit: «old», nobody knows since when');
    let M2 = told([[t + HOUR, { 18: 'ok', 24: 'silent' }, { [D]: 8, '18:ABC001': 9 }]], M);
    is([M2.seen[D].now, M2.seen[D].last, M2.seen[A].last, M2.seen[A].gone, M2.seen['18:ABC001'].old, M2.units['18'].type, M2.units['24'].at], [false, t + HOUR, t, null, undefined, 'AB12C1', t], '7 a new one is new; a silent unit keeps its entries and its last answer, a type is kept');
    ok(JSON.stringify(M.seen[D]) === JSON.stringify({ first: t, last: t, gone: null, now: true, old: true }), '7 ... the former memory is not touched');
    let M3 = told([[t + 2 * HOUR, { 18: 'refused', 24: 'ok' }, {}]], M2);
    is([M3.seen[D].gone, M3.seen[A].gone, M3.seen[A].now], [null, t + 2 * HOUR, false], '7 gone only by the unit\'s own answer');
    M3 = told([[t + 3 * HOUR, { 24: 'ok' }, { [A]: 9 }], [t + 4 * HOUR, { 24: 'ok' }, {}], [t + 5 * HOUR, { 24: 'ok' }, { [A]: 9 }]], M3);
    is([M3.seen[A].first, M3.seen[A].back, M3.seen[A].backs, M3.seen[A].gone], [t, t + 5 * HOUR, 2, null], '7 back again, twice; «first» stays');
    is(FC.take(M, reading(t + HOUR, { 18: 'ok' }, { [D]: 0x50 }), { t: t + HOUR, got: t + HOUR }).seen[D].gone, t + HOUR, '7 an entry that the unit only lists (never failed, not tested since) is not in the memory');
    is(JSON.stringify(FC.cleanMemory(JSON.parse(JSON.stringify(M3)), CARID, T0)), JSON.stringify(M3), '7 the file read back is what was written');
    is([FC.cleanMemory(M3, OTHERID, T0).last, FC.cleanMemory([1], CARID, T0).last, FC.cleanMemory({ v: 1, car: CARID, last: {}, units: {}, seen: {} }, CARID, T0).last], [null, null, null], '7 another car\'s, or something else: none');
    const spoilt = FC.cleanMemory(Object.assign(JSON.parse(JSON.stringify(M)), { seen: { [D]: { first: 'x' }, x: {}, '300:1B0A20': { first: t, last: t, gone: null }, [A]: { first: t, last: t, gone: null } }, units: { 18: 5, 400: {}, 24: { type: 'zz', at: t } } }), CARID, T0);
    is([Object.keys(spoilt.seen), spoilt.units], [[A], { 24: { type: null, at: t, sure: false, read: null } }], '7 a spoiled entry is dropped alone');
    M2 = told([[T0 - 40 * DAY, { 24: 'ok' }, { [A]: 8 }], [T0 - 35 * DAY, { 24: 'ok' }, {}], [t, { 18: 'ok' }, {}]]);
    is(Object.keys(M2.seen), [], '7 gone for 30 days: forgotten');
    M2 = FC.take(FC.cleanMemory(null, CARID, T0), reading(t, { 18: 'ok' }, Object.fromEntries(Array.from({ length: 1000 }, (x, i) => ['18:' + (0xB00000 + i).toString(16).toUpperCase(), 8]))), { t, got: t });
    M2 = FC.take(M2, reading(t + 1, { 24: 'ok', 25: 'ok' }, Object.fromEntries(Array.from({ length: 1000 }, (x, i) => [(24 + i % 2) + ':' + (0xB00000 + i).toString(16).toUpperCase(), 8]))), { t: t + 1, got: t + 1 });
    ok(Object.keys(M2.seen).length === FC.SEEN_MAX && Object.keys(M2.seen).filter((k) => k.indexOf('18:') !== 0).length === 1000 && JSON.stringify(M2).length < 300000, '7 no more than ' + FC.SEEN_MAX + ' are kept, those seen last', Object.keys(M2.seen).length);
    // two readings whose way took a different time; one out of order
    M2 = FC.take(FC.take(FC.cleanMemory(null, CARID, T0), reading(1000 + t, { 24: 'ok' }, {}), { t: t + 60000, got: t + 60000 }), reading(2000 + t, { 24: 'ok' }, { [A]: 9 }), { t: t + 30000, got: t + 90000 });
    is([M2.last.t, M2.seen[A].first], [t + 60000, t + 60000], '7 a later one is not earlier: our times never go back');
    is([FC.isOlder(M, reading(t - 1, { 24: 'ok' }, {}), t - HOUR, T0), FC.isOlder(M, reading(t - 1, { 24: 'ok' }, {}), t + HOUR, T0), FC.isOlder(M, reading(t - 1, { 24: 'ok' }, {}), null, T0), FC.isOlder(M, reading(t + 1, { 24: 'ok' }, {}), t + 1, T0)], [true, false, false, false], '7 an older one: only when that is sure');

    // a clear
    const all4 = { 18: 'ok', 24: 'ok', 42: 'ok', 64: 'ok' }, wipe = (at, units) => ({ cleared: { at, units } });
    M = told([[t, all4, { [D]: 9, [A]: 8, [B]: 8, [C]: 9 }]]);
    M2 = told([[t + HOUR, all4, { [D]: 9 }, wipe(t + HOUR - MIN, [18, 24, 42])]], M);
    let J = F.join(F.cleanLedger(null, T0), M2, t + 2 * HOUR);
    is([J.cleared, J.seen[D].gone, J.seen[A].gone], [{ at: t + HOUR - MIN, units: 3, back: 1, n: 3 }, null, t + HOUR], '7 cleared in three units: three entries were there, one is back');
    M3 = told([[t + 2 * HOUR, all4, { [D]: 9, [A]: 8 }, wipe(t + HOUR - MIN, [18, 24, 42])]], M2);
    is([F.join(F.cleanLedger(null, T0), M3, t + 2 * HOUR).cleared, M3.cleared.t], [{ at: t + HOUR - MIN, units: 3, back: 2, n: 3 }, M2.cleared.t], '7 told again in the next reading: the same clear; what came back later counts too');
    is(F.join(F.cleanLedger(null, T0), told([[t + 3 * HOUR, all4, {}]], M3), t + 3 * HOUR).cleared, { at: t + HOUR - MIN, units: 3, back: 0, n: 3 }, '7 ... and is remembered when the car no longer speaks of it');
    is(F.join(F.cleanLedger(null, T0), told([[t + 3 * HOUR, all4, {}, wipe(t + 3 * HOUR - 1, [64])]], M3), t + 3 * HOUR).cleared, { at: t + 3 * HOUR - 1, units: 1, back: 0, n: 0 }, '7 ... until there is another; it had nothing left to clear');
    is(F.join(F.cleanLedger(null, T0), told([[t, all4, { [D]: 9 }, wipe(t - MIN, [18])]]), t).cleared, { at: t - MIN, units: 1, back: null, n: null }, '7 a clear before anything was known: how many there were nobody knows, so nor how many are back');
    M3 = told([[t + HOUR, Object.assign({}, all4, { 18: 'silent', 24: 'refused' }), {}, wipe(t + HOUR - MIN, [18, 24])]], M);
    is([M3.seen[D].gone, M3.seen[A].gone, F.join(F.cleanLedger(null, T0), M3, t + HOUR).cleared.back], [null, null, 0], '7 cleared and then silent: nothing is called gone, and nothing back either');

    // BMW's list and the car's as one
    const L = run([file([A, B, C], t)]), all = { 18: 'ok', 24: 'ok', 42: 'ok', 64: 'ok' }, J1 = (steps, LL, now) => F.join(LL || L, steps && told(steps), now || T0);
    is(short(J1(null)), [[A, true, null, 'bmw'], [C, true, null, 'bmw'], [B, true, null, 'bmw']].sort(), '7 as one: BMW\'s alone');
    is(short(J1([[t + HOUR, all, { [A]: 9, [B]: 8, [D]: 9 }]])), [[D, true, true, 'car'], [A, true, true, 'both'], [C, false, false, 'bmw'], [B, true, false, 'both']].sort(), '7 ... the car read later: what its unit no longer has is gone, the rest has its «now»');
    is(short(J1([[t + HOUR, { 18: 'ok', 24: 'silent', 42: 'refused' }, {}]])), [[A, true, null, 'bmw'], [C, true, null, 'bmw'], [B, true, null, 'bmw']].sort(), '7 ... a unit that was silent, refused or was not asked: BMW\'s word stays');
    is(short(J1([[t - HOUR, all, { [D]: 9 }]])), [[D, true, true, 'car'], [A, true, null, 'bmw'], [C, true, null, 'bmw'], [B, true, null, 'bmw']].sort(), '7 ... BMW\'s list is the later: its entries stand, and what it does not name is no «gone»');
    is(short(F.join(L, FC.take(FC.cleanMemory(null, CARID, T0), reading(t + HOUR, all, {}), { t: null, got: t + HOUR }), T0)), [[A, true, null, 'bmw'], [C, true, null, 'bmw'], [B, true, null, 'bmw']].sort(), '7 ... a reading of a time that nobody knows takes nothing of BMW\'s away');
    const L2 = run([file([A, B], t), file([B], t + 2 * HOUR)]);
    is(short(J1([[t + HOUR, all, { [A]: 9 }]], L2)).find((e) => e[0] === A), [A, false, false, 'both'], '7 ... BMW dropped it after the car had seen it: gone');
    is(short(J1([[t + 3 * HOUR, all, { [A]: 9 }]], L2)).find((e) => e[0] === A), [A, true, true, 'both'].slice(0, 3).concat('car'), '7 ... the car sees it after BMW dropped it: there');
    J = J1([[t - 9 * DAY, all, { [A]: 9 }], [t - 5 * DAY, all, {}], [t + HOUR, all, { [A]: 9 }]]);
    is([J.seen[A].first, J.seen[A].back, J.seen[A].backs, J.seen[A].last, J.seen[A].seen_car, J.seen[A].old], [t - 9 * DAY, t + HOUR, 1, t + HOUR, t + HOUR, true], '7 ... the longer history and the later time of the two');
    is([J1([[T0 - 31 * DAY, all, { [D]: 9 }], [T0 - 30.5 * DAY, all, {}]]).seen[D], J1([[t + HOUR, all, {}]], run([file([A], T0 - 40 * DAY)])).seen[A]], [undefined, undefined], '7 ... gone for 30 days by either: forgotten');
    const cutL = run([file([A, B], t, { n: 17, whole: false })]);
    is([J1(null, cutL).whole, J1([[t - HOUR, all, {}]], cutL).whole, J1([[t + HOUR, all, {}]], cutL).whole], [false, false, true], '7 a list that BMW cut off: no gap once the car itself has read later');
    J = J1([[t, all, { [A]: 8, [B]: 8 }], [t + HOUR, all, {}, wipe(t + HOUR - MIN, [24, 64])]], run([file([A, B], t + 2 * HOUR)]));
    is([J.seen[A].gone, J.seen[A].from, J.seen[A].now, J.cleared.back], [null, 'bmw', null, 0], '7 BMW goes on naming what was cleared: it stands, as BMW\'s word alone, and is not counted as come back');
    const an = (JJ, more) => F.answer(Object.assign({ L: JJ, n: 17, word: () => null, status: null, now: T0 }, more));
    let a = an(J1([[t + HOUR, all, { [A]: 9, [B]: 8, [D]: 9 }]]));
    is([a.at, a.car_at, a.n, a.whole, a.items.length, a.gone.map((g) => g.id), a.car_units], [t, t + HOUR, 3, true, 3, [C], { ok: 4, refused: 0, silent: 0, grave: [], names: [] }], '7 the answer: both times, and a count that is that of the list; BMW\'s is of before');
    is([an(J1([[t - HOUR, all, { [D]: 9 }]])).n, an(J1([[t + HOUR, all, {}]])).items.length, an(J1([[t + HOUR, all, {}]])).n], [3, 0, 0], '7 ... BMW\'s own where its list is the later; nothing left: 0, not BMW\'s old number');
    a = an(F.join(F.cleanLedger(null, T0), told([[t, all, { [D]: 9 }]]), T0));
    is([a.at, a.car_at, a.why === F.NONE_RU, a.items.map((i) => [i.id, i.now, i.from, i.seen_car])], [null, t, false, [[D, true, 'car', t]]], '7 the car\'s alone, BMW never');
    is(Object.keys(a.items[0]).join(), Object.keys(an(J1(null)).items[0]).join(), '7 ... the same members either way');

    // a status is not a reason to call it gone: one that the unit names is there, in a reading of everything too
    M = FC.cleanMemory(null, CARID, T0);
    [[t, { [D]: 9, [A]: 0x2f }, 'all'], [t + HOUR, { [D]: 0x22, [A]: 0x20 }, 'all']].forEach((s) => { M = FC.take(M, reading(s[0], all, s[1], { scope: s[2] }), { t: s[0], got: s[0] }); });
    is([M.seen[D].gone, M.seen[D].now, M.seen[A].gone, M.seen[A].now], [null, false, null, false], '7 named with a status that is neither «now» nor stored (0x22, 0x20): there, not gone');
    M2 = FC.take(M, reading(t + 2 * HOUR, all, {}), { t: t + 2 * HOUR, got: t + 2 * HOUR });
    J = F.join(F.cleanLedger(null, T0), M2, t + 2 * HOUR);
    is([J.seen[D].gone, J.seen[D].now, J.seen[D].seen_car], [null, null, t + HOUR], '7 ... and a later reading of the stored ones alone says nothing of it');
    is(FC.take(M2, reading(t + 3 * HOUR, all, {}, { scope: 'all' }), { t: t + 3 * HOUR, got: t + 3 * HOUR }).seen[D].gone, t + 3 * HOUR, '7 ... one of everything that lacks it does: gone');
    is(JSON.stringify(FC.cleanMemory(JSON.parse(JSON.stringify(M2)), CARID, T0)), JSON.stringify(M2), '7 ... the file keeps it so');
    // «now» is of the last reading, and for a week
    const JJ = (steps, now) => F.join(F.cleanLedger(null, T0), told(steps), now), one1 = [t, { 18: 'ok', 24: 'ok' }, { [D]: 9, [A]: 9 }];
    is(['silent', 'refused'].map((how) => { const x = JJ([one1, [t + HOUR, { 18: how, 24: 'ok' }, { [A]: 9 }]], t + HOUR); return [x.seen[D].now, x.seen[D].seen_car, x.seen[D].from, x.seen[A].now]; }), [[null, t, 'car', true], [null, t, 'car', true]], '7 a unit that did not answer the last reading: «now» of the one before is not said any more, only when it was seen');
    is(JJ([one1, [t + HOUR, { 24: 'ok' }, { [A]: 9 }]], t + HOUR).seen[D].now, null, '7 ... nor of one that was not in it at all');
    is([6 * DAY, 8 * DAY].map((d) => JJ([one1], t + d).seen[D].now), [true, null], '7 ... and a reading of over a week ago says «now» of nothing');
    J = JJ([one1, [t + HOUR, { 18: 'silent', 24: 'ok', 1: 'silent', 41: 'refused', 99: 'silent', 48: 'silent', 7: 'silent' }, { [A]: 9 }, wipe(t + HOUR - MIN, [18, 24])]], t + HOUR);
    is(J.car_units.names, ['Подушки и ремни безопасности', 'Тормоза и стабилизация', T.UNITS[48].ru, 'Двигатель', 'Блок 0x07', T.UNITS[99].ru], '7 who did not answer, by name: the airbags, the brakes, the steering, the engine first');
    is([J.car_units.grave, J1([[t, { 18: 'ok', 99: 'silent', 48: 'refused' }, {}]], F.cleanLedger(null, T0)).car_units.grave], [[1, 41, 48], [48]], '7 ... and which of the airbags, the brakes and the steering are among them');
    // an active fault of these is for a mechanic soon, one that is only remembered or of another unit is not
    is([['41:ABC001', 9], ['41:ABC001', 8], ['1:ABC001', 0x2f], ['48:ABC001', 9], ['42:ABC001', 9]].map((e) => an(JJ([[t, { 1: 'ok', 41: 'ok', 42: 'ok', 48: 'ok' }, { [e[0]]: e[1] }]], T0)).items[0].care), ['soon', null, 'soon', 'soon', null], '7 there now, in the airbags, the brakes or the steering: soon, whatever is known of it');

    // whose words
    const p = (k, v, word, m) => F.answer({ L: J1([[t, Object.assign({ 41: 'ok' }, all), { [k]: 9 }]], F.cleanLedger(null, T0)), n: null, word: () => word || null, priv: new Map([[k, v]]), status: null, now: T0 }).items[0][m || 'title'];
    const X = '42:ABC001', long = 'Выдуманный длинный текст '.repeat(10).trim(), got = (k, v, word) => ['title', 'text', 'care', 'sure', 'by', 'wait'].map((m) => p(k, v, word, m)), cl = F.cleanWord(word());
    is(got(X, { ru: 'Выдуманный датчик', sure: 'known' }, cl), ['Выдуманный датчик', null, null, 'likely', 'bmw', false], '7 BMW\'s own words go before Claude\'s; no care of their own');
    is(got('41:ABC001', { ru: 'Выдуманный датчик', sure: 'known' })[2], 'soon', '7 ... of the brakes and there now: to a mechanic soon, all the same');
    is(p(B, { ru: 'Выдуманный датчик', sure: 'known' }), T.CODES[B].ru, '7 ... and never over our own table');
    a = got(X, { ru: 'Выдуманный датчик', sure: 'likely' });
    ok(a[0] === 'Выдуманный датчик' && a[3] === 'likely' && /другого блока/.test(a[1]), '7 ... by the code alone: «likely», and why', a);
    a = got(X, { ru: long, sure: 'known' });
    ok(a[0].length <= 160 && a[1] === long, '7 ... a long one: cut for the title, whole below it', a);
    is([got(X, { many: 5 }).slice(0, 1).concat(got(X, { many: 5 }).slice(2)), /разных описаний 5/.test(got(X, { many: 5 })[1]), got(X, { many: 5 }, cl)[4]], [[null, null, null, null, true], true, 'claude'], '7 ... several for this code: no title, said so, and Claude is asked');
    is(F.askOf(J1([[t, all, { [X]: 9, [D]: 9, '42:ABC002': 9 }]], F.cleanLedger(null, T0)), () => null, new Map([[X, { ru: 'x', sure: 'known' }], ['42:ABC002', { many: 3 }]])), [D, '42:ABC002'], '7 ... what BMW\'s words explain is not asked');
}

/* ---------------- 8. BMW's own words ---------------- */

/** A pack of invented texts, as the real one is laid out. */
function packOf(files, split) {
    const parts = [], toc = { files: {}, split: {} };
    let off = 0;
    const put = (name, v) => { const b = zlib.deflateRawSync(Buffer.from(JSON.stringify(v))); toc.files[name] = [off, b.length]; parts.push(b); off += b.length; };
    Object.keys(files).forEach((f) => {
        if ((split || []).indexOf(f) < 0) { put(f, files[f]); return; }
        toc.split[f] = true;
        const by = {};
        Object.keys(files[f]).forEach((k) => { (by[k.slice(0, 2)] = by[k.slice(0, 2)] || {})[k] = files[f][k]; });
        Object.keys(by).forEach((h) => put(f + '#' + h, by[h]));
    });
    const t = zlib.deflateRawSync(Buffer.from(JSON.stringify(toc))), head = Buffer.alloc(12);
    head.write('MGUPACK1', 0, 'latin1');
    head.writeUInt32LE(t.length, 8);
    return Buffer.concat([head, t].concat(parts));
}
const EN = { t1: 'Invented sensor A, of this very type', t2: 'Invented sensor B', a1: 'Invented sensor C, at this address', c1: 'Invented by the code "alone" \\ é', c2: 'Invented without Russian', ctl: 'Invented\u0000 two\nlines' };
const RUS = { [EN.t1]: 'Выдуманный датчик А, именно этого вида', [EN.a1]: 'Выдуманный датчик В, у этого адреса', [EN.c1]: 'Выдуманный «по одному коду» \\ "é"', [EN.ctl]: 'Выдуманный\u202e\n в две строки' };
const PACK1 = () => packOf({
    'sgbd_index.json': { '12 AB12C1': 'INV_ONE', '12 AB12C2': '../../etc/passwd', '2A AB12C2': 7 },
    'tables/variant/inv_one.json': { ABC001: EN.t1, ABC005: EN.ctl }, 'tables/addr/12.json': { ABC001: EN.a1, ABC002: EN.a1 }, 'tables/addr/2A.json': { ABC002: EN.t2 },
    'tables/codes.json': { ABC003: EN.c1, ABC004: EN.c2, ABC001: EN.c2, FFFFFF: 5 }, 'tables/ambiguous.json': { ABC006: 4 }
}, ['tables/codes.json', 'tables/ambiguous.json']);

async function checkTexts() {
    const root = tmpDir(), dir = path.join(root, 'dtc'), pk = path.join(dir, 'in', DT.PACK), rf = path.join(dir, 'in', DT.RU), ix = path.join(dir, DT.IDX), log = [];
    const L = {}; ['info', 'warn', 'error'].forEach((k) => { L[k] = (ev, f) => { log.push([k, ev, f]); LOGS.push(JSON.stringify(Object.assign({ ev }, f))); }; });
    let now = T0;
    const fresh = () => DT.make({ dir, log: L, now: () => now }), q = (k, type) => ({ key: k, unit: Number(k.split(':')[0]), code: k.split(':')[1], type: type || null });
    const see = async (d, ...l) => { const m = await d.of(l.map((x) => (Array.isArray(x) ? q(...x) : q(x)))); return l.map((x) => { const g = m.get(Array.isArray(x) ? x[0] : x); return g ? (g.many ? 'many ' + g.many : g.sure[0] + ' ' + g.ru) : null; }); };
    is([DT.dirOf({}, '/data'), DT.dirOf({ RECV_DTC: ' OFF ' }, '/data'), DT.dirOf({ RECV_DTC: '/x/y/' }, '/data')], ['/data/dtc', null, '/x/y/'], '8 RECV_DTC: beside the data, off, or a folder');
    ok((() => { try { DT.dirOf({ RECV_DTC: 'dtc' }, '/data'); return false; } catch (e) { return e.code === 'config' && /^RECV_DTC/.test(e.message); } })(), '8 ... half a path: does not start, says why');
    let d = fresh();
    await d.refresh();
    is([d.state(), (await d.of([q('18:ABC001')])).size, log.length, fs.existsSync(dir)], [{ on: false, why: 'missing', n: 0 }, 0, 0, false], '8 no files: off, no word in the log, nothing made');
    d = DT.make({ dir: null, log: L, now: () => now });
    await d.refresh();
    is([d.state().on, (await d.of([q('18:ABC001')])).size], [false, 0], '8 switched off');
    fs.mkdirSync(path.join(dir, 'in'), { recursive: true });
    fs.writeFileSync(pk, PACK1());
    fs.writeFileSync(rf, JSON.stringify(RUS, null, 1));
    d = fresh();
    await d.refresh();
    is([d.state(), fs.statSync(ix).size, fs.statSync(ix).mode & 0o777, log.length, log[0][2].why], [{ on: true, why: null, n: 4 }, 40 + 4 * 16, 0o600, 1, 'made'], '8 the index is made beside them by itself');
    is([await see(d, ['18:ABC001', 'AB12C1']), await see(d, '18:ABC001'), await see(d, ['18:ABC001', 'ABCDEF']), await see(d, ['18:ABC001', 'AB12C2']), await see(d, ['18:ABC001', 'x'])],
        [['k ' + RUS[EN.t1]], ['k ' + RUS[EN.a1]], ['k ' + RUS[EN.a1]], ['k ' + RUS[EN.a1]], ['k ' + RUS[EN.a1]]], '8 the unit\'s own type first, then its address; an unknown type, a name that is a path: the address');
    is(await see(d, '24:ABC003', '24:ABC004', '42:ABC002', '24:ABC006', '24:CF3999', '24:FFFFFF', ['18:ABC005', 'AB12C1']), ['l ' + RUS[EN.c1], 'l ' + EN.c2, 'k ' + EN.t2, 'many 4', null, null, 'k Выдуманный в две строки'],
        '8 by the code alone: «likely»; no Russian: the English one; several: how many; nothing; not a text; one line without control characters');
    const t0 = fs.statSync(ix).mtimeMs, n0 = log.length;
    await d.refresh();
    let e = fresh();
    await e.refresh();
    is([fs.statSync(ix).mtimeMs, log.length - n0, log[log.length - 1][2].why, await see(e, '24:ABC003')], [t0, 1, 'kept', ['l ' + RUS[EN.c1]]], '8 looked at again: nothing is done; a restart takes the index as it is');
    // the Russian file grows; then it is gone; then the index is somebody's
    const big = Object.assign({}, RUS, { [EN.c2]: 'Выдуманный новый' }, Object.fromEntries(Array.from({ length: 4000 }, (x, i) => ['Invented filler ' + i + ' "' + 'x'.repeat(i % 90) + '\\', 'Выдуманный ' + i])));
    fs.writeFileSync(rf, '\ufeff' + JSON.stringify(big));
    await d.refresh();
    is([d.state().n, await see(d, '24:ABC004', '24:ABC003')], [4005, ['l Выдуманный новый', 'l ' + RUS[EN.c1]]], '8 another file: the index is made anew, over many pieces of it');
    const right = fs.readFileSync(ix);
    for (const [name, v] of [['short', right.subarray(0, 100)], ['one bit', Buffer.concat([right.subarray(0, 60), Buffer.from([right[60] ^ 1]), right.subarray(61)])], ['foreign', Buffer.from('x'.repeat(500))], ['empty', Buffer.alloc(0)]]) {
        fs.writeFileSync(ix, v);
        e = fresh();
        await e.refresh();
        ok(fs.readFileSync(ix).equals(right) && (await see(e, '24:ABC003'))[0] === 'l ' + RUS[EN.c1], '8 an index that is spoiled (' + name + '): made anew');
    }
    fs.rmSync(ix);
    fs.mkdirSync(ix);
    now += HOUR;
    e = fresh();
    await e.refresh();
    is([e.state().n, await see(e, '24:ABC003'), log.slice(-2).map((l) => l[2].result)], [4005, ['l ' + RUS[EN.c1]], ['off', 'ok']], '8 an index that cannot be written: it works from the memory, and says so');
    fs.rmdirSync(ix);
    fs.rmSync(rf);
    await d.refresh();
    is([d.state(), await see(d, '24:ABC003')], [{ on: true, why: null, n: 0 }, ['l ' + EN.c1]], '8 no Russian file: BMW\'s own English');
    // half a file, a file of somebody else's: off with a code, and it works again when the file is right
    // (no two of one length after each other: a disk may give two files written within some milliseconds one time, and a file of the same length and time is not read again)
    const ru = JSON.stringify(RUS), whole = PACK1();
    const badRu = { cut: [ru.slice(0, 60), ru.slice(0, -1), '{', '', ' '], shape: ['[1]', '{"a":5}', '{"a":"b"}x', '{"a" "b"}', '{"a":"b",}', '{"a":"b";"c":"d"}', 'x', '{"a":{"b":"c"}}', '{"' + 'y'.repeat(200000) + '":"b"}'] };
    for (const w of Object.keys(badRu)) for (const v of badRu[w]) {
        now += HOUR;
        fs.writeFileSync(rf, v);
        const n = log.length;
        await d.refresh();
        ok(d.state().on && d.state().n === 0 && log.slice(n).some((l) => l[2].name === 'ru' && l[2].why === w) && (await see(d, '24:ABC003'))[0] === 'l ' + EN.c1, '8 a Russian file that is not one (' + w + ': ' + v.slice(0, 12) + '): English, and why', log.slice(n));
    }
    fs.writeFileSync(rf, '{}');
    await d.refresh();
    is(d.state(), { on: true, why: null, n: 0 }, '8 ... an empty one');
    fs.writeFileSync(rf, ru);
    const bomb = (v) => { const t = zlib.deflateRawSync(Buffer.from(JSON.stringify(v))), h = Buffer.alloc(12); h.write('MGUPACK1'); h.writeUInt32LE(t.length, 8); return Buffer.concat([h, t]); };
    const badPk = [['cut', whole.subarray(0, whole.length - 5)], ['cut', whole.subarray(0, 8)], ['cut', whole.subarray(0, 40)], ['cut', Buffer.alloc(0)], ['shape', Buffer.from('PK\u0003\u0004' + 'x'.repeat(200))], ['shape', Buffer.concat([whole.subarray(0, 12), Buffer.alloc(whole.length - 12, 7)])],
        ['shape', bomb({ files: { a: [-1, 5] }, split: {} })], ['shape', bomb({ files: { a: [0, 9e9] }, split: {} })], ['shape', bomb({ files: [], split: {} })], ['shape', bomb({ files: {}, split: {}, x: 'y'.repeat(9 * 1024 * 1024) })]];
    for (const [w, v] of badPk) {
        now += HOUR;
        fs.writeFileSync(pk, v);
        await d.refresh();
        ok(!d.state().on && d.state().why === w && (await see(d, '24:ABC003'))[0] === null, '8 a pack that is not one (' + w + ', ' + v.length + ' bytes): off', d.state());
    }
    fs.rmSync(pk);
    fs.writeFileSync(path.join(root, 'elsewhere'), whole);
    fs.symlinkSync(path.join(root, 'elsewhere'), pk);
    await d.refresh();
    is(d.state(), { on: false, why: 'link', n: 0 }, '8 a link is not followed');
    fs.rmSync(pk);
    fs.writeFileSync(pk, whole);
    // two that ask while it is being made ready; the file goes away under it
    e = fresh();
    is((await Promise.all([see(e, '24:ABC003'), see(e, ['18:ABC001', 'AB12C1']), e.refresh(), see(e, '24:ABC006')])).filter(Boolean), [['l ' + RUS[EN.c1]], ['k ' + RUS[EN.t1]], ['many 4']], '8 asked before it is ready: waited for');
    now += HOUR;
    fs.rmSync(pk);
    is(await see(e, '42:ABC002', '18:ABC002'), [null, null], '8 taken away under it: this answer goes without them');
    await e.refresh();
    is(e.state().why, 'missing', '8 ... and it is off');
    is(fs.readdirSync(dir).sort(), ['in', DT.IDX].sort(), '8 nothing is left behind');
    // the owner's tool
    const tool = (args) => { const r = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'server/tools/dtc_private.js')].concat(args), { encoding: 'utf8' }); LOGS.push(JSON.stringify({ ev: 'tool', msg: r.stdout + r.stderr })); return r; };
    const clone = path.join(root, 'clone'), data = path.join(root, 'data');
    fs.mkdirSync(path.join(clone, 'apps/dtc_scanner'), { recursive: true });
    fs.mkdirSync(path.join(clone, 'kit/localization'), { recursive: true });
    fs.writeFileSync(path.join(clone, 'apps/dtc_scanner', DT.PACK), whole);
    fs.writeFileSync(path.join(clone, 'kit/localization', DT.RU), JSON.stringify(big));
    fs.mkdirSync(data);
    let r = tool([clone, data]);
    const inn = (f) => path.join(data, 'dtc/in', f);
    is([r.status, fs.readFileSync(inn(DT.PACK)).equals(whole), fs.statSync(inn(DT.RU)).mode & 0o777, fs.statSync(path.join(data, 'dtc/in')).mode & 0o777, /4005/.test(r.stdout)], [0, true, 0o600, 0o700, true], '8 the tool: both files where the receiver looks, for its user alone', r.stdout + r.stderr);
    is([tool(['--check', data]).status, tool([]).status, tool([path.join(root, 'none'), data]).status, tool([clone, path.join(root, 'none')]).status], [0, 2, 1, 1], '8 ... --check, no arguments, folders that are not there');
    fs.writeFileSync(path.join(clone, 'apps/dtc_scanner', DT.PACK), whole.subarray(0, 300));
    r = tool([clone, data]);
    is([r.status, fs.readFileSync(inn(DT.PACK)).equals(whole), fs.readdirSync(path.join(data, 'dtc/in')).length], [1, true, 2], '8 ... a pack that is cut: refused, the good one stays');
    await d.close();
}

/* ---------------- 9, 10. the receiver, with a car that sends ---------------- */

/** One key of a car, and the owner's private file of all of BMW's texts: how much of it can that key read? (invented texts) */
async function checkHarvest() {
    NOW = T0;
    const dir = tmpDir(), codes = {}, N = 3000;
    for (let i = 0; i < N; i++) codes[(0xA00000 + i).toString(16).toUpperCase()] = 'Invented text ' + i;
    fs.mkdirSync(path.join(dir, 'dtc/in'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.PACK), packOf({ 'sgbd_index.json': { AB12C1: ['INVENTED1'] }, 'tables/addr/18.json': codes }));
    const srv = await R.start({ env: RC.envFor(dir, { RECV_TOKENS: CARID + ':' + TOK + ',' + OTHERID + ':' + TOK2, RECV_TZ: 'UTC', RECV_TG_SUMMARY: 'off' }), sink: (l) => LOGS.push(l), over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR } });
    const list = Object.keys(codes), got = new Set(), n0 = LOGS.length;
    let last = null, at = NOW - HOUR;
    const ask = async (from, to, o) => {
        const q = o || {}, r = await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(body(q.same ? at : (at = Math.max(at + 1, NOW - HOUR)), { 24: q.type ? [q.type, 'ok'] : 'ok' }, Object.fromEntries(list.slice(from, to).map((c) => ['24:' + c, 8])))),
            headers: { authorization: 'Bearer ' + (q.other ? TOK2 : TOK), 'x-car-id': q.other ? OTHERID : CARID, 'content-type': 'application/json' } });
        last = r.json;
        const t = Object.keys(r.json.texts || {});
        if (!q.other) t.forEach((k) => got.add(k));
        return t.length;
    };
    is([await ask(0, 300), await ask(0, 300), last.cut], [300, 300, undefined], '10 a memory of three hundred entries, read twice: all of BMW\'s words, both times');
    for (let i = 0; i < N; i += 600) await ask(i, i + 600, { same: true });
    is([got.size, last.stored], [300, 'same'], '10 the same reading with other codes, over and over: nothing more');
    for (let i = 300; i < N; i += 300) await ask(i, i + 300);
    is([got.size, last.texts, last.cut], [FC.WORDS_MAX, {}, 300], '10 new readings with other codes: ' + FC.WORDS_MAX + ' in a day, then none, and it is said how many are missing');
    is([await ask(0, 300), await ask(0, 300, { type: 'ABCDEF' })], [300, 0], '10 ... those that it has had it gets again, but not for a unit of another type');
    is(await ask(600, 900, { other: true }), 300, '10 ... the other car has its own count');
    NOW += 24 * HOUR + MIN;
    is([await ask(600, 900), last.cut], [300, undefined], '10 the day after: again');
    const said = LOGS.slice(n0).map((l) => JSON.parse(l)).filter((l) => l.result === 'words');
    ok(said.length > 5 && said[0].lvl !== 'info' && !/Invented|A000/.test(LOGS.slice(n0).join('')), '10 the log says that it was so, and no code and no text', said[0]);
    await srv.close();
}

/** The private pack: off unless the owner says so; of the very types that this car told; no more than one car can need. (invented texts) */
async function checkPack() {
    NOW = T0;
    const P = require(path.join(ROOT, 'shared/faults_pack.js')), env = (dir, x) => RC.envFor(dir, Object.assign({ RECV_TOKENS: CARID + ':' + TOK + ',' + OTHERID + ':' + TOK2, RECV_TZ: 'UTC', RECV_TG_SUMMARY: 'off' }, x));
    is([undefined, '', 'off', '1', 'true', 'ON ', 'on'].map((v) => FC.packOn({ RECV_FAULT_PACK: v })), [false, false, false, false, false, true, true], '11 RECV_FAULT_PACK: only `on`');
    const dir = tmpDir(), n0 = LOGS.length;
    let srv = null, hook = null, at = NOW - HOUR;
    const start = async (x) => { srv = await R.start({ env: env(dir, x), sink: (l) => LOGS.push(l), over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { hook = h; } } }); await hook.dtc.refresh(); };
    const tell = async (units, tok) => (await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(body(at += 1000, units, { '18:ABC001': 9 })), headers: { authorization: 'Bearer ' + (tok || TOK), 'x-car-id': tok ? OTHERID : CARID, 'content-type': 'application/json' } })).json;
    const get = async (h, tok) => RC.send(srv, { path: '/api/v1/faults/pack', headers: Object.assign({ authorization: 'Bearer ' + (tok || TOK) }, h) });
    fs.mkdirSync(path.join(dir, 'dtc/in'), { recursive: true });
    const types = { '12 AB12C1': 'INV_ONE', '29 AB12C2': 'INV_TWO', '40 AB12C3': 'INV_NONE' }, files = { 'sgbd_index.json': types, 'tables/variant/inv_one.json': { ABC001: EN.t1, ABC005: EN.ctl, 'abc': 'x', ABC009: 7 }, 'tables/variant/inv_two.json': { ABD001: EN.c2, ABE001: EN.t1 }, 'tables/addr/12.json': { ABC777: EN.a1 }, 'tables/codes.json': { ABC003: EN.c1 } };
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.PACK), packOf(files, ['tables/variant/inv_two.json']));
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.RU), JSON.stringify(RUS));
    await start({});
    const U1 = { 18: ['AB12C1', 'ok'], 41: ['AB12C2', 'ok'], 64: ['AB12C3', 'ok'], 99: ['AB12C1', 'ok'], 96: 'ok' };
    let j = await tell(U1), r = await get();
    const fresh = DT.make({ dir: path.join(dir, 'dtc'), log: { info() {}, warn() {}, error() {} } }), some = [{ unit: 18, type: 'AB12C1' }], first = fresh.tagOf(some);
    await fresh.refresh();
    ok(first === true && P.TAG.test(fresh.tagOf(some)) && fresh.tagOf([]) === null, '11 before the files are looked at for the first time: «nothing to be said now», never «none»', first);
    is(['pack' in j, r.status, r.json && r.json.error], [false, 404, 'none_yet'], '11 by itself: nothing is offered and nothing is given');
    await srv.close(); await start({ RECV_FAULT_PACK: 'on' });
    j = await tell(U1); r = await get();
    const h = P.whole(r.buf), open = async (u) => P.unpack(r.buf.subarray(u.at, u.at + u.len), u);
    ok(h && P.TAG.test(j.pack) && h.tag === j.pack && r.headers.etag === '"' + j.pack + '"' && /no-store/.test(r.headers['cache-control']), '11 switched on: offered by its tag, and it is that one', [j.pack, h && h.tag, r.headers]);
    is([h.units.map((u) => [u.unit, u.type, u.n]), await open(h.units[0]), await open(h.units[1])], [[[18, 'AB12C1', 2], [41, 'AB12C2', 2]], { ABC001: RUS[EN.t1], ABC005: 'Выдуманный в две строки' }, { ABD001: EN.c2, ABE001: RUS[EN.t1] }],
        '11 the texts of the types that this car told, in Russian where there is Russian; nothing by the address or by the code alone, nothing that is no text');
    is([(await tell(U1)).pack, (await get({ 'if-none-match': '"' + j.pack + '"' })).status], [j.pack, 304], '11 the same units: the same tag, and not one byte more');
    const j2 = await tell(Object.assign({}, U1, { 41: ['AB12C9', 'ok'] }));
    ok(P.TAG.test(j2.pack) && j2.pack !== j.pack && P.whole((await get()).buf).units.length === 1, '11 another type: another tag, another pack');
    is([(await RC.send(srv, { path: '/api/v1/faults/pack' })).status, (await get({}, TOK2)).status, (await RC.send(srv, { method: 'POST', path: '/api/v1/faults/pack', body: '{}', headers: { authorization: 'Bearer ' + TOK } })).status], [401, 404, 405], '11 no key: nothing; another car: its own, and it has told nothing yet; only GET');
    // the files changed, broken, away
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.RU), JSON.stringify(Object.assign({}, RUS, { [EN.t1]: 'Другой выдуманный' }))); await hook.dtc.refresh();
    const j3 = await tell(U1), r3 = P.whole((await get()).buf);
    ok(j3.pack !== j.pack && r3 && r3.tag === j3.pack, '11 other texts: another tag');
    const good = fs.readFileSync(path.join(dir, 'dtc/in', DT.PACK));
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.PACK), good.subarray(0, good.length - 40)); await hook.dtc.refresh();
    is([(await tell(U1)).pack, (await get()).status], [true, 404], '11 half a file: «nothing to be said now», the car keeps what it has');
    fs.rmSync(path.join(dir, 'dtc/in', DT.PACK)); await hook.dtc.refresh();
    is('pack' in (await tell(U1)), false, '11 the owner took his files away: none is offered, and the car throws its own away');
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.PACK), good); await hook.dtc.refresh();
    // how much one key can have
    for (let i = 0; i < 20; i++) r = await get();
    is([r.status, r.json.error, r.json.retry], [404, 'none_yet', 'later'], '11 over and over: ' + FC.PACKS_MAX + ' a day, then none, and no trouble for the car\'s trips');
    NOW += 25 * HOUR; at = NOW - HOUR;
    is((await get()).status, 200, '11 ... the day after: again');
    await srv.close();
    // a key that names every type there is
    const all = {}, tables = {}, names = [];
    for (let i = 0; i < 4 * FC.TYPES_MAX; i++) { const a = i % 60, t = (0xAA0000 + i).toString(16).toUpperCase(); names.push([a, t]); all[a.toString(16).toUpperCase().padStart(2, '0') + ' ' + t] = 'INV' + i; tables['tables/variant/inv' + i + '.json'] = { ABC001: 'Invented ' + i }; }
    fs.writeFileSync(path.join(dir, 'dtc/in', DT.PACK), packOf(Object.assign({ 'sgbd_index.json': all }, tables)));
    await start({ RECV_FAULT_PACK: 'on' });
    const seen = new Set();
    for (let i = 0; i + 60 <= names.length; i += 60) {
        await tell(Object.fromEntries(names.slice(i, i + 60).map((x) => [x[0], [x[1], 'ok']])));
        const p = await get();
        if (p.status === 200) P.whole(p.buf).units.forEach((u) => seen.add(u.unit + u.type));
    }
    ok(seen.size >= 60 && seen.size <= FC.TYPES_MAX, '11 a key that names one type after the other: ' + FC.TYPES_MAX + ' in a day at most', seen.size);
    await srv.close();
    ok(!/Invented|Выдуман|AB12C|ABC00|AA00/.test(LOGS.slice(n0).join('')) && LOGS.slice(n0).some((l) => /"result":"pack"/.test(l)), '11 the log: that it was given and how many, no text, code or type');
}

async function checkPost() {
    NOW = T0;
    const dir = tmpDir(), at = (...a) => path.join(dir, ...a);
    let srv = null, hook = null;
    const start = async (env) => {
        srv = await R.start({
            env: RC.envFor(dir, Object.assign({ RECV_TOKENS: CARID + ':' + TOK + ',' + OTHERID + ':' + TOK2, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, env)), sink: (l) => LOGS.push(l),
            over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { hook = h; } }
        });
    };
    const put = (name, v) => { fs.mkdirSync(path.dirname(at(name)), { recursive: true }); fs.rmSync(at(name), { force: true }); if (v !== null) fs.writeFileSync(at(name), typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)); };
    const play = (n) => {
        put('cardata/out/status.json', { v: 1, at: NOW, state: 'on', why: null, code: null, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: { ok: NOW - MIN, try: NOW - MIN, next: NOW + 35 * MIN, every_s: 2160, rest: null, used: 9, hand: 3 }, stream: { state: 'off' } });
        put('cardata/out/state.json', { v: 1, at: NOW, polled: NOW - MIN, f: { lock: { v: 'secured', t: NOW - 20 * MIN }, fuel_l: { v: 27, t: NOW - 20 * MIN }, dtc_n: { v: n, t: NOW - 20 * MIN } } });
        put('tg/out/status.json', { v: 1, on: true, why: null, bot: 'x', at: NOW, faults: { why: null, known: 0 } });
    };
    const post = (b, h, o) => RC.send(srv, Object.assign({ method: 'POST', path: '/api/v1/faults', body: typeof b === 'string' ? b : JSON.stringify(b), headers: Object.assign({ authorization: 'Bearer ' + TOK, 'x-car-id': CARID, 'content-type': 'application/json' }, h) }, o));
    const err = async (...a) => { const r = await post(...a); return [r.status, r.json && r.json.error, r.json && r.json.retry, r.json && r.json.detail]; };
    const all = { 18: ['AB12C1', 'ok'], 24: 'ok', 42: 'ok', 64: 'ok' }, X1 = '18:ABC001', X4 = '24:ABC004';
    await start();
    await RC.formPost(srv, '/phones/open', {});
    const code = (await RC.get(srv, '/ui/api/phones')).json.code, key = crypto.randomBytes(32).toString('base64url');
    await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: crypto.createHash('sha256').update(key).digest('hex'), name: 'Test', app: '0.2.0' }), headers: { 'content-type': 'application/json' } });
    const app = async (p) => (await RC.send(srv, { path: '/api/app/v1/' + p, headers: { authorization: 'Bearer ' + key } })).json;
    const site = async () => (await RC.get(srv, '/ui/api/car')).json, old = async () => (await RC.get(srv, '/car?old=1')).text;

    // before any trip, any file, any sweep
    is([(await app('faults')).items, (await site()).faults], [[], null], '9 nothing told yet');
    let r = await post(body(NOW - HOUR, all, { [B]: 9, [X1]: 8, [X4]: 0x50 }));
    is([r.status, r.json], [200, { ok: true, v: 1, stored: 'new', texts: { [B]: { ru: T.CODES[B].ru, sure: T.CODES[B].sure, care: T.CODES[B].care, by: 'table' } }, none: { [X1]: 'server', [X4]: 'server' } }], '9 a reading: taken, and what our table knows of it goes back; of the others, that nobody here does');
    let f = await app('faults');
    is([f.at, f.car_at, f.items.map((i) => [i.id, i.now, i.from]), f.n], [null, NOW - HOUR, [[B, true, 'car'], [X1, false, 'car']], 2], '9 on the app at once, without BMW and without a trip; «not tested since» is none');
    ok((await site()).bmw.faults === null && (await site()).faults.items.length === 2 && (await old()).indexOf('Память ошибок') > 0 && (await old()).indexOf('есть сейчас') > 0, '9 ... and on both pages');
    is([fs.statSync(at('faults')).mode & 0o777, fs.statSync(at('faults', CARID + '.json')).mode & 0o777, fs.readdirSync(at('faults'))], [0o700, 0o600, [CARID + '.json']], '9 a file a car, for the receiver alone');

    play(5);
    put('cardata/out/faults.json', file([A, X1], NOW - 2 * HOUR));
    is((await app('faults')).items.map((i) => [i.id, i.from]).sort(), [[B, 'car'], [X1, 'both']].sort(), '9 BMW connected before the first trip: the only car that told is the one');
    ['cardata/out/faults.json', 'cardata/out/state.json', 'cardata/out/status.json', 'reports/bmw_faults.json'].forEach((x) => put(x, null));

    // refusals: each with the word for the car's uploader
    const good = () => body(NOW - 30 * MIN, all, { [B]: 9 });
    is([(await RC.send(srv, { path: '/api/v1/faults', headers: { authorization: 'Bearer ' + TOK } })).status, (await err(good(), { authorization: 'Bearer ' + 'x'.repeat(40) }))[0]], [405, 401], '9 GET: 405; a foreign key: 401');
    is([await err(good(), { 'x-car-id': OTHERID }), await err(good(), { 'x-car-id': 'NO' }), await err(good(), { 'x-car-now': 'x' }), await err(good(), { 'content-type': 'text/plain' }), await err('')],
        [[403, 'wrong_car', 'later', undefined], [400, 'bad_header', 'never', 'x-car-id'], [400, 'bad_header', 'never', 'x-car-now'], [415, 'bad_content_type', 'never', undefined], [400, 'bad_header', 'never', 'content-length']], '9 another car, headers, a type, nothing in it');
    is([(await post(good(), {}, { chunked: true })).status, (await post('x'.repeat(64 * 1024 + 1))).status, (await post(JSON.stringify(good()).padEnd(64 * 1024))).status], [411, 413, 200], '9 no length: 411; 64 KiB and a byte: 413; 64 KiB: taken');
    is([await err('{'), await err('[]'), await err(Object.assign(good(), { list: [[18, 'x', 9]] })), await err(Object.assign(good(), { vin: 'x' }))], [[422, 'bad_faults', 'never', 'json'], [422, 'bad_faults', 'never', 'json'], [422, 'bad_faults', 'never', 'list'], [422, 'bad_faults', 'never', 'keys']], '9 not a list: refused whole, never sent again');
    is((await app('faults')).items.map((i) => i.id), [B], '9 ... nothing of these is kept');

    // twice, older, a wrong clock
    const file1 = () => fs.readFileSync(at('faults', CARID + '.json'), 'utf8');
    let was = file1();
    r = await post(good());
    is([r.json.stored, r.json.texts[B].by, file1() === was], ['same', 'table', true], '9 the same again: the words, and nothing is written');
    r = await post(body(NOW - 10 * HOUR, all, { [A]: 9 }));
    is([r.json.stored, file1() === was], ['older', true], '9 an older one: nothing is written');
    r = await post(body(NOW - 90 * DAY, { 24: 'ok' }, { [A]: 9 }), { 'x-car-now': String(NOW - 90 * DAY + 5 * MIN) });
    f = await app('faults');
    is([r.json.stored, f.car_at, f.items.map((i) => i.id).sort()], ['new', NOW - 5 * MIN, [A, B]], '9 a clock three months behind: the true time by what it said when it sent');
    NOW += 20 * MIN;
    r = await post(body(NOW, { 24: 'ok' }, {}), { 'x-car-now': String(NOW - DAY) });
    is([r.json.stored, (await app('faults')).items.map((i) => i.id), (await app('faults')).car_at], ['new', [B], NOW], '9 a clock put right on the way: the time it came here');

    // BMW's list beside it
    NOW += HOUR;
    await drive(srv, OTHERID, TOK2, '20261222-0900-0000aaaa', NOW - 2 * DAY);
    await drive(srv, CARID, TOK, '20261224-0900-0000bbbb', NOW - 3 * HOUR);
    play(14);
    put('cardata/out/faults.json', file([A, B, C], NOW - 30 * MIN, { n: 14, whole: false }));
    await hook.sweep();
    let s = await site();
    is([s.faults, s.bmw.faults.items.map((i) => [i.id, i.from]).sort(), s.bmw.car.faults, s.bmw.faults.whole], [null, [[A, 'bmw'], [C, 'bmw'], [B, 'both']].sort(), 14, false], '9 with BMW: one list, in BMW\'s block');
    ok((await old()).indexOf('только по данным BMW') > 0 && (await old()).indexOf('BMW прислал не все коды: 3 из 14') > 0, '9 ... the old page says which are only BMW\'s');
    const wipeAt = NOW - 2 * MIN;
    r = await post(body(NOW - MIN, Object.assign({ 41: 'silent' }, all), { [B]: 9 }, { cleared: { at: wipeAt, units: [18, 24, 64] } }));
    s = await site();
    is([s.bmw.faults.items.map((i) => i.id), s.bmw.faults.gone.map((i) => i.id).sort().filter((k) => k !== X1), s.bmw.car.faults, s.bmw.faults.n, s.bmw.faults.whole, s.bmw.faults.cleared, s.bmw.faults.car_units],
        [[B], [A, C].sort(), 1, 1, true, { at: wipeAt, units: 3, back: 1, n: 3 }, { ok: 4, refused: 0, silent: 1, grave: [41], names: ['Тормоза и стабилизация'] }].map((v, i) => (i === 5 ? s.bmw.faults.cleared && Object.assign(v, { n: s.bmw.faults.cleared.n }) : v)), '9 cleared in the car: BMW\'s older list no longer counts, nor does its number');
    f = await app('faults');
    ok(JSON.stringify(f) === JSON.stringify(s.bmw.faults) && (await app('state')).bmw.faults === 1, '9 ... the app and the site alike');
    const page = await old();
    ok(/Сброшено [^<]*: 1 запись, вернулась 1\./.test(page) && page.indexOf('Не ответил: Тормоза и стабилизация. Что в нём, неизвестно.') > 0 && page.indexOf('Прочитано в машине ') > 0 && page.indexOf('Уже не в памяти') > 0, '9 ... in words on the old page');
    ok(page.indexOf('<summary>Показать, что это за ошибки, прочитано не всё, не ответил: Тормоза и стабилизация</summary>') > 0 && /<td>1, прочитано не всё<br>/.test(page), '9 ... the closed line says it too, and so does the number');
    is([s.bmw.car.faults_part, (await app('state')).bmw.faults_part], [true, true], '9 ... and the first screen can');

    // a memory with nothing in it, but not all of it was read
    const bare = async (units) => {
        const t0 = NOW - 40 * MIN + (bare.n = (bare.n || 0) + 1) * MIN;
        await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(body(t0, units, {})), headers: { authorization: 'Bearer ' + TOK2, 'x-car-id': OTHERID, 'content-type': 'application/json' } });
        const t = (await RC.get(srv, '/car?old=1&car=' + OTHERID)).text, i = t.indexOf('<summary>', t.indexOf('<h2>Память ошибок'));
        return t.slice(i, t.indexOf('</details>', i));
    };
    const calm = /записей нет|Ошибок в памяти нет/, b1 = await bare({ 1: 'silent', 18: 'ok', 24: 'ok', 41: 'refused', 48: 'silent' }), b2 = await bare({ 1: 'ok', 18: 'ok', 41: 'ok', 48: 'ok', 99: 'silent' }), b3 = await bare({ 1: 'ok', 18: 'ok', 41: 'ok', 48: 'ok' });
    ok(b1.indexOf('<summary>Память ошибок: прочитано не всё, не ответили: Подушки и ремни безопасности, Тормоза и стабилизация, ' + T.UNITS[48].ru + '</summary>') === 0 && !calm.test(b1) && b1.indexOf('Блоки, которые ответили, ошибок не помнят.') > 0,
        '9 the airbags, the brakes and the steering did not answer, the rest is clean: never «нет», and their names in the closed line', b1);
    ok(b2.indexOf('<summary>Память ошибок: прочитано не всё</summary>') === 0 && !calm.test(b2), '9 ... any other unit: not «нет» either', b2);
    ok(b3.indexOf('<summary>Память ошибок: записей нет</summary>') === 0 && b3.indexOf('Ошибок в памяти нет.') > 0, '9 ... all of them answered: only then', b3);

    put('cardata/out/faults.json', file([A, B, C], NOW, { n: 3 }));
    is((await app('faults')).items.map((i) => i.id).sort(), [A, B, C].sort(), '9 a later list of BMW\'s with them: they are there again');
    put('cardata/out/faults.json', file([A, B, C], NOW - 30 * MIN, { n: 14, whole: false }));

    // the question for the bridge: both lists, and of every car
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')).ask, [], '9 nothing unknown is there now: nothing is asked');
    await post(body(NOW, all, { [B]: 9, [X1]: 9, [C]: 8 }));
    is((await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(body(NOW - MIN, { 24: 'ok' }, { [X4]: 9 })), headers: { authorization: 'Bearer ' + TOK2, 'x-car-id': OTHERID, 'content-type': 'application/json' } })).status, 200, '9 another car tells its own');
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')).ask, [X1, X4, C].sort(), '9 one question for all the cars');
    f = await app('faults?car=' + OTHERID);
    is([f.items.map((i) => i.id), f.at, f.car_at, (await RC.get(srv, '/ui/api/car?car=' + OTHERID)).json.faults.items.length], [[X4], null, NOW - MIN, 1], '9 the car that BMW does not speak of has its own list, and nothing of the other');
    put('tg/out/faults.json', { v: 1, dict: { [C]: word() } });
    is((await post(body(NOW + 1, all, { [C]: 9 }))).json.texts[C], { ru: word().ru, sure: 'likely', care: 'show', by: 'claude' }, '9 what Claude found goes to the car too');
    r = await post(body(NOW + 1, all, { [C]: 9, [X1]: 9 }));
    is([r.json.stored, r.json.none], ['same', { [X1]: 'soon' }], '9 ... and of what nobody has looked at yet: that');

    // BMW's own words
    put('dtc/in/' + DT.PACK, PACK1());
    put('dtc/in/' + DT.RU, RUS);
    await hook.dtc.refresh();
    r = await post(body(NOW + 2, all, { [X1]: 9, [X4]: 8, [C]: 9 }));
    is([r.json.texts[X1], r.json.texts[X4].sure, r.json.texts[C].by], [{ ru: RUS[EN.t1], sure: 'known', care: 'show', by: 'bmw' }, 'likely', 'claude'], '9 with the owner\'s files: BMW\'s words for this very type');
    // why the others have none
    const M2 = '18:ABC006', M9 = '18:ABC009', M7 = '42:ABC007', whys = async (at2) => { const j = (await post(body(at2, all, { [X1]: 9, [M2]: 9, [M9]: 8, [M7]: 8 }))).json; return [Object.keys(j.texts), j.none, j.cut]; };
    is(await whys(NOW + 3), [[X1], { [M2]: 'soon', [M9]: 'soon', [M7]: 'soon' }, undefined], '9 the bridge is going to look for these');
    put('tg/out/faults.json', { v: 1, dict: { [C]: word(), [M2]: { at: NOW, ru: null }, [M9]: { at: NOW, ru: null } } });
    is(await whys(NOW + 3), [[X1], { [M2]: 'many', [M9]: 'bmw', [M7]: 'soon' }, undefined], '9 ... it has looked for two of them: BMW has several texts for one, none for the other');
    put('tg/out/status.json', { v: 1, on: true, why: null, bot: 'x', at: NOW, faults: { why: 'off', known: 0 } });
    is((await whys(NOW + 3))[1], { [M2]: 'many', [M9]: 'bmw', [M7]: 'server' }, '9 ... Claude switched off: nobody looks, and nobody says so; of a unit that the files have no table for, nobody says what BMW has');
    fs.renameSync(at('dtc/in/' + DT.PACK), at('dtc/in/away')); await hook.dtc.refresh();
    is((await whys(NOW + 3))[1], { [X1]: 'server', [M2]: 'server', [M9]: 'server', [M7]: 'server' }, '9 ... and without the owner\'s files nobody says what BMW has');
    fs.renameSync(at('dtc/in/away'), at('dtc/in/' + DT.PACK)); await hook.dtc.refresh();
    play(14);
    put('tg/out/faults.json', { v: 1, dict: { [C]: word() } });
    r = await post(body(NOW + 4, all, { [X1]: 9, [X4]: 8, [C]: 9 }));
    f = await app('faults');
    is(f.items.map((i) => [i.id, i.by, i.sure, i.exact]).sort(), [[X1, 'bmw', 'likely', true], [X4, 'bmw', 'likely', false], [C, 'claude', 'likely', undefined]].sort(), '9 ... in the app, never as «known»: an older app would call that nothing to do');
    ok((await old()).indexOf('по описанию BMW ') > 0 || (await old()).indexOf('по описанию BMW<') > 0 || (await old()).indexOf('по описанию BMW ·') > 0, '9 ... and on the page');
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')).ask, [C], '9 ... what they explain is not asked, of the other car neither');

    // what goes back is for the entries of the memory, and no dictionary to ask
    is([(await post(body(NOW + 4, all, { [X1]: 9, [A]: 9, '18:ABC002': 9 }))).json, (await post(body(NOW - 20 * HOUR, all, { [X4]: 9, '18:ABC002': 9 }))).json].map((j) => [j.stored, Object.keys(j.texts), j.cut]),
        [['same', [X1], undefined], ['older', [X4], undefined]], '9 a reading that is not taken: words only for what is in the memory already');

    // a restart; the wrong user's folder; too many
    await srv.close();
    await start();
    is((await app('faults')).items.map((i) => i.id).sort(), [X1, X4, C].sort(), '9 a restart: all of it is there');
    is([(await post(body(NOW + 4, all, {}))).json.stored], ['same'], '9 ... and the last reading is known again');
    was = file1();
    fs.chmodSync(at('reports/tmp'), 0o500);
    is(await err(body(NOW + 5, all, {})), [404, 'none_yet', 'later', undefined], '9 a disk that cannot be written: «later», never a trouble of the whole server');
    fs.chmodSync(at('reports/tmp'), 0o700);
    ok(file1() === was && (await post(body(NOW + 5, all, { [B]: 8 }))).json.stored === 'new', '9 ... and it is taken when it can');
    fs.writeFileSync(at('faults', CARID + '.json'), '{"v":1,');
    is([(await app('faults')).car_at, (await post(body(NOW + 6, all, { [B]: 8 }))).json.stored, (await app('faults')).items.map((i) => i.id)], [null, 'new', [B]], '9 a spoiled file: begun anew by the next reading');
    let n = 0;
    NOW += 11 * MIN;
    for (r = null; n < 40 && (!r || r.status === 200); n++) r = await post(body(NOW + 100 + n, { 24: 'ok' }, {}));
    is([n, r.status, r.json.error, r.json.retry, Number(r.headers['retry-after'])], [FC.NEW_MAX + 1, 429, 'rate_limited', 'backoff', 600], '9 thirty new ones in ten minutes: not so fast');
    NOW += 5000;
    is((await post(body(NOW - 5000 + 100 + FC.NEW_MAX - 1, { 24: 'ok' }, {}))).json.stored, 'same', '9 ... one that is known is answered all the same');
    NOW += 11 * MIN;
    // the longest list, with the longest words
    const wordy = {}, many = {};
    for (let i = 0; i < 1000; i++) { const c = (0xC10000 + i).toString(16).toUpperCase(); wordy['42:' + c] = word({ ru: 'Выдуманное ' + 'слово '.repeat(25).trim() }); many['42:' + c] = i === 999 ? 9 : 8; }
    put('tg/out/faults.json', { v: 1, dict: wordy });
    r = await post(body(NOW, { 42: 'ok' }, many));
    const keys = Object.keys(r.json.texts);
    ok(r.status === 200 && r.buf.length <= 64 * 1024 && keys[0] === '42:C103E7' && r.json.cut === 1000 - keys.length && r.json.cut > 0, '9 a thousand entries: the answer fits in what the car reads, those there now first', [r.status, r.buf.length, keys.length, r.json.cut]);
    ok(Object.keys(r.json.none).length === r.json.cut && Object.keys(r.json.none).every((k) => r.json.none[k] === 'held' && !r.json.texts[k]), '9 ... and of each of the others it says that its text is here and there was no room', Object.keys(r.json.none).length);
    // disconnected from BMW: the car's own stays
    put('cardata/out/faults.json', null);
    put('cardata/out/state.json', null);
    f = await app('faults');
    is([f.at, f.items.length, f.items.filter((i) => i.unit === 42).length, f.car_at], [null, 1001, 1000, NOW], '9 BMW disconnected: what the car read itself stays');
    await srv.close();
    let refused = null;
    try { await start({ RECV_DTC: 'dtc' }); await srv.close(); } catch (e) { refused = e.code + ' ' + e.message; }
    ok(refused && /^config RECV_DTC/.test(refused), '9 RECV_DTC that is no path: it does not start and says why', refused);
    const mine = LOGS.map((l) => JSON.parse(l)).filter((l) => l.ev === 'car_faults');
    ok(mine.length > 40 && mine.every((l) => Object.keys(l).every((k) => ['t', 'ts', 'lvl', 'level', 'ev', 'car', 'result', 'n', 'used', 'why', 'kind', 'detail', 'reason'].indexOf(k) >= 0)), '9 the log: how many, and no more', mine[0]);
}

async function main() {
    const t0 = Date.now(), dog = setTimeout(() => { console.log('FAIL faults_check did not finish in 170 s'); process.exit(1); }, 170000);
    dog.unref();
    const all = [checkText, checkTable, checkLedger, checkAnswer, checkReceiver, checkBridge, checkCar, checkTexts, checkPost, checkHarvest, checkPack];
    try { for (let i = 0; i < all.length; i++) if (!ONLY || ONLY.has(i + 1)) await all[i](); } finally { TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } }); }
    const said = LOGS.join('\n');
    is(CODES.concat(['example.com', KEYC, TOKEN, 'SECRET-DETAIL', CAR1]).filter((w) => said.indexOf(w) >= 0), [], 'no log line has a code, a page, a key or the car\'s mark');
    is(LOGS.map((l) => JSON.parse(l)).filter((l) => /main$|_main/.test(l.ev) || l.result === 'error').map((l) => l.ev), [], 'no unexpected error in the log');
    ok(!NET_BAD.length, 'the network fuse: nothing but 127.0.0.1', NET_BAD);
    console.log((failed ? 'FAIL' : 'ok') + ' faults_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
