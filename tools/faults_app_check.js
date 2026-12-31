'use strict';
/**
 * faults_app_check.js - the app «Ошибки» (apps/cat_faults) end to end: its own main.js on a fake car and a head unit made
 * of the kit's real display, touch, controller, settings and language (tools/lib/faults_stand.js). What the driver does is
 * done with the finger and the knob; every byte that left is compared.
 *
 *   node tools/faults_app_check.js [--verbose] [--png DIR]     DIR: every page as the display shows it, 1920 x 720
 *
 *   1. what stands behind the words: the table is the server's own, byte for byte, and has all its English words
 *   2. reading: nothing is sent with the page closed; one read when it opens; moving, ignition off, silence, a broken read
 *   3. one entry: what is asked for it, once
 *   4. the clear from the page: by finger, by controller, in one unit, stopped, covered, refused; where the button is
 *   5. the history over a restart; the settings
 *   6. the example sends nothing and keeps nothing
 *   7. the hand-off: what is written, what is believed of what comes back, and that none of it can send anything
 *   8. every page in both languages: sizes, glyphs, nothing cut, nothing over another, targets
 *   9. app.json      10. a car that is not awake, units that were not heard, a head unit that stands still
 *   11. what comes or goes while the page is open: the ignition, a defect, the clock, another app, a unit's type
 * The gate and the bytes of a clear, condition by condition: tools/faults_clear_check.js. Exit 1 on any failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { world, T, ROOT, APP, KIT, SPEC, i18n } = require('./lib/faults_stand');
T.creep(true);

const VERBOSE = process.argv.indexOf('--verbose') >= 0, PNG = process.argv.indexOf('--png') >= 0 ? process.argv[process.argv.indexOf('--png') + 1] : null;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'faults_app_check-'));
function rmTree(p) { let st; try { st = fs.lstatSync(p); } catch (e) { return; } if (st.isDirectory()) { fs.chmodSync(p, 0o700); fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); }
process.on('exit', () => rmTree(TMP));

let passed = 0, failed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (why === undefined ? '' : ': ' + (typeof why === 'string' ? why : JSON.stringify(why)))); }
    return !!cond;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (a, b, what) => ok(same(a, b), what, 'got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
const mark = () => [passed, failed];
function part(name, b) { console.log((failed === b[1] ? 'ok   ' : 'FAIL ') + name + ' (' + (passed - b[0]) + ' checks)'); }

/* a made-up car: units of our own public table, types that no car has, one code that does not exist */
const BAG = 1, DME = 18, DSC = 41, EPS = 48, BDC = 64, HU = 99, SEAT = 109;
const units = () => [
    { a: DME, type: '0A0B12', dtcs: { 140110: 0x2F, 118001: 0x28 }, clear: 0x22, records: { 140110: { counters: [1, 7, 2, 0x28], record: [1, 2, 0x40, 0x0A, 0x3C], at: 1 } } },
    { a: DSC, type: '0A0B29', dtcs: { '480A12': 0xAF }, back: { '480A12': 0x2F } },
    { a: BDC, type: '0A0B40', dtcs: { '80402F': 0x28 } },
    { a: HU, type: '0A0B63', dtcs: { E1A2B3: 0x28 }, clearAll: 'silent', clear: 0x22, session: 0x12 },
    { a: SEAT, type: '0A0B6D', dtcs: { '802A1E': 0x04 } },
    { a: 96, dtcs: {} }, { a: BAG, dtcs: {} }, { a: EPS, dtcs: {} },
];
/** A car with nothing stored; what every car has, and more. */
const clean = (more) => [BAG, DME, DSC, EPS].map((a) => ({ a, dtcs: {} })).concat(more || []);
const READ = ['DF 19 02 0C'], IDENT = ['12 22 F1 50', '29 22 F1 50', '40 22 F1 50', '63 22 F1 50', '6D 22 F1 50'];
const CLEAR_ALL = 'DF 14 FF FF FF';
const writes = (sent) => sent.filter((s) => !/^.. (19|22) /.test(s));

let n = 0;
function dirs() { const d = path.join(TMP, 'w' + (++n)); fs.mkdirSync(d); fs.mkdirSync(path.join(d, 'data')); fs.mkdirSync(path.join(d, 'shm')); return { dir: path.join(d, 'data'), shm: path.join(d, 'shm') }; }
const start = (o) => world(Object.assign({ units: units(), lang: 'ru' }, dirs(), o));
/** Started, its page open and the car read. */
async function opened(o) { const w = await start(o); await w.openPage(9000); return w; }
/** The first page's two sums: so many defects now, so many old entries put away (null: no such row); then: the list is of before. */
const FORM = (n, one, few, many) => (n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many);
const sums = (w, now, old, then) => w.has(new RegExp(then ? '^При проверке ' + FORM(now, 'была', 'были', 'было') + ' ' + now + ' неисправност' + FORM(now, 'ь', 'и', 'ей') + '$' : '^Есть ' + now + ' неисправност' + FORM(now, 'ь', 'и', 'ей') + ' сейчас$')) &&
    (old === null ? !w.has(/^Было раньше: /) : w.has(new RegExp('^Было раньше: ' + old + ', ' + (then ? 'при проверке нет' : 'сейчас нет') + '$')));
/** "No defects now": only a whole read may say so. */
const NONE_NOW = /Сейчас неисправностей нет/;
const errors = (w) => w.log.lines.filter((l) => /^error/.test(l));
/** Hold the red button for ms with the finger. */
async function hold(w, ms, after) {
    const t = w.target('hold'), x = t.x + t.w / 2, y = t.y + t.h / 2;
    await w.finger(1, x, y, ms);
    await w.finger(3, x, y, after === undefined ? 100 : after);
}
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/* ---------------- pictures and what is true of every page (8) ---------------- */
const fonts = require(path.join(KIT, 'fonts.js'));
const EMPTY = '←↑→↓✕│';                 // in the atlases, but as empty boxes (page_check.js check 2)
const seen = new Set();
function look(w, name, o) {
    o = o || {};
    const where = name + ' (' + o.lang + ', ' + (o.path || 'gpu') + ')', bad = [], own = o.path !== 'soft', bottom = own ? 569 : 520;
    if (w.page.cuts) bad.push('cut: ' + w.page.cutList.join(' / '));
    w.seen.forEach((t) => {
        if (t.size < 20) bad.push('"' + t.s + '" is ' + t.size + ' px');
        if (!t.literal) bad.push('"' + t.s + '" goes through the kit\'s dictionary');
        const f = fonts.get(t.font, t.size * 1.164, t.s);
        for (const ch of t.s) if (!f.glyphs[ch.codePointAt(0)] || EMPTY.indexOf(ch) >= 0) bad.push('no glyph "' + ch + '" in "' + t.s + '"');
        if (t.x < 14 || t.x + t.w > 1586 || t.y > bottom || (t.y - t.size * 0.75 < 40)) if (!t.clip) bad.push('"' + t.s + '" leaves the page: ' + [t.x, t.y, t.w].map(Math.round));
        if (o.lang === 'en' && /[Ѐ-ӿ]/.test(t.s.replace('Русский', ''))) bad.push('Russian on the English page: "' + t.s + '"');
        if (o.lang === 'ru' && /[a-z]{3}/i.test(t.s.replace(/\b(BMW|Cat Clusters|Claude|Valvetronic|DME2|BDC\/FEM|iDrive|English|MGU|HU-H|[A-Z]{2,5}(\/[A-Z]{2,5})?|0x[0-9A-F]{2}|[0-9A-F]{6}|UTC)\b/g, ''))) bad.push('English on the Russian page: "' + t.s + '"');
    });
    // nothing written over something else
    const box = (t) => { const b = { x: t.x, y: t.y - t.size * 0.7, w: t.w, h: t.size * 0.72 }; if (!t.clip) return b; const y0 = Math.max(b.y, t.clip.y), y1 = Math.min(b.y + b.h, t.clip.y + t.clip.h); return { x: b.x, y: y0, w: b.w, h: y1 - y0 }; };
    const boxes = w.seen.map(box);
    boxes.forEach((a, i) => boxes.forEach((b, j) => { if (j > i && a.h > 0 && b.h > 0 && a.w > 0 && b.w > 0 && over(a, b)) bad.push('"' + w.seen[i].s + '" and "' + w.seen[j].s + '" overlap'); }));
    const keys = w.targets().map((t) => t.key), full = w.targets().filter((t) => t.h > 2);
    if (new Set(keys).size !== keys.length) bad.push('two targets with one key');
    full.forEach((t) => { if (t.h < 52 && !/^[eh]:/.test(t.key)) bad.push('target ' + t.key + ' is ' + Math.round(t.h) + ' px high'); if (t.x < 0 || t.x + t.w > 1600 || t.y < 38 || t.y + t.h > bottom) bad.push('target ' + t.key + ' leaves the page'); });
    full.forEach((a, i) => full.forEach((b, j) => { if (j > i && over(a, b)) bad.push('targets ' + a.key + ' and ' + b.key + ' overlap'); }));
    // a button's words inside it
    ok(!bad.length, 'page ' + where, Array.from(new Set(bad)).slice(0, 8).join('\n       '));
    seen.add(name);
    if (PNG) w.png(path.join(PNG, 'car_' + name + '_' + o.lang + (own ? '' : '_soft') + '.png'));
}

(async () => {
    if (PNG) try { fs.mkdirSync(PNG); } catch (e) { /* there */ }
    let b = mark();
    /* ---------------- 1. the words ---------------- */
    {
        const own = fs.readFileSync(path.join(APP, 'fault_table.js')), server = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'fault_table.js'));
        ok(own.equals(server), 'fault_table.js is server/lib/fault_table.js, byte for byte (copy it again after a change there)');
        const F = require(path.join(APP, 'fault_table.js')), E = require(path.join(APP, 'words_en.js')), M = require(path.join(APP, 'meaning.js')), X = require(path.join(APP, 'text.js'));
        eq(Object.keys(E.UNITS).sort(), Object.keys(F.UNITS).sort(), 'English: every unit of the table and no other');
        eq(Object.keys(E.CODES).sort(), Object.keys(F.CODES).sort(), 'English: every code of the table and no other');
        ok(Object.keys(E.CODES).every((k) => !/[Ѐ-ӿ]/.test(JSON.stringify(E.CODES[k]))), 'and it is English');
        eq(Object.keys(F.UNITS).map((a) => F.UNITS[a].ru).concat(Object.keys(E.UNITS).map((a) => E.UNITS[a])).filter((n) => n.replace(/\(.*?\)/g, '').indexOf(',') >= 0), [],
            'no name of a unit has a comma outside brackets: names stand in lists');
        const RU = require(path.join(APP, 'words_ru.js')), said = Object.keys(F.CODES).filter((k) => RU.FALSE_RECORD.test(F.CODES[k].ru));
        ok(Object.keys(RU.UNITS).every((a) => F.UNITS[a] && F.UNITS[a].ru !== RU.UNITS[a] && RU.UNITS[a].indexOf(',') < 0 && M.unit(Number(a), 'ru').name === RU.UNITS[a]) && M.unit(DME, 'ru').name === F.UNITS[DME].ru, 'words_ru.js: units of the table under plainer names');
        ok(said.length > 0 && said.every((k) => { const t = M.meaning({ a: Number(k.split(':')[0]), code: k.split(':')[1], st: 8 }, 'ru', {}).text; return /BMW: бывает и ложная запись/.test(t) && !/описывала/.test(t); }), '... and its clause on false records, in plainer words', said.length);
        // the driver is «вы», and a few words that only we use are not said
        const RUDE = /(^|[^а-яё])(ты|тво[а-яё]+|тебя|тебе|нажми|проверь|покажи|включи|выключи|заглуши|остановись|попробуй|подожди|держи|отпусти|поставь|обнови|привяжи|подключи|начни|трогайся|выключай|расшифровк[а-яё]*|прочита[а-яё]*|головн[а-яё]*|приборк[а-яё]*)(?=$|[^а-яё])/i;
        const spoken = (o) => [].concat.apply([], Object.keys(o).map((k) => (typeof o[k] === 'string' ? o[k] : o[k][1])));
        eq(spoken(X.WORDS).concat(spoken(X.NUMBERS), Object.keys(F.UNITS).map((a) => M.unit(Number(a), 'ru').name), Object.keys(F.CODES).map((k) => RU.say(F.CODES[k].ru)), SPEC.texts.ru.description).filter((t) => RUDE.test(t)), [], 'every Russian line says «вы», and none «расшифровка», «прочитать», «головное устройство», «приборка»');
        const bad = [];
        const slots = (s) => (s.match(/\{\d\}/g) || []).sort().join();
        Object.keys(X.WORDS).forEach((k) => { const v = X.WORDS[k]; if (v.length !== 2 || !v[0] || !v[1] || slots(v[0]) !== slots(v[1]) || /[Ѐ-ӿ]/.test(v[0])) bad.push(k); });
        Object.keys(X.NUMBERS).forEach((k) => { const v = X.NUMBERS[k]; if (v[0].split('|').length !== 2 || v[1].split('|').length !== 3) bad.push(k); });
        eq(bad, [], 'text.js: every word in both languages with the same slots');
        const src = fs.readFileSync(path.join(APP, 'page.js'), 'utf8') + fs.readFileSync(path.join(APP, 'text.js'), 'utf8').split('const has =')[1];
        // (a word's second form, for what is of before or for one of them, is made of its name: 'back' + 'Then')
        const base = (k) => (/(Then|One)$/.test(k) && X.WORDS[k.replace(/(Then|One)$/, '')] ? k.replace(/(Then|One)$/, '') : k);
        const unused = Object.keys(X.WORDS).filter((k) => !/^(no|noText|more)_|^was(Then)?$/.test(k) && src.indexOf("'" + base(k) + "'") < 0);
        eq(unused, [], 'text.js: no word that nobody says');
        const all = [].concat.apply([], Object.keys(X.WORDS).map((k) => X.WORDS[k]).concat(Object.keys(X.NUMBERS).map((k) => X.NUMBERS[k]))), glyphs = fonts.get('regular', 22, 'Проба').glyphs;
        eq(all.filter((s) => Array.from(s).some((ch) => !glyphs[ch.codePointAt(0)] || EMPTY.indexOf(ch) >= 0)), [], 'text.js: every sign is in the font, in both languages');
        // (kit/tools/build.py: an app's own file wins over the one of shared/ with its name)
        eq(SPEC.shared.filter((f) => fs.existsSync(path.join(APP, f))), [], 'no file of the app stands in the place of one that it takes from shared/');
        ok(['now', 'was', 'seen', 'lamp', 'whatNow', 'whatWas', 'whatSeen', 'backNote', 'backWas', 'backWasNote', 'backSomeNote'].every((k) => X.WORDS[k + 'Then'] && (k === 'seen' || X.WORDS[k + 'Then'][1] !== X.WORDS[k][1])), 'what speaks of now has words for a list of before');
        const WHYS = ['wait', 'late', 'refused', 'soon', 'held', 'off', 'nobody', 'bmw', 'many', 'server', 'example'];
        eq(Object.keys(X.WORDS).filter((k) => /^(noText|more)_/.test(k)).sort(), WHYS.map((k) => 'noText_' + k).concat(WHYS.map((k) => 'more_' + k)).sort(), 'every reason why there are no words has its own, on the list and on the entry\'s page');
        const { REASONS } = require(path.join(APP, 'clear.js'));
        eq(REASONS.concat('link').filter((r) => !X.WORDS['no_' + r]), [], 'every reason of the gate has its words');
        const server1 = { '64:FFFFF1': { ru: 'Текст сервера', sure: 'known', care: 'soon' }, '18:140110': { ru: 'Чужой текст', sure: 'known', care: null } };
        eq([M.meaning({ a: BDC, code: 'FFFFF1', st: 8 }, 'ru', server1).text, M.meaning({ a: DME, code: '140110', st: 8 }, 'ru', server1).by, M.meaning({ a: BDC, code: 'FFFFF2', st: 8 }, 'ru', server1).text], ['Текст сервера', 'table', null], 'meaning: our own table, then the server, then nothing');
        i18n.forceLanguage('ru');
        eq([1, 2, 5, 11, 12, 21, 22, 25, 111, 121].map((k) => X.N('faults', k)), ['1 запись', '2 записи', '5 записей', '11 записей', '12 записей', '21 запись', '22 записи', '25 записей', '111 записей', '121 запись'], 'Russian numbers');
        const t0 = Date.UTC(2026, 11, 25, 22, 30);
        eq([X.when(t0, t0, 180), X.when(t0 - 3 * 3600000, t0, 180), X.when(t0, t0, null)], ['сегодня в 01:30', '25 дек в 22:30', 'сегодня в 22:30 UTC'], 'times are the car\'s, and UTC says so');
        i18n.forceLanguage(null);
    }
    part('1. the words and the table', b);

    /* ---------------- 2. reading ---------------- */
    b = mark();
    {
        const w = await start();
        await w.run(20 * 60000);
        eq(w.car.log, [], 'started, page closed for 20 minutes: nothing is sent');
        await w.openPage(300);
        ok(w.has(/Проверяю/), 'the page opens and reads by itself', w.all());
        await w.run(6000);
        eq(w.car.sent, READ.concat(IDENT), 'one read of every unit, then the type of those with entries, once');
        ok(sums(w, 2, 4), 'the answer in one sentence, the old ones in one closed row', w.all());
        const order = w.texts().filter((s) => /^(Двигатель|Тормоза и стабилизация|Электроника кузова|Экран iDrive|Блок 0x.*|.*[Сс]иденье.*)$/.test(s));
        eq(order, ['Тормоза и стабилизация', 'Двигатель'], 'only what is there now, the brakes first');
        ok(!w.has(/140110|480A12|0x|DME|DSC/) && w.has(/^Датчик износа просит заменить задние тормозные колодки\.$/) && w.has(/^Лучше скорее показать мастеру\.$/) && w.has(/^Блок просит зажечь лампу на приборах\.$/), 'a sentence and what to do, no code and no address', w.all());
        await w.tap('past', 300);
        ok(w.has(/^Аккумулятор был полностью разряжен\.$/) && w.has(/^была один раз$/) && !w.has(/Датчик износа/) && !w.has(/80402F|0x/), 'the old ones open by a press, without codes too', w.all());
        await w.tap('back'); await w.tap('more'); await w.tap('tech', 300);
        ok(w.has(/^есть сейчас$/) && w.has(/^была, сейчас нет$/) && w.has(/^480A12$/) && w.has(/DSC · 0x29/), 'for a workshop: all of them, with codes, addresses and the states in words', w.all());
        await w.tap('back'); await w.tap('back');
        await w.run(20 * 60000);
        eq(w.car.sent.length, 6, 'open for 20 minutes: nothing is polled');
        ok(w.has(/^Так было сегодня в \d\d:\d\d\. Что сейчас, неизвестно\.$/) && sums(w, 2, 4, true) && !w.has(/есть сейчас|сейчас нет|сейчас$/), 'and the list has become one of before', w.all());
        await w.tap('read', 6000);
        eq(w.car.sent.slice(6), READ.concat(IDENT), 'Check again: one read, and the types anew: a unit may have been replaced');
        await w.closePage();
        await w.run(20 * 60000);
        eq(w.car.sent.length, 12, 'closed again: nothing');
        await w.openPage(6000);
        eq(w.car.sent.slice(12), READ, 'opened again: read again by itself, the types are known');
        /* moving */
        w.car.speed = 40;
        await w.run(1500);
        ok(w.has(/^На ходу не проверяю$/) && sums(w, 2, 4, true) && !w.target('read'), 'moving: the list stays, the button says why and does nothing', w.all());
        const s = w.car.log.length;
        await w.run(5 * 60000);
        eq(w.car.log.length, s, 'nothing is sent on the move');
        ok(!w.target('clear'), 'and nothing can be cleared');
        w.car.speed = 0;
        await w.run(1500);
        ok(w.target('read') && w.car.log.length === s, 'standing again: the button is back, nothing by itself');
        ok(w.has(/^Так было сегодня/) && sums(w, 2, 4, true) && !w.has(/есть сейчас|сейчас нет/), 'and the list is of before the drive', w.all());
        /* a failed read leaves the good list */
        w.car.units.forEach((u) => { u.read = 'silent'; });
        await w.tap('read', 9000);
        ok(w.has(/Включите зажигание/) && !w.has(NONE_NOW), 'nobody answers: the list stays, "Включите зажигание", never "no defects"', w.all());
        ok(sums(w, 2, 4, true) && w.has(/^Так было сегодня в \d\d:\d\d\./) && !w.has(/есть сейчас|сейчас нет/), '... and it speaks of its own time, not of now', w.all());
        /* some silent, some refuse */
        w.car.units.forEach((u) => { u.read = u.a === HU ? 'refused' : u.a === SEAT ? 'silent' : 'ok'; });
        await w.tap('read', 9000);
        ok(w.has(/^Не ответили: Экран iDrive, Сиденье водителя\. Есть ли там ошибки, неизвестно\.$/) && sums(w, 2, 2), 'units that were silent or refused are said, in one line', w.all());
        /* the transport breaks */
        w.car.refuse = 'APP_REQUEST_REJECTED';
        await w.tap('read', 9000);
        ok(w.has(/Нет связи с машиной|Проверка прервалась/) && sums(w, 2, 2, true), 'the head unit turns the request away: said, the list stays', w.all());
        w.car.refuse = null;
        eq(writes(w.car.sent), [], 'not one byte that writes');
        eq(errors(w), [], 'no errors in the log');
    }
    {
        const w = await opened({ units: [] });
        ok(w.has(/^Включите зажигание$/) && !w.has(NONE_NOW) && w.target('example'), 'nobody answers at all: "Включите зажигание" and the example', w.all());
        const w2 = await opened({ speed: null, getters: false });
        eq(w2.car.log, [], 'no speed from the car: nothing is sent');
        ok(w2.has(/^Включите зажигание$/), 'and the page says what to do', w2.all());
        w2.car.getters = true; w2.car.speed = 0; w2.car.rpm = 0;
        await w2.run(6000);
        eq(w2.car.sent, READ.concat(IDENT), 'the ignition comes on: it reads, once');
        const w3 = await opened({ speed: 30 });
        eq(w3.car.log, [], 'opened on the move: nothing is sent');
        ok(w3.has(/^На ходу не проверяю$/) && !w3.target('read'), 'and it says so', w3.all());
        const w4 = await opened({ units: clean() });
        ok(w4.has(/^Сейчас неисправностей нет$/) && w4.has(/Ответили 4 блока, записей в них нет/) && !w4.target('clear'), 'everybody answered with nothing: no faults, nothing to clear', w4.all());
        /* the last good list was empty, and now nobody answers */
        w4.car.units.forEach((u) => { u.read = 'silent'; });
        await w4.tap('read', 9000);
        const past = (w, what) => ok(w.has(/^Неисправностей не было$/) && w.has(/Ответили 4 блока, записей в них не было\. Что сейчас, неизвестно\./) && w.has(/^Проверено сегодня в \d\d:\d\d$/) && !w.has(NONE_NOW) && w.page.none(w.model.shown) !== 'noFaults', what, w.all());
        ok(w4.has(/^Включите зажигание$/), 'an empty list, then nobody answers: said', w4.all());
        past(w4, '... and "no faults" is said of the time of that list, not of now');
        const w4b = await opened({ units: clean() });
        w4b.car.speed = 30; await w4b.run(1500);
        ok(w4b.has(/^На ходу не проверяю$/) && !w4b.has(NONE_NOW), 'an empty list, and the car drives off: the same', w4b.all());
        w4b.car.speed = 0; await w4b.run(1500);
        past(w4b, '... also when it stands again');
        const w4c = await opened({ units: clean() });
        await w4c.run(5 * 60000);
        past(w4c, 'five minutes later too');
        await w4c.tap('read', 9000);
        ok(w4c.has(/^Сейчас неисправностей нет$/) && !w4c.has(/Так было|неизвестно/), 'read again: no faults, now', w4c.all());
        const w5 = await opened({ scope: 'all' });
        eq(w5.car.sent[0], 'DF 19 02 FF', 'the setting «Показывать и старые» asks for all of them');
        const w6 = await start();
        w6.car.units.get(DME).read = 'pending'; w6.car.units.get(HU).read = 'late';
        await w6.openPage(300);
        ok(w6.has(/ответил/) || w6.has(/Спрашиваю/), 'while it reads it says how many answered', w6.all());
        await w6.run(30000);
        ok(sums(w6, 2, 4) && w6.model.shown.list.some((x) => x.a === DME), 'a unit that asks for time is waited for');
        const w7 = await start();
        await w7.openPage(200);
        await w7.closePage();
        await w7.run(10000);
        eq(w7.car.sent, READ, 'closed in the middle of a read: nothing more is sent');
    }
    part('2. reading', b);

    /* ---------------- 3. one entry ---------------- */
    b = mark();
    {
        const w = await opened();
        w.car.sent.length = 0;
        await w.tap('e:18:140110', 3000);
        eq(w.car.sent, ['12 19 06 14 01 10 FF', '12 19 04 14 01 10 FF', '12 19 04 14 01 10 01'], 'an entry is asked for by itself, and only for this one');
        ok(w.has(/^Есть прямо сейчас\.$/) && w.has(/^Лучше скорее показать мастеру\.$/) && !w.has(/01 07 02 28|140110|DME|0x/) && !w.target('clear'), 'what it is, what to do, its state in words; no code and no number', w.all());
        await w.tap('master', 300);
        ok(w.has(/^01 07 02 28$/) && w.has(/^01 02 40 0A 3C$/) && w.has(/^140110$/) && w.has(/DME · 0x12/) && w.target('clear'), '«Для мастера»: the code, the unit, its own numbers, and the clear of this unit', w.all());
        await w.run(60000);
        eq(w.car.sent.length, 3, 'once');
        await w.tap('back'); await w.tap('e:18:140110', 1000);
        eq(w.car.sent.length, 3, 'also when it is opened again');
        await w.tap('back'); await w.tap('past'); await w.tap('e:18:118001', 3000); await w.tap('master', 300);
        ok(w.has(/^Больше ничего об этом\.$/) && w.has(/^Была раньше, сейчас её нет\.$/), 'a unit that keeps nothing more', w.all());
        await w.tap('back');
        await w.knobTo('e:99:E1A2B3');
        await w.press(3000);
        ok(w.has(/^Объяснения нет: его приносит Cat Clusters$/) && w.has(/Поставьте его или обновите/) && w.has(/^Экран iDrive/), 'a code nobody knows: the unit, and why there are no words', w.all());
        await w.push('W'); await w.push('W'); await w.push('W');
        ok(w.has(/^Стереть все записи$/), 'the controller pushed left goes back');
        w.car.speed = 5; await w.run(1200);
        w.car.sent.length = 0;
        await w.tap('e:41:480A12', 3000);
        eq(w.car.sent, [], 'on the move an entry opens but the unit is not asked');
        await w.tap('master', 300);
        ok(w.has(/Спрошу блок, когда машина стоит/), 'and the page says so', w.all());
        w.car.speed = 0; await w.run(4000);
        eq(w.car.sent, ['29 19 06 48 0A 12 FF', '29 19 04 48 0A 12 FF', '29 19 04 48 0A 12 01'], 'standing again it is asked');
        await w.tap('back');
        w.car.speed = 5; await w.run(1200);
        await w.tap('e:18:140110', 500);
        ok(w.has(/^Была при проверке, сегодня в \d\d:\d\d\. Есть ли она сейчас, неизвестно\.$/) && !w.has(/прямо сейчас/), 'an entry of a list of before: with its time, not in the present', w.all());
        await w.tap('back'); await w.tap('past'); await w.tap('e:18:118001', 500);
        ok(w.has(/^Была раньше\. При проверке, сегодня в \d\d:\d\d, её не было\.$/) && !w.has(/сейчас её нет/), 'and one that was not there then', w.all());
        eq(errors(w), [], 'no errors in the log');
    }
    part('3. one entry', b);

    /* ---------------- 4. the clear from the page ---------------- */
    b = mark();
    const ALL_SENT = [CLEAR_ALL, '63 14 FF FF FF', '63 10 03', '63 10 01'];
    {
        const w = await opened();
        w.car.units.get(HU).session = 0x12;
        const from = w.target('clear');
        w.car.sent.length = 0;
        await w.tap('clear', 500);
        ok(w.has(/Стереть записи во всех блоках\?/) && w.has(/5 блоков, 6 записей/), 'its own page, with the sums', w.all());
        [/Список сохранён, его можно будет посмотреть\./, /Причину это не чинит: если неисправность есть, ошибка вернётся\./, /Перед сервисом лучше не стирать: мастеру нужны эти записи\./, /Перед техосмотром тоже: машине нужно время/, /Есть неисправность тормозов\. Сначала покажите мастеру\./, /у подушек и тормозов тоже/]
            .forEach((re) => ok(w.has(re), 'the confirmation says ' + re, w.all()));
        const saved = JSON.parse(fs.readFileSync(path.join(w.dir, 'faults.json'), 'utf8'));
        eq([saved.items[0].k, saved.items[0].l.length], ['before', 6], 'the list is on the disk before anything can be pressed');
        const t = w.target('hold');
        ok(!over(from, t) && !over(w.target('back'), t) && !over(w.target('keep'), t), 'the red button is not where the finger was, nor next to another');
        await w.tap('hold', 500);
        ok(w.has(/^Не нажимайте, а держите\.$/), 'a tap does nothing but a word', w.all());
        await hold(w, 1900); await w.run(3000);
        const x = t.x + t.w / 2, y = t.y + t.h / 2;
        await w.finger(1, x, y, 1500); await w.finger(2, x, t.y - 40, 1500); await w.finger(2, x, y, 1500); await w.finger(3, x, y, 500);
        await w.finger(1, x, t.y - 60, 500); await w.finger(2, x, y, 3000); await w.finger(3, x, y, 500);
        await w.finger(1, x, y, 1500); await w.setFocus(false); await w.run(3000); await w.setFocus(true); await w.finger(3, x, y, 500);
        eq(w.car.sent, [], 'held too short, slid off, slid on, something over the page: nothing is sent');
        await w.finger(1, x, y, 1000);
        ok(w.has(/^Держите…$/), 'while it is held it says so', w.all());
        await w.run(1200);
        ok(w.has(/^Отпустите, и сотру$/), 'held for 2 s: full, and it says what to do', w.all());
        eq(w.car.sent, [], 'and nothing is sent while the finger is down');
        await w.finger(2, x, t.y - 40, 200); await w.finger(3, x, t.y - 40, 3000);
        eq([w.car.sent, w.has(/^Стереть: держите 2 секунды$/)], [[], true], 'full, but taken off beside the button: nothing');
        await w.finger(1, x, y, 2200); await w.finger(3, x, t.y - 40, 3000);
        eq(w.car.sent, [], 'the same when only the "up" is told, beside it');
        await w.finger(1, x, y, 2200); await w.setFocus(false); await w.setFocus(true); await w.finger(3, x, y, 3000);
        eq(w.car.sent, [], 'full, and something came over the page for a moment: nothing');
        await w.finger(1, x, y, 2200); await w.finger(3, x, y, 100);
        ok(w.has(/^Стираю$/) && w.has(/Не выключайте зажигание/), 'full and let go: it goes', w.all());
        await w.run(60000);
        eq(writes(w.car.sent), ALL_SENT, 'the bytes: all at once, then only the unit that did not confirm');
        eq(w.car.sent.slice(ALL_SENT.length), READ, 'then one read to check');
        ok(w.has(/^сегодня в \d\d:\d\d$/), 'the result has its time', w.all());
        ok(w.has(/^Готово$/) && w.has(/^Стёрто$/) && w.has(/^Вернулось сразу$/) && w.has(/^Не стёрлось$/), 'the result in three groups', w.all());
        eq(w.model.result.out.gone.length + ' ' + w.model.result.out.back.length + ' ' + w.model.result.out.kept.map((k) => k.n).join(), '4 1 1', 'four gone, one back, one kept');
        ok(w.has(/отказал: сейчас нельзя, попробуйте позже/), 'why the last one did not, in words', w.all());
        await w.tap('tolist');
        ok(sums(w, 1, 1), 'and the list is the new one', w.all());
        const h = w.model.history.items.map((i) => i.k);
        eq(h.slice(0, 3), ['read', 'clear', 'before'], 'the history: before, the clear, the read after it');
        eq(errors(w), [], 'no errors in the log');
        const at = w.car.sent.length;
        await w.run(30 * 60000);
        eq(w.car.sent.length, at, 'nothing by itself in the next half an hour');
    }
    {
        /* one unit, with the controller */
        const w = await opened();
        await w.knobTo('past'); await w.press(300); await w.knobTo('e:64:80402F'); await w.press(3000); await w.knobTo('master'); await w.press(300);
        w.car.sent.length = 0;
        const from = w.target('clear');
        await w.knobTo('clear'); await w.press(500);
        ok(w.has(/Стереть записи в этом блоке\?/) && !w.has(/во всех блоках/) && !w.has(/техосмотром/) && !w.has(/неисправность тормозов/), 'one unit: its own question, without what is not about it', w.all());
        ok(!over(from, w.target('hold')), 'here too the red button is somewhere else');
        eq(w.display.focusKey === 'tgt:hold', false, 'the controller does not stand on it by itself');
        await w.knobTo('hold'); await w.press(100);
        ok(w.has(/^Нажмите ещё раз, и сотру$/), 'one press asks for another', w.all());
        eq(w.car.sent, [], 'and sends nothing');
        await w.run(500); await w.press(30000);
        eq(w.car.sent, ['40 14 FF FF FF'].concat(READ), 'pressed twice: that unit and no other, then a read');
        eq([w.model.result.out.gone.length, w.model.result.out.back.length, w.model.result.out.kept.length], [1, 0, 0], 'gone');
        await w.push('W');
        ok(sums(w, 2, 3), 'back to the list', w.all());
        /* one press, then ten seconds: starts over */
        await w.tap('clear', 500); await w.knobTo('hold'); await w.press(100); await w.run(11000);
        w.car.sent.length = 0;
        await w.press(3000);
        eq(w.car.sent, [], 'a second press after more than 10 s counts as the first');
        await w.push('W'); await w.press();
        ok(w.model.asked === null && w.has(/^Стереть все записи$/), 'left: back, nothing asked any more');
    }
    {
        /* a unit that takes it only in the extended session, and Stop */
        const w = await opened();
        await w.tap('e:18:140110', 2000); await w.tap('master', 200); await w.tap('clear', 500);
        w.car.sent.length = 0;
        await hold(w, 2100, 30000);
        eq(w.car.sent, ['12 14 FF FF FF', '12 10 03', '12 14 FF FF FF', '12 10 01'].concat(READ), 'refused with 22: extended session, again, back');
        const w2 = await opened();
        [DME, DSC, BDC, SEAT].forEach((a) => { Object.assign(w2.car.units.get(a), { clearAll: 'silent', clear: 'silent' }); });
        await w2.tap('clear', 500);
        w2.car.sent.length = 0;
        await hold(w2, 2100, 0);
        while (writes(w2.car.sent).length < 3) await w2.run(50);
        ok(w2.has(/^Теперь отдельно: /), 'which unit it is at', w2.all());
        await w2.tap('stop', 60000);
        eq(writes(w2.car.sent).length, 3, 'Stop: nothing more that writes');
        ok(w2.has(/^Остановлено$/) && w2.has(/Вы сами остановили/) && w2.has(/не ответил/), 'and it says what was not done', w2.all());
    }
    {
        /* what is in the way stands instead of the button */
        const w = await opened();
        await w.tap('clear', 500);
        w.car.sent.length = 0;
        const rows = [[() => { w.car.rpm = 700; }, () => { w.car.rpm = 0; }, /Машина ещё показывает обороты/], [() => { w.car.speed = 3; }, () => { w.car.speed = 0; }, /Машина едет/],
            [() => { w.car.state = 10; }, () => { w.car.state = 7; }, /Заглушите мотор и включите зажигание/], [() => { w.car.state = 5; }, () => { w.car.state = 7; }, /Включите зажигание, мотор не заводите/],
            [() => { w.car.state = null; }, () => { w.car.state = 7; }, /^Включите зажигание: «Старт» без тормоза/]];
        for (const r of rows) {
            r[0](); await w.run(1100);
            ok(!w.target('hold') && w.has(r[2]), 'no button, but ' + r[2], w.all());
            r[1](); await w.run(1100);
            if (/едет/.test(r[2].source)) { ok(!!w.target('hold'), 'and it is back when that is gone', w.all()); continue; }
            ok(!w.target('hold') && w.has(/Сначала проверьте заново/), 'gone again: units may have woken up or stored something, so it wants a new list', w.all());
            await w.tap('again', 9000);
            ok(!!w.target('hold'), 'and with that the button is back', w.all());
        }
        eq(writes(w.car.sent), [], 'none of it sent anything that writes');
        w.car.sent.length = 0;
        /* changed while it is held */
        const t = w.target('hold');
        await w.finger(1, t.x + 50, t.y + 40, 1000); w.car.rpm = 700; await w.run(3000); await w.finger(3, t.x + 50, t.y + 40, 1000);
        w.car.rpm = 0; await w.run(1100);
        eq(w.car.sent, [], 'the engine starts while the button is held: nothing is sent');
        await w.run(4 * 60000);
        ok(w.has(/Список устарел/) && !w.target('hold') && w.target('again'), 'a question left open goes stale', w.all());
        await w.tap('again', 9000);
        ok(!!w.target('hold'), 'read again: it can be answered', w.all());
        eq(writes(w.car.sent), [], 'and nothing that writes left');
        /* covered while it clears */
        Array.from(w.car.units.values()).forEach((u) => { u.clearAll = 'silent'; });
        w.car.sent.length = 0;
        await hold(w, 2100, 0);
        while (!writes(w.car.sent).length) await w.run(50);
        await w.setFocus(false); await w.run(60000);
        eq(writes(w.car.sent), [CLEAR_ALL], 'a call comes over the page: nothing more is sent');
        await w.setFocus(true); await w.run(500);
        ok(w.has(/^Остановлено$/) && w.has(/Страница была закрыта|Проверить не вышло/), 'and it says so afterwards', w.all());
    }
    {
        /* an old list is read again before the question; the page left while it is open */
        const w = await opened();
        await w.run(3 * 60000);
        w.car.sent.length = 0;
        await w.tap('clear', 200);
        ok(w.has(/Сначала проверю заново/) && !w.target('hold'), 'a list of three minutes: read first', w.all());
        await w.run(9000);
        eq(w.car.sent, READ, 'one read');
        ok(!!w.target('hold'), 'then the button');
        await w.closePage(); await w.openPage(9000);
        ok(w.has(/^Стереть все записи$/) && !w.target('hold') && w.model.asked === null, 'closed and opened: the question is gone', w.all());
        /* the disk is full or read-only: no clear */
        const save = w.model.history.saveBefore;
        w.model.history.saveBefore = () => false;
        await w.tap('clear', 500);
        ok(w.has(/Не смог сохранить список, поэтому не стираю/) && !w.target('hold'), 'the list cannot be saved: no button', w.all());
        w.model.history.saveBefore = save;
        await w.tap('back');
        /* the clear took, but the check did not */
        await w.tap('clear', 500);
        w.car.onSend = (s) => { if (/ 14 /.test(s)) w.car.units.forEach((u) => { u.read = 'silent'; }); };
        await hold(w, 2100, 60000);
        ok(w.has(/Проверить не вышло/) && w.model.result.out.gone.length === 0, 'no answer to the check: nothing is called cleared', w.all());
        await w.tap('tolist');
        ok(w.has(/^Так было сегодня/) && !w.has(/есть сейчас|сейчас нет/) && w.target('read') && w.has(/^Проверить снова$/), 'and the list behind it is of before the clear', w.all());
    }
    {
        /* a result does not stay on a page that was closed: the next read is not hidden by it */
        const w = await opened();
        await w.tap('clear', 500); await hold(w, 2100, 60000);
        ok(w.has(/^Готово$/) && w.has(/Есть сейчас|есть сейчас/), 'a result on the page', w.all());
        await w.closePage(); await w.run(3600000);
        w.car.units.get(BDC).dtcs = { '80402F': 0x2F };
        w.car.sent.length = 0;
        await w.openPage(9000);
        ok(!w.model.result && !w.has(/^Готово$/) && sums(w, 2, 1), 'closed and opened an hour later: the new list, not the old result', w.all());
        eq(w.car.sent, READ, 'read by itself, once');
        /* ... but one that nobody has seen yet waits, with its time, and does not speak of now */
        await w.tap('clear', 500); w.car.sent.length = 0;
        await hold(w, 2100, 200);
        await w.closePage(); await w.run(3600000);
        ok(writes(w.car.sent).length === 1 && !!w.model.result, 'closed while it cleared: it stops and keeps what came of it', w.car.sent);
        await w.openPage(9000);
        ok(w.has(/^Остановлено$/) && w.has(/^сегодня в \d\d:\d\d$/) && w.has(/Страница была закрыта/) && !w.has(/есть сейчас/i), 'said at the next opening, with its time', w.all());
        await w.tap('tolist');
        ok(!w.has(/^Так было/), 'and behind it is a new list', w.all());
        /* the car drives off with a result on the page */
        await w.tap('clear', 500); await hold(w, 2100, 60000);
        const told = w.has(/есть сейчас/i);
        w.car.speed = 20; await w.run(1500);
        ok(told && w.has(/^При проверке|при проверке/) && !w.has(/есть сейчас/i), 'driven off with a result on the page: it speaks of the check, not of now', w.all());
        /* away for a minute, and nobody tells the speed any more: no new list, and nobody saw what happened */
        const w2 = await opened(), now = sums(w2, 2, 4);
        await w2.closePage(); await w2.run(60000);
        w2.car.speed = null; w2.car.sent.length = 0;
        await w2.openPage(9000);
        ok(now && !w2.car.sent.length && w2.has(/При проверке/) && !w2.has(/есть сейчас/i), 'closed for a minute and not read again: the list is of the read, not of now', w2.all());
    }
    {
        /* the picture path: no touch, so no clear */
        const w = await opened({ path: 'soft' });
        ok(w.has(/^Есть 2 неисправности сейчас$/) && !w.targets().length && w.has(/Здесь можно только смотреть/), 'without the touch page: the list and no button at all', w.all());
        w.car.sent.length = 0;
        await w.clicks.BTN_READ(); await w.run(6000);
        eq(w.car.sent, READ.concat(IDENT), 'the bar\'s button reads');
        const first = w.all();
        ok(w.has(/^Страница 1 из 3$/), 'the pages are counted', w.all());
        w.clicks.BTN_PAGE(); await w.run(300);
        ok(w.has(/^Страница 2 из 3$/) && w.all() !== first, 'and turned', w.all());
        w.clicks.BTN_PAGE(); w.clicks.BTN_PAGE(); await w.run(300);
        eq(w.all(), first, 'and the first again');
        for (const k of ['a', 'b', 'c']) { void k; await w.finger(1, 400, 300, 2500); await w.finger(3, 400, 300, 100); await w.press(); await w.press(); }
        eq(writes(w.car.log.map((l) => l[1])), [], 'and nothing on it writes');
    }
    part('4. the clear from the page', b);

    /* ---------------- 5. the history and the settings ---------------- */
    b = mark();
    {
        const d = dirs(), w = await opened(d);
        await w.tap('clear', 500); await hold(w, 2100, 60000); await w.tap('tolist');
        await w.tap('more'); await w.tap('history');
        ok(w.has(/^Стирание: все блоки$/) && w.has(/^стёрто 4 · вернулось 1 · осталось 1$/) && w.has(/^Список перед стиранием$/), 'the history has the clear and the list before it', w.all());
        await w.tap('h:2');
        ok(w.has(/^Датчик износа/) && !w.has(/480A12/), 'the list before the clear, whole', w.all());
        await w.tap('master', 300);
        ok(w.has(/^480A12$/) && w.has(/DSC · 0x29/), '... with its codes, for a workshop', w.all());
        ok(!w.targets().some((t) => /^e:/.test(t.key)) && !w.target('clear'), 'to read, not to press');
        await w.tap('back'); await w.tap('h:1');
        ok(w.has(/^Стёрто$/) && w.has(/^Вернулось сразу$/), 'the clear, as it was said then', w.all());
        ok(w.has(/При проверке неисправность была: покажите мастеру\./) && !w.has(/есть сейчас/), 'and not in the present', w.all());
        const file = fs.readFileSync(path.join(d.dir, 'faults.json'), 'utf8');
        ok(!/[Ѐ-ӿ]/.test(file) && file.length < 512 * 1024 && (fs.statSync(path.join(d.dir, 'faults.json')).mode & 0o077) === 0, 'on the disk: codes and times only, for this app only');
        /* a new start of the app: the old list, said to be old */
        const w2 = await world(Object.assign({ lang: 'ru', car: w.car }, d));
        w.car.units.forEach((u) => { u.read = 'silent'; });
        w.car.sent.length = 0;
        await w2.openPage(9000);
        ok(w2.has(/Так было сегодня в \d\d:\d\d\./) && w2.has(/^Включите зажигание$/) && sums(w2, 1, 1, true), 'started anew with the ignition off: the last list, and that it is old', w2.all());
        ok(w.car.sent.every((s) => /^DF 19/.test(s)), 'only a read');
        await w2.tap('clear', 9000);
        ok(!w2.target('hold') && writes(w.car.sent).length === 0, 'an old list cannot be cleared from', w2.all());
        for (let i = 0; i < 30; i++) w2.model.history.addClear({ at: Date.now(), target: 'all', sent: 1, stop: null, done: [DME], units: {} }, { gone: [], back: [], kept: [], unsure: [], unread: [], checked: true });
        eq(w2.model.history.items.length, 20, 'the last 20');
        await w2.tap('back'); await w2.tap('more'); await w2.tap('settings');
        await w2.tap('old');
        eq(w2.settings.get('scope'), 'all', 'the switch for the old ones');
        await w2.tap('lang:en');
        ok(w2.has(/^Show old ones too$/) && w2.has(/^Language$/), 'the language, at once', w2.all());
        await w2.tap('lang:auto');
        eq(w2.settings.get('uiLanguage'), 'auto', 'or as iDrive has it');
        i18n.forceLanguage(null);
    }
    part('5. the history and the settings', b);

    /* ---------------- 6. the example ---------------- */
    b = mark();
    {
        const d = dirs(), w = await opened(Object.assign({ units: [] }, d));
        const file = path.join(d.dir, 'faults.json');
        w.car.log.length = 0;
        await w.tap('example', 4000);
        ok(sums(w, 2, 6) && w.has(/^3 блока теряли связь$/), 'the example has a list', w.all());
        eq(((w.display.tabInfo || {}).badges || []).map((x) => x.text), ['ПРИМЕР'], 'the header says it is one');
        await w.tap('e:18:1D2008', 1500); await w.tap('master', 200);
        ok(w.has(/^01 07 02 28$/), 'its entries open', w.all());
        await w.tap('back');
        await w.tap('clear', 500);
        ok(!w.has(/Список сохранён/), 'it does not say that it saved anything');
        await hold(w, 2100, 500);
        ok(w.has(/^Стираю$/), 'it clears its made-up car', w.all());
        await w.run(30000);
        ok(w.has(/^Стёрто$/) && w.model.result.out.back.length === 2, 'with a result', w.all());
        eq(w.car.log, [], 'and not one byte went to the real one');
        eq([fs.existsSync(file), fs.readdirSync(path.join(d.shm, 'cat-faults'))], [false, ['pack.json']], 'nothing of it is kept or handed on');
        await w.tap('tolist'); await w.closePage();
        w.car.units.set(DME, { a: DME, type: '0A0B12', dtcs: { 140110: 8 }, delay: 40 });
        await w.openPage(6000);
        ok(w.model.demo === null && w.has(/^Было раньше: 1, сейчас нет$/) && w.has(/^Сейчас неисправностей не видно$/) && !((w.display.tabInfo || {}).badges || []).length, 'closed and opened: the real car', w.all());
        await w.tap('more'); await w.tap('settings'); await w.tap('example', 4000);
        w.car.log.length = 0;
        await w.tap('more'); await w.tap('settings'); await w.tap('example', 6000);
        ok(w.model.demo === null && w.has(/^Было раньше: 1, сейчас нет$/), 'the example ends from the settings, the real list is back', w.all());
        eq(writes(w.car.sent), [], 'and still nothing was written');
        const demo = fs.readFileSync(path.join(APP, 'demo.js'), 'utf8');
        eq((demo.match(/require\('[^']+'\)/g) || []).sort(), ["require('./hold')", "require('./mono')"], 'demo.js knows neither the transport nor the clear');
    }
    part('6. the example', b);

    /* ---------------- 7. the hand-off ---------------- */
    b = mark();
    {
        const d = dirs(), w = await opened(d), out = path.join(d.shm, 'cat-faults', 'out.json');
        const o = JSON.parse(fs.readFileSync(out, 'utf8'));
        eq(Object.keys(o), ['v', 'at', 'scope', 'units', 'list', 'cleared'], 'out.json: these members');
        eq([o.v, o.scope, o.cleared], [1, 'stored', null], 'its version and scope');
        eq(o.units, [[1, null, 'ok'], [18, '0A0B12', 'ok'], [41, '0A0B29', 'ok'], [48, null, 'ok'], [64, '0A0B40', 'ok'], [96, null, 'ok'], [99, '0A0B63', 'ok'], [109, '0A0B6D', 'ok']], 'the units');
        eq(o.list, [[18, '118001', 0x28], [18, '140110', 0x2F], [41, '480A12', 0xAF], [64, '80402F', 0x28], [99, 'E1A2B3', 0x28], [109, '802A1E', 0x04]], 'the entries');
        eq([fs.statSync(out).mode & 0o777, fs.statSync(path.dirname(out)).mode & 0o777], [0o644, 0o755], 'another app can read it and not write it');
        eq(fs.readdirSync(path.dirname(out)).sort(), ['out.json', 'pack.json'], 'and there is nothing else');
        eq(fs.readFileSync(path.join(path.dirname(out), 'pack.json'), 'utf8'), '{"v":1,"tag":null}', 'no private pack here');
        await w.tap('clear', 500); await hold(w, 2100, 60000);
        const o2 = JSON.parse(fs.readFileSync(out, 'utf8'));
        ok(o2.at > o.at && o2.list.length === 2, 'after a clear: the new list');
        eq(o2.cleared.units, [1, 18, 41, 48, 64, 96, 109], 'and which units confirmed it');
        /* a clear made while the clock was wrong */
        const { Handoff } = require(path.join(APP, 'handoff.js')), h9 = new Handoff({ dataDir: d.dir, log: w.log, base: path.join(d.shm, 'clock') }), DAY = 86400000;
        fs.mkdirSync(path.join(d.shm, 'clock'));
        const told = (off) => { h9.publish(w.model.shown, { at: w.model.shown.at + off, units: [18] }); return JSON.parse(fs.readFileSync(path.join(d.shm, 'clock', 'cat-faults', 'out.json'), 'utf8')).cleared; };
        eq([-1000, -399 * DAY, 0].map((x) => told(x) && told(x).units), [[18], [18], [18]], 'a clear before the read is told');
        eq([1, 3 * 365 * DAY, -1200 * DAY].map(told), [null, null, null], 'one that lies after it, or years before it (the clock was wrong), is left out, the list still goes');
        await w.tap('tolist');

        /* what comes back */
        const dir = path.join(d.shm, 'cat-clusters-faults'), file = path.join(dir, 'in.json');
        let tick = 0;
        const put = (text) => { fs.writeFileSync(file, text); fs.chmodSync(file, 0o644); tick++; fs.utimesSync(file, 1800000000 + tick, 1800000000 + tick); };
        fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
        w.car.log.length = 0;
        put(JSON.stringify({ v: 1, at: o2.at, texts: { '99:E1A2B3': { ru: 'Нет связи с антенной.', sure: 'known', care: 'show' }, '99:ABCDEF': { ru: 'Про это не спрашивали', sure: 'known', care: null }, '18:140110': { ru: 'Чужое', sure: 'known', care: null } } }));
        await w.tap('past'); await w.run(4000);
        ok(w.has(/^Нет связи с антенной\.$/), 'a text of the server is on the list, by itself', w.all());
        eq(Object.keys(w.model.handoff.texts()).sort(), ['18:140110', '99:E1A2B3'], 'only for codes this app has read');
        await w.tap('e:99:E1A2B3', 2000); await w.tap('master', 200);
        ok(w.has(/^Текст прислал ваш сервер\.$/) && w.has(/^Покажите мастеру\.$/), 'and says where it is from', w.all());
        await w.tap('back');
        const T1 = JSON.stringify(w.model.handoff.texts());
        w.car.log.length = 0;
        const evil = (x) => JSON.stringify({ v: 1, texts: { '99:E1A2B3': x } });
        const bad = {
            'no JSON': '{"v":1,"texts":', 'empty': '', 'a list': '[1]', 'null': 'null', 'v 2': '{"v":2,"texts":{"99:E1A2B3":{"ru":"x"}}}',
            'commands': JSON.stringify({ v: 1, clear: 'all', run: '14 FF FF FF', target: 223, token: 1, read: true, cmd: ['clear'], path: '../../../etc/passwd', texts: {} }),
            'a text of 301': evil({ ru: 'я'.repeat(301) }), 'two lines': evil({ ru: 'a\nb' }), 'an escape': evil({ ru: '\u001b[2J' }), 'right to left': evil({ ru: '\u202Eabc' }), 'a number': evil({ ru: 5 }), 'an object': evil({ ru: { a: 1 } }), 'nothing': evil(null),
            'odd keys': JSON.stringify({ v: 1, texts: { '099:E1A2B3': { ru: 'x' }, '99:e1a2b3': { ru: 'x' }, '../99:E1A2B3': { ru: 'x' }, '999:E1A2B3': { ru: 'x' }, '99:E1A2B3 ': { ru: 'x' } } }),
            'the prototype': '{"v":1,"__proto__":{"x":1},"texts":{"__proto__":{"ru":"x"},"constructor":{"ru":"x"}}}',
            'too big': JSON.stringify({ v: 1, pad: 'x'.repeat(260 * 1024), texts: { '99:E1A2B3': { ru: 'Слишком много' } } }),
            'deep': '{"v":1,"texts":' + '['.repeat(20000) + ']'.repeat(20000) + '}',
        };
        for (const k of Object.keys(bad)) { put(bad[k]); await w.run(4000); eq(JSON.stringify(w.model.handoff.texts()), T1, 'in.json, ' + k + ': nothing is taken over'); }
        const good = evil({ ru: 'Другой текст' });
        fs.unlinkSync(file); fs.writeFileSync(path.join(d.shm, 'elsewhere'), good); fs.symlinkSync(path.join(d.shm, 'elsewhere'), file); await w.run(4000);
        eq(JSON.stringify(w.model.handoff.texts()), T1, 'a link: not followed');
        fs.unlinkSync(file); fs.chmodSync(dir, 0o777); put(good); await w.run(4000);
        eq(JSON.stringify(w.model.handoff.texts()), T1, 'a folder anybody can write to: not believed');
        fs.chmodSync(dir, 0o755); fs.unlinkSync(file); fs.mkdirSync(file); await w.run(4000);
        eq(JSON.stringify(w.model.handoff.texts()), T1, 'a folder of that name: nothing');
        fs.rmdirSync(file);
        eq(w.car.log, [], 'whatever lies there: not one byte is sent');
        eq(errors(w), [], 'and no errors');
        put(good); await w.run(4000);
        ok(w.has(/^Похоже: Другой текст$/), 'the next good one is taken', w.all());
        await w.closePage();
        put(evil({ ru: 'Третий текст' })); await w.run(20 * 60000);
        ok(JSON.stringify(w.model.handoff.texts()).indexOf('Третий') < 0, 'with the page closed nobody looks');
        const w2 = await world(Object.assign({ lang: 'ru', car: w.car }, d, { shm: path.join(d.shm, 'none') }));
        await w2.openPage(6000);
        ok(sums(w2, 1, 1), 'after a start: the list', w2.all());
        await w2.tap('past', 300);
        ok(w2.has(/^Похоже: Другой текст$/) && !errors(w2).length, 'after a start the texts are still there; without shared memory all goes on', w2.all());
        /* the head unit was restarted before anybody took the list, and the car sleeps: the last list of the history is put out again */
        const shm = path.join(d.shm, 'empty'), units3 = units(); units3.forEach((u) => { u.read = 'silent'; });
        fs.mkdirSync(shm);
        const w4 = await world(Object.assign({ lang: 'ru', units: units3 }, d, { shm }));
        await w4.openPage(40000);
        const again = JSON.parse(fs.readFileSync(path.join(shm, 'cat-faults', 'out.json'), 'utf8')), newest = w4.model.history.items.find((i) => i.k !== 'clear');
        ok(w4.has(/^Включите зажигание$/) && again.at === newest.at && JSON.stringify(again.list) === JSON.stringify(newest.l) && again.units.length === newest.u.length, 'nobody had taken the list and shared memory is empty: it is put out again, with its own time', [again, w4.all()]);
        const st4 = fs.statSync(path.join(shm, 'cat-faults', 'out.json')).ino; await w4.closePage(); await w4.openPage(3000);
        eq(fs.statSync(path.join(shm, 'cat-faults', 'out.json')).ino, st4, '... once: one that is there is left alone');
        /* what can be reached from the file that reads it */
        const src = fs.readFileSync(path.join(APP, 'handoff.js'), 'utf8');
        eq((src.match(/require\('[^']+'\)/g) || []).sort(), ["require('./files')", "require('./kept_pack')", "require('./mono')", "require('fs')", "require('path')"], 'handoff.js knows neither the reads nor the clear');
        const back = fs.readFileSync(path.join(APP, 'model.js'), 'utf8').match(/handoff\.\w+/g).sort();
        eq(Array.from(new Set(back)), ['handoff.know', 'handoff.opened', 'handoff.publish', 'handoff.take', 'handoff.there', 'handoff.why'], 'the model gives the list, hears "there is something new" and asks why there are no words, nothing else');
        /* another's folder in our place */
        const d3 = dirs();
        fs.symlinkSync(d3.dir, path.join(d3.shm, 'cat-faults'));
        const w3 = await opened(d3);
        ok(!fs.existsSync(path.join(d3.dir, 'out.json')) && sums(w3, 2, 4), 'a link in the place of our folder: nothing is written through it');
    }
    part('7. the hand-off', b);

    {
        /* why an entry has no words, as Cat Clusters says it: each in its own words, at once, never a bare "no explanation" */
        const d = dirs(), w = await opened(d), dir = path.join(d.shm, 'cat-clusters-faults'), file = path.join(dir, 'in.json'), at = w.model.shown.at;
        let tick = 0;
        const put = (x) => { fs.writeFileSync(file, JSON.stringify(Object.assign({ v: 1, at, texts: {} }, x))); tick++; fs.utimesSync(file, 1800000000 + tick, 1800000000 + tick); };
        await w.tap('past', 300);
        ok(w.has(/^Объяснение придёт, когда у машины будет интернет$/), 'nobody has answered yet: it is on its way', w.all());
        await w.run(45000);
        ok(w.has(/^Объяснения нет: его приносит Cat Clusters$/), 'nobody answers at all: who brings them', w.all());
        fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
        const said = {};
        for (const [x, re] of [
            [{ link: 'off', at: 0 }, /^Объяснения нет: сервер не подключён$/], [{ link: 'wait' }, /^Объяснение придёт, когда у машины будет интернет$/], [{ link: 'late' }, /^Сервер пока не дал объяснения, спрошу ещё раз$/], [{ link: 'refused' }, /^Объяснения нет: сервер отказал$/],
            [{ link: 'refused', at: at - 1 }, /^Объяснения нет: его приносит Cat Clusters$/], [{ link: 'refused', none: { '99:E1A2B3': 'bmw' } }, /^BMW этот код не описывает$/],
            [{ link: 'done', none: { '99:E1A2B3': 'soon' } }, /^Сервер ищет, что это значит$/], [{ link: 'done', none: { '99:E1A2B3': 'held' } }, /^Объяснение придёт позже$/], [{ link: 'done', none: { '99:E1A2B3': 'many' } }, /^У BMW для этого кода несколько описаний$/],
            [{ link: 'done', none: { '99:E1A2B3': 'server' } }, /^Ваш сервер не знает этого кода$/], [{ link: 'done' }, /^Ваш сервер не знает этого кода$/], [{ link: 'done', none: { '99:E1A2B3': 'erase' } }, /^Ваш сервер не знает этого кода$/],
            [{ link: 'done', at: at - 1 }, /^Объяснения нет: его приносит Cat Clusters$/], [{ link: 'done', none: { '99:E1A2B3': 'bmw' } }, /^BMW этот код не описывает$/], [{ link: 'off', at: 0, none: { '99:E1A2B3': 'bmw' } }, /^BMW этот код не описывает$/],
        ]) { put(x); await w.run(4000); ok(w.has(re), 'the way is ' + JSON.stringify(x), w.all()); said[w.seen.map((t) => t.s).find((s) => re.test(s))] = true; }
        eq(Object.keys(said).length, 10, 'ten different sentences (a word on an older list only, long after ours: nobody is there any more)');
        w.model.handoff.opened(); put({ link: 'done', at: at - 1 }); await w.run(4000);
        ok(w.has(/^Объяснение придёт, когда у машины будет интернет$/), 'a word on an older list only, ours put out just now: it is on its way', w.all());
        put({ link: 'off', at: 0 }); await w.run(4000); await w.tap('e:99:E1A2B3', 300);
        ok(w.has(/Подключите его в Cat Clusters: «Ещё › Сервер»\./), 'not linked: and where to do it', w.all());
        put({ link: 'done', texts: { '99:E1A2B3': { ru: 'Выдуманный текст', sure: 'known', care: null, by: 'bmw' } } }); await w.run(4000);
        ok(w.has(/^BMW: «Выдуманный текст»$/) && !w.has(/Подключите/), 'a text that comes while the entry is open appears by itself', w.all());
        eq(errors(w), [], 'no error');
    }
    {
        /* one that is there now and that only BMW's title is known of: what is certain first, BMW's words as BMW's, no cause made up */
        const d = dirs(), w = await opened(Object.assign({ units: clean([{ a: DME, type: '0A0B12', dtcs: { A1B2C3: 0x2F } }, { a: HU, type: '0A0B63', dtcs: { E00001: 0x2F } }, { a: DSC, type: '0A0B29', dtcs: { ABC0DE: 0x2F } }]) }, d));
        ok(w.has(/^Двигатель: есть неисправность$/) && w.has(/^Экран iDrive: есть неисправность$/) && w.has(/^Тормоза и стабилизация: есть неисправность$/) && w.texts().filter((s) => /^Объяснение придёт/.test(s)).length === 1, 'nothing known yet: whose it is, that it is there (no word of lost contact, though the code looks like one), and once for all of them why there are no words', w.all());
        ok(w.has(/^Лучше скорее показать мастеру\.$/) && w.has(/^Покажите мастеру\.$/) && !w.has(/когда будете в сервисе/), 'the brakes do not wait, the others: to a workshop, and not that it can wait', w.all());
        const dir = path.join(d.shm, 'cat-clusters-faults'); fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
        fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify({ v: 1, at: w.model.shown.at, link: 'done', none: {}, texts: { '18:A1B2C3': { ru: 'Выдуманный датчик (Проба, 0x1F): обрыв', sure: 'known', care: null, by: 'bmw' } } }));
        await w.run(4000);
        ok(w.has(/^Двигатель: есть неисправность$/) && w.has(/^BMW: «Выдуманный датчик \(Проба\): обрыв»$/), 'BMW\'s title is shown as BMW\'s words, without the numbers in it', w.all());
        await w.tap('e:18:A1B2C3', 300);
        ok(w.has(/^Двигатель: есть неисправность$/) && w.has(/^Это слова BMW\. Причину они не называют\.$/) && w.has(/^Если на приборах горит красная лампа, остановитесь\. Можно ли ехать, по коду не узнать\.$/) && !w.has(/0x|A1B2C3/), 'its page: only the title is known, no cause, and what the lamps say about driving', w.all());
        await w.tap('master', 300);
        ok(w.has(/^BMW: «Выдуманный датчик \(Проба, 0x1F\): обрыв»$/) && w.has(/^A1B2C3$/), '«Для мастера»: BMW\'s words whole', w.all());
        w.model.handoff._texts['18:A1B2C3'].ru = 'Kl\u00fcger \u2018A\u2019 \u201cB\u201d 1\u20102'; w.model.changed(); await w.run(100);
        ok(w.has(/^BMW: «Klueger 'A' "B" 1-2»$/), 'signs that the font has not stand as plain ones', w.all());
        eq(errors(w), [], 'no error');
    }
    {
        /* many units that lost contact: together, only when not there now, only by what is known of the code */
        const LOST = { E00001: 0x28, A00002: 0x28 }, MORE = { C00003: 0x28, B00004: 0x28, C00005: 0x2F }, gone = (n) => 'Выдуманное сообщение ' + n + ' отсутствует';
        const d = dirs(), w = await opened(Object.assign({ units: clean([{ a: HU, type: '0A0B63', dtcs: LOST }, { a: BDC, type: '0A0B40', dtcs: { '80402F': 0x28 } }]) }, d));
        const dir = path.join(d.shm, 'cat-clusters-faults'), say = async (texts) => {
            const x = {}; Object.keys(texts).forEach((k) => { x[k] = Object.assign({ ru: 'x', sure: 'known', care: null, by: 'bmw' }, texts[k]); });
            fs.writeFileSync(path.join(dir, 'in.json.tmp'), JSON.stringify({ v: 1, at: w.model.shown.at, link: 'done', none: {}, texts: x })); fs.renameSync(path.join(dir, 'in.json.tmp'), path.join(dir, 'in.json')); await w.run(4000);
        };
        fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
        await say({ '99:E00001': { ru: gone(1) }, '99:A00002': { ru: gone(2) } });
        ok(sums(w, 0, 3) === false && w.has(/^Было раньше: 3, сейчас нет$/) && !w.target('lost'), 'two of them are not many', w.all());
        Object.assign(w.car.units.get(HU).dtcs, MORE);
        await w.tap('read', 9000);
        ok(!w.target('lost') && w.has(/^Экран iDrive: есть неисправность$/) && w.has(/^Было раньше: 5, сейчас нет$/), 'codes that only look like it, without a text: no word of lost contact', w.all());
        await say({ '99:C00003': { ru: gone(3), sure: 'likely' }, '99:C00005': { ru: gone(5), sure: 'likely' } });
        ok(!w.target('lost') && w.has(/^Экран iDrive: есть неисправность$/) && w.has(/^BMW о другом блоке: «Выдуманное сообщение 5 отсутствует»$/), 'BMW\'s title of another unit: said as that, and no more made of it', w.all());
        await say({ '99:C00003': { ru: gone(3), by: 'claude' }, '99:C00005': { ru: gone(5) } });
        ok(!w.target('lost') && w.has(/^Экран iDrive: пропала связь с другим блоком$/), 'a guess of Claude\'s puts nothing away; BMW\'s own title of this very code makes the sentence', w.all());
        await say({ '99:C00003': { ru: gone(3) } });
        ok(w.has(/^Есть 1 неисправность сейчас$/) && w.has(/^1 блок терял связь$/) && w.has(/^Было раньше: 2, сейчас нет$/) && w.target('e:99:C00005'), 'three and more: one row, which counts the units; the one that is there now stands by itself', w.all());
        ok(w.has(/^Так бывает после перезапуска приборов или разряженного аккумулятора\.$/), 'and why that may be', w.all());
        const F = require(path.join(APP, 'meaning.js')).lostContact, x = (a, code) => ({ a, code, st: 0x28 }), by = (text, of, sure) => ({ by: 'server', of: of || 'bmw', sure: sure || 'known', text });
        ok(['Нет связи с блоком', 'Сообщение (0x1) отсутствует, отправитель Проба', 'Message missing, transmitter example', 'Проба: потеря связи', 'Сообщение не актуально, получатель Проба'].every((t) => F(x(99, 'B00001'), by(t))), 'by the words of a text');
        ok(['Датчик не отвечает правдоподобно', 'Обрыв провода выдуманного датчика', 'Сигнал выдуманного датчика недостоверен', 'Датчик: замыкание на массу', 'Связь есть'].every((t) => !F(x(99, 'E00001'), by(t))), 'and whatever else a text says, it is none, whatever the code looks like');
        ok(['claude', 'table', null].every((of) => !F(x(99, 'E00001'), Object.assign(by('Нет связи с блоком'), { of }))) && !F(x(99, 'E00001'), by('Нет связи с блоком', 'bmw', 'likely')) && ['C00001', 'D00001', 'E00001', 'CF0001'].every((c) => [24, 41, 99].every((a) => !F(x(a, c), { by: null, of: null, sure: null, text: null }))), 'a guess, a title of another unit, no text at all: never');
        ok(F(x(24, 'CF0486'), { by: 'table', text: 'x' }) && !F(x(41, '480A12'), { by: 'table', text: 'Нет связи с блоком' }), 'of our own table by its line, not by its words');
        eq(errors(w), [], 'no error');
    }
    {
        /* a lamp that a unit asks for; what nobody has judged is never told to wait; what all would say alike is said once */
        const LAMP = /^Блок просит зажечь лампу на приборах\.$/, DRIVE = /^Если на приборах горит красная лампа, остановитесь\. Можно ли ехать, по коду не узнать\.$/, WAIT = /когда будете в сервисе/, SOON = /^Лучше скорее показать мастеру\.$/;
        const count = (w, re) => w.texts().filter((s) => re.test(s)).length, FUEL = 23, EGS = 24;
        const make = async (units, texts, o) => {
            const d = dirs(), w = await opened(Object.assign({ units: clean().filter((u) => !units.some((v) => v.a === u.a)).concat(units) }, d, o)), dir = path.join(d.shm, 'cat-clusters-faults');
            fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
            fs.writeFileSync(path.join(dir, 'in.json'), JSON.stringify({ v: 1, at: w.model.shown.at, link: 'done', none: {}, texts: texts || {} })); await w.run(4000);
            return w;
        };
        const T = (ru, care) => ({ ru, sure: 'known', care: care || null, by: 'bmw' });
        const w = await make([{ a: DME, type: '0A0B12', dtcs: { A1B2C3: 0xAF } }, { a: FUEL, type: '0A0B17', dtcs: { A1B2C4: 0x2F } }], { '18:A1B2C3': T('Выдуманное давление: ниже допустимого', 'show'), '23:A1B2C4': T('Выдуманный насос: остановка') });
        ok(w.has(/^Лучше скорее показать мастеру\. Блок просит зажечь лампу на приборах\.$/) && w.has(/^Покажите мастеру\.$/) && !w.has(WAIT), 'the unit asks for a lamp: said on the first page, and soon; the other one: to a workshop, never that it can wait', w.all());
        ok(count(w, DRIVE) === 1 && w.texts().findIndex((s) => DRIVE.test(s)) === w.texts().findIndex((s) => /^Есть 2 неисправности сейчас$/.test(s)) + 1, 'may I drive: once, right under the answer', w.all());
        await w.tap('e:18:A1B2C3', 1500);
        ok(w.has(SOON) && w.has(LAMP) && !w.has(WAIT), 'its page says the same', w.all());
        await w.tap('back');
        const M = require(path.join(APP, 'meaning.js')), care = (a, code, st, texts) => { const e = { a, code, st }; return M.careOf(e, M.meaning(e, 'ru', texts || {})); }, own = (c) => ({ '99:A1B2C3': { ru: 'x', sure: 'known', care: c, by: 'table' } });
        eq([care(DME, 'A1B2C3', 0xAF), care(DME, 'A1B2C3', 0x2F), care(DME, 'A1B2C3', 0xA8), care(DME, 'A1B2C3', 0x28), care(BAG, 'A1B2C3', 0xA8), care(DME, 'A1B2C3', 0x2F, { '18:A1B2C3': T('x', 'show') }), care(DME, 'A1B2C3', 0x28, { '18:A1B2C3': T('x', 'show') }), care(DSC, 'A1B2C3', 0x2F), care(BDC, '804081', 0x2F), care(BDC, '804081', 0xAF), care(99, 'A1B2C3', 0x2F, own('show')), care(99, 'A1B2C3', 0x2F, own(null))],
            ['soon', 'ask', 'soon', null, 'soon', 'ask', 'ask', 'soon', 'show', 'show', 'show', null], 'only where our own table has judged the code may it wait');
        w.car.speed = 40; await w.run(1500);
        ok(w.has(DRIVE) && w.has(/Блок просил зажечь лампу на приборах\.$/) && !w.has(/просит/), 'on the road, the list of before: the red lamp still, and what the unit asked for then', w.all());
        const two = await make([{ a: DME, type: '0A0B12', dtcs: { A1B2C3: 0xAF } }, { a: FUEL, type: '0A0B17', dtcs: { A1B2C4: 0xAF } }], { '18:A1B2C3': T('Выдуманное давление: ниже допустимого') });
        ok(count(two, SOON) === 1 && count(two, LAMP) === 2 && count(two, /^Ваш сервер не знает этого кода$/) === 1, 'the same advice for both: once, above them; the lamp and the reason stay where they belong', two.all());
        const three = await make([{ a: DME, type: '0A0B12', dtcs: { A1B2C3: 0x2F } }, { a: BDC, type: '0A0B40', dtcs: { E1B2C4: 0x2F, '80402F': 0x28 } }, { a: 96, type: '0A0B60', dtcs: { A1B2C5: 0x2F, A1B2C6: 0x28 } }]);
        ok(count(three, /^Покажите мастеру\.$/) === 1 && count(three, /^Ваш сервер не знает этого кода$/) === 1 && count(three, /: есть неисправность$/) === 3 && three.target('past') && three.page.area.max === 0, 'three without a text: the reason and the advice once, and all of it in view', [three.page.area, three.all()]);
        const one = await make([{ a: EGS, type: '0A0B18', dtcs: { A1B2C3: 0x2F } }]), at = one.texts();
        ok(at.findIndex((s) => /^Коробка передач: /.test(s)) < at.indexOf('Покажите мастеру.') && count(one, DRIVE) === 1, 'one alone keeps its own', one.all());
        const none = await make([{ a: EGS, type: '0A0B18', dtcs: { A1B2C3: 0x28 } }]);
        ok(!none.has(DRIVE) && !none.has(/ехать/), 'nothing there now: not a word about driving', none.all());
        /* two messages of one unit, which only the words in the bracket tell apart */
        const same = await make([{ a: DSC, type: '0A0B29', dtcs: { D00001: 0x2F, D00002: 0x2F } }], { '41:D00001': T('Сообщение (выдуманный угол, 0x111) отсутствует, получатель ААА'), '41:D00002': T('Сообщение (выдуманная скорость, 0x222) отсутствует, получатель ААА') });
        ok(same.has(/^BMW: «Сообщение \(выдуманный угол\) отсутствует, получатель ААА»$/) && same.has(/^BMW: «Сообщение \(выдуманная скорость\) отсутствует, получатель ААА»$/), 'the words of a bracket stay', same.all());
        eq(['А (Проба, 0x1F) б', 'А (0x1F) б', 'А (- 0x1F) б', 'А (Проба, 42, 0x1F)', 'А (Проба 2, ID: 0x1F)', 'А (0x1-0x2, Проба, канал 3)', 'А (Канал 3: 0x1F)', 'А (Проба) б', '(0x1F)', 'А 0x1F'].map(M.title), ['А (Проба) б', 'А б', 'А б', 'А (Проба)', 'А (Проба 2)', 'А (Проба, канал 3)', 'А (Канал 3)', 'А (Проба) б', '(0x1F)', 'А 0x1F'], 'only the numbers go');
        [w, two, three, one, none, same].forEach((v) => eq(errors(v), [], 'no error'));
    }
    b = mark();
    {
        /* what may not be put away as «was, not now», and when the tick may stand */
        const F = path.join, EGS = 24, NOT_CHECKED = /^Машина ещё не перепроверила: /, SEEN_NONE = /^Сейчас неисправностей не видно$/, ALL = /^Стереть все записи$/, OLD = /^Стереть старые записи$/, T = (ru) => ({ ru, sure: 'known', care: null, by: 'bmw' });
        const make = async (units, texts, o) => {
            const d = dirs(), w = await opened(Object.assign({ units: clean().filter((u) => !units.some((v) => v.a === u.a)).concat(units) }, d, o)), dir = F(d.shm, 'cat-clusters-faults');
            fs.mkdirSync(dir, 0o755); fs.chmodSync(dir, 0o755);
            fs.writeFileSync(F(dir, 'in.json'), JSON.stringify({ v: 1, at: w.model.shown.at, link: 'done', none: {}, texts: texts || {} })); await w.run(4000);
            return w;
        };
        const at = (a, st, code) => ({ a, type: '0A0B12', dtcs: { [code || 'A1B2C3']: st } });
        // every status byte that a unit can keep an entry with: by the bits, not by our words for them
        for (const st of [0x28, 0x08, 0x24, 0xA8, 0x88, 0x68, 0x58, 0x48, 0x44, 0x2E, 0x0A, 0xE8, 0x2F, 0xAF]) {
            const w = await make([at(DME, st)]), sure = !(st & 0xD3), name = '0x' + st.toString(16).toUpperCase();
            eq([w.tick(), w.has(NONE_NOW), w.has(/сейчас нет$/)], [sure, sure, !(st & 0xD1)], name + ': the tick and «нет» only for what was checked again and is gone; «сейчас нет» never for what was not');
            ok(w.has(st & 0x81 ? ALL : OLD) && !w.has(st & 0x81 ? OLD : ALL), name + ': the red button says what it erases', w.all());
            ok(!!w.target('e:18:A1B2C3') === !!(st & 0x81) && !!w.target('past') === !(st & 0x81), name + ': a card for what is there now or asks for a lamp, a closed row for the rest', w.all());
        }
        /* a lamp asked for, and the fault not there at this moment: even where the entries speak of lost contact */
        const lost = {}, U = [BAG, DSC, EPS], C3 = ['E00001', 'E00002', 'E00003'];
        U.forEach((a) => C3.forEach((c, i) => { lost[a + ':' + c] = T('Выдуманное сообщение ' + a + i + ' отсутствует'); }));
        const three = (st) => U.map((a) => ({ a, type: '0A0B0C', dtcs: { E00001: st, E00002: st, E00003: st } }));
        let w = await make(three(0xA8), lost);
        ok(!w.target('lost') && !w.target('past') && !w.tick() && !w.has(NONE_NOW) && !w.has(SEEN_NONE) && w.has(/^3 блока просят зажечь лампу на приборах$/), 'nine entries of the airbags, the brakes and the steering that ask for a lamp: none is folded away', w.all());
        ok(w.has(/^Лучше скорее показать мастеру\.$/) && w.has(/^Если на приборах горит красная лампа, остановитесь\./) && w.has(/^Подушки и ремни безопасности: пропадала связь с другим блоком$/) && w.has(/^Блок просит зажечь лампу на приборах\.$/), 'what to do, and when to stop', w.all());
        await w.tap('more'); await w.tap('tech', 300);
        ok(w.has(/^просит лампу$/) && !w.has(/^была, сейчас нет$/), 'the list for the workshop has the lamp too', w.all());
        w = await make(three(0x28), lost);
        ok(w.target('lost') && w.tick() && w.has(/^3 блока теряли связь$/), 'the same without a lamp, checked again: one closed row, and the tick', w.all());
        w = await make([at(DSC, 0x2F, 'E00001'), at(DME, 0xA8), at(EGS, 0x28)], { '41:E00001': T('Выдуманное сообщение отсутствует') });
        const keys = w.targets().map((t) => t.key).filter((k) => /^e:|^past$/.test(k));
        eq([keys, w.has(/^Есть 1 неисправность сейчас$/)], [['e:41:E00001', 'e:18:A1B2C3', 'past'], true], 'what is there now first, then the lamp, then the closed row');
        /* not checked again yet; and there since the ignition was switched on, but not at this moment */
        w = await make([at(DSC, 0x68), at(BAG, 0x58), at(EGS, 0x28)]);
        ok(w.has(SEEN_NONE) && w.has(/^Машина ещё не перепроверила: 2$/) && w.has(/^Было раньше: 3$/), 'two that their units have not checked again: said in a line, and nowhere «сейчас нет»', w.all());
        await w.tap('past', 300);
        ok(w.texts().filter((s) => /^ещё не проверена$/.test(s)).length === 2 && !w.has(/Сейчас этого нет/) && w.has(/Блоки ещё не всё/), 'opened: which ones', w.all());
        await w.tap('e:41:A1B2C3', 1500);
        ok(w.has(/^Была раньше\. Есть ли она сейчас, блок ещё не проверил\.$/) && !w.has(/сейчас её нет/), 'the entry\'s page says the same', w.all());
        w.car.speed = 40; await w.run(1500); await w.tap('back'); await w.tap('back');
        ok(w.has(/^Неисправностей не было видно$/) && w.has(/^Машина тогда ещё не перепроверила: 2$/), 'the list of before: in the past', w.all());
        w = await make([at(DME, 0x2E)]);
        ok(w.has(SEEN_NONE) && w.has(/^Появлялись и пропали: 1$/) && !w.has(NOT_CHECKED), 'one that came and went in this very drive', w.all());
        /* several of one unit without words: one card with their number, and only their codes tell them apart */
        w = await make([{ a: DME, type: '0A0B12', dtcs: { A1B2C1: 0x2F, A1B2C2: 0xAF, A1B2C3: 0x2F, A1B2C4: 0xA8, A1B2C5: 0x2F } }], { '18:A1B2C5': T('Выдуманный датчик: обрыв') });
        eq(w.targets().map((t) => t.key).filter((k) => /^e:/.test(k)), ['e:18:A1B2C2', 'e:18:A1B2C5', 'e:18:A1B2C4'], 'three alike are one card; the one with words and the one that only asks for a lamp stand by themselves');
        ok(w.has(/^Есть 4 неисправности сейчас$/) && w.has(/^Двигатель: 3 неисправности$/) && w.has(/^Лучше скорее показать мастеру\. Блок просит зажечь лампу на приборах\.$/), 'their number, and the most that one of them asks for', w.all());
        await w.tap('e:18:A1B2C2', 300);
        ok(['A1B2C1', 'A1B2C2', 'A1B2C3'].every((c) => w.has(new RegExp('^' + c + '$')) && w.target('e:18:' + c)) && !w.has(/A1B2C[45]/) && w.has(/^есть сейчас · лампа$/), 'opened: each with its code', w.all());
        await w.tap('e:18:A1B2C3', 1500);
        ok(w.has(/^Двигатель: есть неисправность$/) && w.has(/^A1B2C3$/), 'and each opens', w.all());
        /* the question names what is there now; right after the clear nobody knows yet that there is nothing */
        w = await make([at(EGS, 0x2F), at(DME, 0x28), at(DSC, 0x28)]);
        await w.tap('clear', 12000);
        ok(w.has(/^3 блока, 3 записи$/) && w.has(/^Из них 1 есть прямо сейчас, сотрётся и она$/), 'the question: how many of them are there now, and that they go too', w.all());
        await hold(w, 2100, 60000); await w.tap('tolist', 500);
        ok(!w.tick() && !w.has(NONE_NOW) && w.has(/^Стёрто, новых записей пока нет$/) && w.has(/Блоки могли ещё не всё проверить заново/), 'right after the clear: erased, and no word of «no defects»', w.all());
        await w.tap('read', 12000);
        ok(!w.tick() && w.has(/^Стёрто, новых записей пока нет$/), 'read once more: the same', w.all());
        await w.tap('more'); await w.tap('history');
        ok(w.has(/^Стёрто, новых записей пока нет$|^После стирания записей не было$/) && !w.has(/^Неисправностей не было$/), 'and in the history', w.all());
        await w.tap('back'); await w.tap('back');
        await w.run(31 * 60000); await w.tap('read', 12000);
        ok(w.tick() && w.has(NONE_NOW), 'half an hour later an empty list is «no defects» again', w.all());
        w = await make([at(EGS, 0x28), at(DME, 0x28)]);
        Object.assign(w.car.units.get(DME), { back: { A1B2C3: 0x68 } });
        await w.tap('clear', 12000);
        ok(!w.has(/прямо сейчас/), 'nothing there now: nothing said of it', w.all());
        await hold(w, 2100, 60000);
        ok(w.has(/^записана снова, ещё не проверена$/) && w.has(/Есть ли неисправность/) && !w.has(/неисправности нет/), 'one that is stored again and not checked: not «gone»', w.all());
        await w.tap('tolist', 500);
        ok(!w.tick() && w.has(SEEN_NONE) && w.has(/^Стёрто недавно\. Проверьте снова после поездки\.$/), 'and the list says so too', w.all());
        /* what is a lost contact by BMW's words, and what only looks like one */
        const L0 = require(F(APP, 'meaning.js')).lostContact, by = (t) => L0({ a: 99, code: 'B00001', st: 0x28 }, { by: 'server', of: 'bmw', sure: 'known', text: t });
        eq(['Сообщение (0x1) отсутствует, отправитель Проба', 'Нет связи с выдуманным блоком', 'Message (example) missing'].map(by), [true, true, true], 'lost contact by the words outside the brackets');
        eq(['Сообщение Проба отсутствует: неверная контрольная сумма', 'Сообщение Проба: счётчик, отсутствует', 'Message missing: alive counter', 'Выдуманный датчик (сообщение отсутствует)', 'Проба (влияние (нет связи с блоком)): обрыв', 'Выдуманный насос, LIN: нет связи', 'LIN component example: no communication'].map(by), new Array(7).fill(false), 'a wrong checksum or counter, words in a bracket, a part on the unit\'s own bus: ordinary faults');
    }
    part('7b. what is not over yet', b);

    /* ---------------- 8. every page ---------------- */
    b = mark();
    for (const lang of ['ru', 'en']) {
        const L = { lang };
        {
            // the made-up car of the example, as the app draws it (its mark is taken for the pictures by the badge)
            const w = await opened({ units: [], lang });
            look(w, 'ignition', L);
            await w.tap('example', 400); look(w, 'reading', L);
            await w.run(4000); look(w, 'list', L);
            const a = w.page.area, t = w.target('e:18:1D2008');
            ok(a.max === 0 && t && w.target('lost') && w.target('past'), 'the example\'s whole answer is in view, nothing to scroll (' + lang + ')', a);
            await w.tap('lost', 300); look(w, 'lost', L);
            ok(w.targets().filter((q) => /^e:/.test(q.key)).length === 4, 'the units that lost contact, opened by a press (' + lang + ')', w.all());
            await w.tap('back'); await w.tap('more', 300); look(w, 'more', L);
            await w.tap('tech', 300); look(w, 'workshop', L);
            const a2 = w.page.area;
            await w.finger(1, 900, 400, 20); await w.finger(2, 900, 300, 20); await w.finger(2, 900, 100, 20); await w.finger(3, 900, 100, 300);
            ok(a2.max > 0 && w.page.scroll.tech > 0 && w.page.top().v === 'tech', 'the finger drags a long list and opens nothing (' + lang + ')', [a2.max, w.page.scroll.tech, w.page.top().v]);
            look(w, 'workshop_end', L);
            await w.tap('back'); await w.tap('back'); await w.tap('past', 300); look(w, 'before', L);
            await w.push('S'); await w.knobTo('e:109:802A1E'); await w.run(200); look(w, 'before_knob', L);
            const f = w.page.places.find((p) => p.key === 'e:109:802A1E');
            ok(f.y >= w.page.area.y0 - 1 && f.y + f.h - 8 <= w.page.area.y1 + 1, 'the row the controller is on is in view (' + lang + ')', [f.y, f.h, w.page.area]);
            await w.press(2000); look(w, 'entry_seen', L);
            await w.push('W'); await w.push('W'); await w.knobTo('e:18:1D2008'); await w.press(2000); look(w, 'entry', L);
            await w.tap('master', 300); look(w, 'entry_workshop', L);
            await w.push('W'); await w.tap('e:41:480A12', 2000); await w.tap('master', 300); look(w, 'entry_nothing', L);
            await w.tap('clear', 300); look(w, 'confirm_unit', L);
            await w.tap('back'); await w.tap('back'); await w.tap('past'); await w.knobTo('e:99:B1A2B3'); await w.tap('e:99:B1A2B3', 2000); look(w, 'entry_unknown', L);
            await w.tap('back'); await w.tap('back');
            await w.tap('clear', 300); look(w, 'confirm', L);
            const h = w.target('hold');
            await w.finger(1, h.x + 200, h.y + 40, 1200); look(w, 'confirm_held', L);
            await w.run(1000); await w.finger(3, h.x + 200, h.y + 40, 1200); look(w, 'progress', L);
            while (w.model.progress && w.model.progress.step !== 'unit') await w.run(100);
            await w.run(200); look(w, 'progress_unit', L);
            while (w.model.busy !== 'checking') await w.run(100);
            await w.run(100); look(w, 'checking', L);
            await w.run(8000); look(w, 'result', L);
            await w.tap('tolist'); await w.tap('more'); await w.tap('settings'); look(w, 'settings', L);
        }
        {
            const w = await opened({ lang });
            await w.tap('clear', 300);
            w.car.rpm = 700; await w.run(1200); look(w, 'confirm_engine', L);
            w.car.rpm = 0; w.car.state = 10; await w.run(1200); look(w, 'confirm_ready', L);
            w.car.state = 7; await w.run(4 * 60000); look(w, 'confirm_stale', L);
            await w.tap('again', 100); look(w, 'confirm_reading', L); await w.run(9000);
            await hold(w, 2100, 60000); look(w, 'result_real', L);
            await w.tap('tolist'); await w.tap('more'); await w.tap('history'); look(w, 'history', L);
            await w.tap('h:1'); look(w, 'history_clear', L); await w.tap('back'); await w.tap('h:2'); look(w, 'history_list', L);
            await w.tap('back'); await w.tap('back'); await w.tap('back');
            w.car.speed = 60; await w.run(1500); look(w, 'moving', L);
            await w.tap('e:41:480A12', 1000); look(w, 'entry_moving', L);
        }
        {
            const w = await opened({ lang, speed: 60 }); look(w, 'moving_first', L);
            await w.tap('more'); await w.tap('history'); look(w, 'history_empty', L);
            const w2 = await opened({ lang, units: clean([{ a: BDC, dtcs: {} }]) }); look(w2, 'empty', L);
            ok(w2.has(/^(Сейчас неисправностей нет|No defects now)$/) && !w2.has(/^(Проверено не всё|Not everything was read)$/), 'everybody answered and has nothing: no faults (' + lang + ')', w2.all());
            const w8 = await opened({ lang, units: clean([{ a: BDC, dtcs: {} }]) }); w8.car.units.get(64).read = 'silent'; await w8.tap('read', 12000); look(w8, 'empty_part', L);
            if (w8.model.shown.units.some((u) => u.how !== 'ok')) ok(!w8.has(/^(Сейчас неисправностей нет|No defects now)$/) && w8.has(/^(Проверено не всё|Not everything was read)$/), 'one that did not answer: not "no faults" (' + lang + ')', w8.all());
            else ok(false, 'a unit that is silent is on the list (' + lang + ')', w8.model.shown.units);
            const w3 = await opened({ lang, noLink: true }); look(w3, 'no_link', L);
            /* lamps, what is not checked again, several of one unit, right after a clear */
            const five = {}; for (let i = 0; i < 5; i++) five['A1B2C' + i] = i ? 0x2F : 0xAF;
            const wl = await opened({ lang, units: clean([{ a: DME, type: '0A0B12', dtcs: Object.assign({ A1B2D0: 0xA8, A1B2D1: 0x2E, A1B2D2: 0x68 }, five) }, { a: DSC, type: '0A0B29', dtcs: { A1B2C3: 0xA8, A1B2C4: 0x68 } }, { a: BAG, type: '0A0B01', dtcs: { A1B2C3: 0x2F } }]) });
            look(wl, 'lamp', L); wl.page.scrollBy(900); await wl.run(300); look(wl, 'lamp_end', L);
            await wl.tap('past', 300); look(wl, 'unchecked', L); await wl.tap('e:18:A1B2D1', 1500); look(wl, 'entry_passing', L); await wl.tap('back'); await wl.tap('e:41:A1B2C4', 1500); look(wl, 'entry_unchecked', L); await wl.tap('back'); await wl.tap('back');
            wl.page.scrollBy(-900); await wl.run(300); await wl.tap('e:18:A1B2C0', 300); look(wl, 'several', L); await wl.tap('back');
            await wl.tap('more'); await wl.tap('tech', 300); look(wl, 'workshop_lamp', L); await wl.tap('back'); await wl.tap('back');
            await wl.tap('clear', 12000); look(wl, 'confirm_live', L); await hold(wl, 2100, 60000); await wl.tap('tolist', 500); look(wl, 'erased', L);
            wl.car.speed = 50; await wl.run(1500); look(wl, 'erased_before', L);
            const wm = await opened({ lang, units: clean([{ a: DSC, type: '0A0B29', dtcs: { A1B2C3: 0xA8, A1B2C4: 0x68 } }]) }); look(wm, 'lamp_only', L);
            wm.car.speed = 50; await wm.run(1500); look(wm, 'lamp_before', L); await wm.tap('more'); await wm.tap('tech', 300); look(wm, 'workshop_before', L);
            const w4 = await opened({ lang });
            [DME, DSC, BDC, SEAT, HU].forEach((a) => { Object.assign(w4.car.units.get(a), { clearAll: 'silent', clear: 'silent' }); });
            await w4.tap('clear', 500); await hold(w4, 2100, 1500); await w4.tap('stop', 100); look(w4, 'stopping', L);
            await w4.run(60000); look(w4, 'result_stopped', L);
            await w4.tap('tolist'); await w4.tap('clear', 500);
            w4.car.onSend = (s) => { if (/ 14 /.test(s)) w4.car.units.forEach((u) => { u.read = 'silent'; }); };
            await hold(w4, 2100, 60000); look(w4, 'result_unchecked', L);
            await w4.tap('tolist');
            ok(w4.model.trouble === null || w4.model.shown, 'the list is still there');
            await w4.tap('read', 9000); look(w4, 'ignition_list', L);
            // after a clear: gone, back, still there, not known, and a new one: five cards side by side
            const wf = await opened({ lang });
            wf.car.units.get(DSC).back = { '480A12': 0x28, FFFF02: 0xAF }; wf.car.onSend = (s) => { if (/ 14 /.test(s)) wf.car.units.get(BDC).read = 'silent'; };
            await wf.tap('clear', 500); await hold(wf, 2100, 60000); look(wf, 'result_new', L);
            const o = wf.model.result.out;
            ok([o.gone, o.back, o.fresh || [], o.kept, o.unsure].every((l) => l.length), 'all five of them (' + lang + ')', o);
            wf.car.speed = 50; await wf.run(1500); look(wf, 'result_new_before', L); wf.car.speed = 0; await wf.run(1500);
            await wf.tap('tolist'); await wf.tap('more'); await wf.tap('history'); look(wf, 'history_new', L); await wf.tap('h:1'); look(wf, 'history_clear_new', L);
            const wk = await opened({ lang, units: units() }); await wk.closePage(); await wk.run(3600000); await wk.openPage(9000); await wk.run(3 * 60000); wk.car.refuse = 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED';
            await wk.tap('clear', 30000); look(wk, 'confirm_link', L);
            const w5 = await opened({ lang, path: 'soft' }); look(w5, 'list', { lang, path: 'soft' });
            const w6 = await opened({ lang, path: 'soft', units: [] }); look(w6, 'ignition', { lang, path: 'soft' });
            /* long names, many units, long texts */
            const F = require(path.join(APP, 'fault_table.js')), many = {};
            Object.keys(F.CODES).forEach((k) => { const p = k.split(':'), a = Number(p[0]); (many[a] = many[a] || { a, type: null, dtcs: {} }).dtcs[p[1]] = 0x2F; });
            Object.keys(F.UNITS).forEach((k) => { const a = Number(k); if (!many[a]) many[a] = { a, type: null, dtcs: { FFFFF1: 0x28 } }; });
            const w7 = await opened({ lang, units: Object.keys(many).map((k) => many[k]) });
            await w7.run(60000);
            for (let i = 0; i < 40 && (i === 0 || w7.page.scroll.main < w7.page.area.max); i++) { look(w7, 'everything_' + String(i).padStart(2, '0'), L); w7.page.scrollBy(400); await w7.run(300); }
            await w7.tap('more'); await w7.tap('tech', 300);
            for (let i = 0; i < 40 && (i === 0 || w7.page.scroll.tech < w7.page.area.max); i++) { look(w7, 'workshop_' + String(i).padStart(2, '0'), L); w7.page.scrollBy(440); await w7.run(300); }
            await w7.tap('back'); await w7.tap('back');
            for (const x of w7.model.shown.list) for (const codes of [false, true]) { w7.page.stack.push({ v: 'entry', a: x.a, code: x.code, codes }); w7.page.kick(); await w7.run(codes ? 300 : 1500); if (w7.page.cuts || w7.has(new RegExp(x.code)) !== codes) look(w7, 'entry_' + x.a + '_' + x.code, L); w7.page.stack.pop(); }
            w7.page.kick(); await w7.run(500);
            await w7.tap('clear', 60000); look(w7, 'confirm_everything', L);
            await hold(w7, 2100, 200000); look(w7, 'result_everything', L);
        }
    }
    const drawn = Array.from(seen);
    ok(drawn.length > 40, 'pages drawn', drawn.length);
    part('8. every page in both languages (' + drawn.length + ' of them)', b);

    /* ---------------- the package's own data ---------------- */
    b = mark();
    ok(SPEC.id === 'cat_faults' && SPEC.version === '0.2.2' && SPEC.loggingId === 'OACF' && !SPEC.autostart && !SPEC.internet, 'app.json: id, version, no autostart, no internet');
    part('9. app.json', b);

    /* ---------------- 10. not awake, not heard, standing still ---------------- */
    b = mark();
    const ASLEEP = (u) => (u.a === HU || u.a === BDC ? u : Object.assign(u, { read: 'silent' }));
    {
        /* first read ever with the ignition off: only what is always awake answers */
        const w = await opened({ units: units().map((u) => (u.a === HU ? { a: HU, dtcs: {} } : Object.assign(u, { read: 'silent' }))), state: 5 });
        ok(!w.has(NONE_NOW) && w.has(/^Проверено не всё$/) && w.has(/Подушки и ремни безопасности, Тормоза и стабилизация/) && w.has(/Проверка неполная: зажигание было выключено/) && w.has(/не помогло — три раза/), 'the ignition off, one unit answers with nothing: never "no faults", who was not heard, what to do', w.all());
        eq(JSON.parse(fs.readFileSync(path.join(w.shm, 'cat-faults', 'out.json'), 'utf8')).units, [[1, null, 'silent'], [18, null, 'silent'], [41, null, 'silent'], [48, null, 'silent'], [99, null, 'ok']], 'the server hears it too');
        await w.tap('more'); await w.tap('history');
        ok(w.has(/^Проверено не всё$/) && !w.has(NONE_NOW), 'and the history', w.all());
        const w2 = await opened({ units: clean(), state: 5 });
        ok(!w2.has(NONE_NOW) && w2.has(/^Сейчас неисправностей не видно$/), 'the ignition off and these four answered: still not "no faults"', w2.all());
        const w3 = await opened({ units: clean(), state: null });
        ok(!w3.has(NONE_NOW) && w3.has(/Машина не сказала, было ли включено зажигание/), 'the state unknown: the same, and why', w3.all());
        const wx = await start({ units: clean() });
        wx.car.onSend = () => { wx.car.onSend = null; wx.car.state = 5; };
        await wx.openPage(9000);
        ok(!wx.has(NONE_NOW) && wx.has(/^Сейчас неисправностей не видно$/), 'the ignition switched off while it was read: not "no faults"', wx.all());
        const w4 = await opened({ units: clean(), state: 10, rpm: 700 });
        ok(w4.has(/^Сейчас неисправностей нет$/), 'the engine running, standing: every unit is awake, so "no faults" is true', w4.all());
        const w5 = await start({ units: units().map((u) => (u.a === DME ? { a: DME, dtcs: {}, on(r, reply) { if (r[0] === 0x19) { reply([0x59, 0x02, 0xFF, 0x14, 0x01, 0x10]); return true; } return false; } } : { a: u.a, dtcs: {} })) });
        await w5.openPage(9000);
        ok(!w5.has(NONE_NOW) && w5.has(/Не ответил: Двигатель\. Есть ли там ошибки, неизвестно\./), 'an answer cut off in the middle of an entry: not read, never empty', w5.all());
    }
    {
        /* ... and then the clear: what nobody has read is not cleared by the way */
        const w = await opened({ units: units().map(ASLEEP), state: 5 });
        ok(w.has(/Зажигание было выключено/) && w.has(/Не ответили: /), 'a list read with the ignition off says so', w.all());
        await w.tap('clear', 500);
        ok(!w.target('hold') && w.has(/Включите зажигание, мотор не заводите/) && w.has(/три раза быстро/) && !w.has(/Список сохранён/), 'the question says how to switch it on', w.all());
        eq(w.model.history.items.map((i) => i.k), ['read'], 'and saves no list that no clear can go by');
        w.car.units.forEach((u) => { u.read = 'ok'; }); w.car.state = 7; await w.run(2500);
        ok(!w.target('hold') && w.target('again') && w.has(/Сначала проверьте заново/), 'the ignition on: a new read first, no red button', w.all());
        w.car.sent.length = 0;
        await w.tap('again', 9000);
        ok(!!w.target('hold') && w.has(/5 блоков, 6 записей/) && w.has(/Список сохранён/), 'then all of them are on the list', w.all());
        await hold(w, 2100, 60000);
        const before = w.model.history.items.find((i) => i.k === 'before');
        eq([before.s, before.l.length, writes(w.car.sent)[0]], [7, 6, CLEAR_ALL], 'and what is cleared was saved before');
    }
    {
        /* units that did not answer the read with the ignition on */
        const w = await start();
        w.car.units.get(DME).read = 'late'; w.car.units.get(DSC).read = 'silent';
        await w.openPage(9000);
        ok(w.has(/Не ответили: Тормоза и стабилизация, Двигатель\./), 'never heard before and late: named on the list', w.all());
        await w.tap('clear', 500);
        ok(w.has(/Не ответили: Тормоза и стабилизация, Двигатель\. У них тоже сотрётся, а список не сохранён\./) && w.target('hold'), 'the question says whose entries are not saved', w.all());
        await hold(w, 2100, 60000);
        ok(w.has(/^Стёрто и у тех, кто не отвечал: Двигатель, Тормоза и стабилизация$/), 'and the result, who was cleared all the same', w.all());
        await w.tap('tolist'); await w.tap('more'); await w.tap('history'); await w.tap('h:1');
        ok(w.has(/^Стёрто и у тех, кто не отвечал/), 'the history too', w.all());
    }
    {
        /* where those not read are said: in one line under the answer; for a workshop above a long list, or below it, and the controller comes to both */
        const w = await start();
        w.car.units.get(BAG).read = 'silent';
        await w.openPage(9000);
        const says = () => w.has(/^Не ответил: .*Есть ли там ошибки, неизвестно\.$/), top = async () => { await w.tap('back'); await w.tap('back'); }, tech = async () => { await w.tap('more'); await w.tap('tech', 300); };
        ok(says(), 'the airbags silent: under the answer', w.all());
        await tech();
        ok(says(), '... and above the workshop\'s list', w.all());
        await w.knobTo('e:109:802A1E'); await w.run(300);
        ok(!says(), 'scrolled down it is out of sight', w.all());
        await w.knobTo('e:18:140110'); await w.run(300);
        ok(says(), '... on the first entry in view again', w.all());
        await top(); await w.tap('read', 9000);
        ok(says(), '... and it is said of a new list', w.all());
        w.car.units.get(BAG).read = 'ok'; w.car.units.get(96).read = 'silent';
        await w.tap('read', 9000);
        ok(says(), 'the instruments silent: said too', w.all());
        await tech();
        ok(!says(), '... below the workshop\'s list', w.all());
        await w.knobTo('e:109:802A1E'); await w.run(300);
        ok(says(), '... in view on the last entry', w.all());
    }
    {
        /* the hold: the head unit stands still, an "up" is not told */
        const w = await opened();
        await w.tap('clear', 500);
        w.car.sent.length = 0;
        const t = w.target('hold'), x = t.x + 50, y = t.y + 40;
        await w.finger(1, x, y, 60); T.stall(2100); w.display._touch(3, x, y); await w.run(20000);
        eq(writes(w.car.sent), [], 'a tap of 0.06 s, then nothing is served for 2.1 s: nothing');
        await w.finger(1, x, y, 60); T.stall(2100); await w.run(40); w.display._touch(3, x, y); await w.run(20000);
        eq(writes(w.car.sent), [], 'the same with a frame before the "up": nothing');
        await w.finger(1, x, y, 60); await w.finger(1, 700, 200, 60); await w.finger(3, 700, 200, 20000);
        eq(writes(w.car.sent), [], 'down on it, and the next down somewhere else (the "up" was lost): nothing');
        await w.finger(1, x, y, 1500); await w.finger(1, x, y, 1500); await w.finger(3, x, y, 5000);
        eq(writes(w.car.sent), [], 'two downs on it, 1.5 s each: nothing');
        /* the "up" of a short tap is lost, and nothing more is told of a finger */
        await w.finger(1, x, y, 60); await w.run(3000);
        ok(w.has(/^Отпустите, и сотру$/), 'a tap whose "up" is lost fills the button', w.all());
        await w.run(20000);
        eq([writes(w.car.sent), w.has(/^Стереть: держите 2 секунды$/), w.page.beating], [[], true, false], '... and sends nothing: after 10 s it is empty again, and nothing goes on drawing');
        await w.finger(3, x, y, 3000);
        eq(writes(w.car.sent), [], '... also when the "up" comes after all');
        await w.finger(1, x, y, 60); await w.run(3000); await w.finger(1, x, y, 60); await w.finger(3, x, y, 3000);
        eq(writes(w.car.sent), [], 'a tap whose "up" is lost, and a second tap on the full button: nothing');
        await w.finger(1, x, y, 60); await w.run(3000); await w.finger(1, 700, 200, 60);
        ok(w.has(/^Стереть: держите 2 секунды$/), '... and a finger anywhere else empties it at once', w.all());
        await w.finger(3, 700, 200, 3000);
        /* something over the page for less than one step of the hold */
        await w.finger(1, x, y, 1500); await w.setFocus(false); await w.setFocus(true); await w.run(1500); await w.finger(3, x, y, 3000);
        eq(writes(w.car.sent), [], 'held 1.5 s, the focus gone and back at once, held 1.5 s more: nothing');
        await w.knobTo('hold');
        await w.press(600); await w.finger(1, 700, 200, 60); await w.finger(3, 700, 200, 600); await w.press(3000);
        eq(writes(w.car.sent), [], 'a press, a finger somewhere, a press: the second one is a first one again');
        await w.run(11000);
        await w.press(50); T.stall(2000); await w.press(20000);
        eq(writes(w.car.sent), [], 'a bounce of the controller behind a stall: nothing');
        await w.run(11000);
        await w.tap('keep', 500);
        await w.tap('clear', 9000);
        eq(w.display.focusKey === 'tgt:hold', false, 'asked again with the finger: the controller does not stand on the red button from the last time', w.display.focusKey);
        await w.press(500);
        ok(w.model.asked === null, 'a press then is "Do not erase"', w.all());
        eq(writes(w.car.sent), [], 'and nothing was sent');
    }
    {
        /* the car's service away and back; the car left with the page open */
        const { STATE } = require('./lib/fake_car'), w = await opened();
        await w.tap('clear', 500);
        w.car.sent.length = 0;
        w.car.service(STATE, false); await w.run(1500);
        w.car._copies = { VehicleCondition: 10, vehicleConditionNoCrc: 10 };
        w.car.service(STATE, true); await w.run(1500);
        ok(!w.target('hold') && w.has(/Включите зажигание: «Старт» без тормоза/), 'the state\'s service was away and has said nothing since: unknown, not the old "ignition on"', w.all());
        let asked = 0;
        w.car.watches.forEach((q) => { const g = q.sub.proxy.getValue; q.sub.proxy.getValue = (f) => { asked++; return g(f); }; });
        w.car.state = 3; w.car.power = 'SLEEPDELAY_MODE_USER_OFF'; await w.run(61000); asked = 0;
        await w.run(10 * 60000);
        eq([asked, w.car.sent], [0, []], 'locked and left with the page open: after a minute the car is asked nothing at all');
    }
    {
        /* a unit that does not leave its extended session; no word of the transport */
        const w = await opened();
        w.car.units.get(DME).leave = 'silent';
        await w.tap('e:18:140110', 2000); await w.tap('master', 200); await w.tap('clear', 500); await hold(w, 2100, 60000);
        ok(w.has(/^Мог остаться в сервисном режиме: Двигатель$/) && w.has(/Выключите и снова включите зажигание/), 'a unit that never confirmed 10 01: said, and what to do', w.all());
        const w2 = await opened();
        w2.car.units.forEach((u) => { u.on = (r) => { if (r[0] === 0x14) { u.dtcs = {}; return true; } return false; }; });
        w2.car.mute = (s) => / 14 /.test(s);
        await w2.tap('clear', 500); await hold(w2, 2100, 60000);
        ok(!w2.has(/не спрашивал/) && w2.has(/^Неизвестно$/) && w2.has(/не подтвердил, но записей больше нет/) && w2.has(/Не знаю, стёрлось ли/), 'the request may have gone out: never "not asked"', w2.all());
    }
    {
        /* back, but not there now; confirmed, but silent afterwards */
        const w = await opened();
        w.car.units.get(DSC).back = { '480A12': 0x28 }; w.car.units.get(DSC).dtcs = { '480A12': 0x28 };
        w.car.onSend = (s) => { if (/ 14 /.test(s)) w.car.units.get(BDC).read = 'silent'; };
        await w.tap('clear', 500); await hold(w, 2100, 60000);
        ok(w.has(/Записаны снова, но сейчас неисправности нет\./) && !w.has(/Неисправность есть сейчас/), 'written down again, but not there now: said so', w.all());
        ok(w.has(/^Неизвестно$/) && w.has(/подтвердил, но на проверку не ответил/), 'a unit that was silent afterwards has a group of its own', w.all());
        await w.tap('tolist'); await w.tap('more'); await w.tap('history');
        ok(w.has(/^стёрто 3 · вернулось 1 · осталось 1 · неизвестно 1$/), 'the history counts it apart', w.all());
        /* the power goes in the middle of a clear */
        const d = dirs(), w2 = await opened(d);
        w2.car.units.forEach((u) => { u.clearAll = 'silent'; });
        await w2.tap('clear', 500); await hold(w2, 2100, 9000);
        const text = fs.readFileSync(path.join(d.dir, 'faults.json'), 'utf8'), d2 = dirs();
        fs.writeFileSync(path.join(d2.dir, 'faults.json'), text);
        const w3 = await opened(Object.assign({ units: [] }, d2));
        await w3.tap('more'); await w3.tap('history');
        ok(w3.has(/^Стирание прервалось$/) && w3.has(/^Список перед стиранием$/), 'the power went in the middle of a clear: the history says so after the next start', w3.all());
        await w3.tap('h:0');
        ok(w3.has(/Что успело стереться, неизвестно/) && !w3.has(/^Стёрто$/), 'and claims nothing', w3.all());
        ok(w3.has(/^Блок мог остаться в сервисном режиме$/) && w3.has(/^Выключите и снова включите зажигание\.$/), 'and says what to do: nobody has told a unit to leave its other session', w3.all());
    }
    {
        /* a unit that this car had, quiet after a long pause: missing, not forgotten; and in the end it is */
        const d = dirs(), DAY = 86400000, EGS = 24, w = await opened(Object.assign({}, d, { units: clean([{ a: EGS, type: '0A0B18', dtcs: { 111111: 0x2F } }]) })), g = w.car.units.get(EGS);
        g.dtcs = {}; await w.tap('read', 9000);
        ok(w.has(/^Сейчас неисправностей нет$/), 'a car with nothing stored', w.all());
        g.dtcs = { 111111: 0x2F }; g.read = 'silent';
        const at = async (day) => { T.setWall(day * DAY); await w.tap('read', 9000); return w.has(/^Проверено не всё$/) && w.has(/Не ответил: Коробка передач/) && !w.has(NONE_NOW); };
        ok(await at(61) && await at(61), '61 days later the gearbox is silent: missing, at the first read and at the second', w.all());
        ok(await at(400) && await at(3000), 'and years later (or with a clock that has jumped)', w.all());
        const again = await world(Object.assign({ lang: 'ru', car: w.car }, d));
        await again.openPage(9000);
        ok(again.has(/Не ответил: Коробка передач/), 'also after a restart', again.all());
        g.read = 'refused'; await again.tap('read', 9000); g.read = 'silent';
        const day = async (n) => { T.setWall(n * DAY); await again.tap('read', 9000); return again.has(/Не ответил: Коробка передач/); };
        const seen = [];
        again.car.state = 5; for (const n of [3100, 3120, 3140, 3160, 3180, 3200]) seen.push(await day(n));
        again.car.state = 7; for (const n of [3201, 3202, 3203, 3204, 3205, 3206, 3215, 3216, 3225, 3235]) seen.push(await day(n));
        ok(seen.every(Boolean), 'any answer counts anew; with the ignition off, or on one day after another, it is not counted out', seen);
        await day(3245);
        const last = await world(Object.assign({ lang: 'ru', car: w.car }, d));
        await last.openPage(9000);
        ok(last.has(/^Сейчас неисправностей нет$/), 'five reads of a waking car, ten days and more apart, without a word of it: it is not of this car any more', last.all());
        T.setWall(0);
    }
    {
        /* what it means: airbags, brakes, steering that are there now; whose words a guess is */
        const M = require(path.join(APP, 'meaning.js')), { cleanText } = require(path.join(APP, 'handoff.js'));
        eq([[1, 0x2F], [41, 0xAF], [48, 0x2F], [41, 0x28], [64, 0x2F]].map((q) => M.meaning({ a: q[0], code: 'FFFFF1', st: q[1] }, 'ru', {}).care), ['soon', 'soon', 'soon', null, null], 'an active fault of the airbags, the brakes, the steering: to a workshop soon');
        const w = await opened();
        await w.tap('e:41:480A12', 2000);
        ok(w.has(/^Лучше скорее показать мастеру\.$/) && !w.has(/когда будете в сервисе/), 'and its page does not say that it can wait', w.all());
        await w.tap('back');
        const texts = w.model.handoff.texts(), t = (by) => cleanText({ ru: 'Обрыв провода', sure: 'likely', care: null, by });
        texts['99:E1A2B3'] = t('bmw'); await w.tap('past'); await w.run(300);
        ok(w.has(/^BMW о другом блоке: «Обрыв провода»$/), 'a guess is marked in the list', w.all());
        for (const q of [['bmw', /^Так BMW описывает этот код у другого блока/], ['claude', /^Нашёл Claude в интернете, может ошибаться/], ['table', /^Это догадка: источник только один/], ['hacker', /^Это догадка/]]) {
            texts['99:E1A2B3'] = t(q[0]);
            await w.tap('e:99:E1A2B3', 2000);
            ok(w.has(q[1]), 'and its page says why it is one: ' + q[0], w.all());
            await w.tap('back');
        }
        eq(errors(w), [], 'no errors in the log');
    }
    part('10. not awake, not heard, standing still', b);

    /* ---------------- 11. what comes or goes while the page is open ---------------- */
    b = mark();
    {
        const X = require(path.join(APP, 'text.js')), says = (w, name, ...a) => w.texts().join(' ').indexOf(X.L(name, ...a).split('{')[0]) >= 0;
        const reads = (w) => w.car.sent.filter((s) => /^DF 19/.test(s)).length;
        const off = () => clean().map((u) => Object.assign(u, { read: 'silent' })), on = (w) => { w.car.units.forEach((u) => { u.read = 'ok'; }); w.car.speed = 0; w.car.rpm = 0; w.car.state = 7; };
        /* the ignition: the page asks for it, and reads when it is on, but does not ask a sleeping car again and again */
        for (const [name, o, act] of [['nobody answered', {}, null], ['the button was pressed with no speed known', { speed: null, rpm: null }, 'read']]) {
            const w = await start(Object.assign({ units: off(), state: 5 }, o)); await w.openPage(9000); if (act) await w.tap(act, 9000);
            const n = reads(w); await w.run(20 * 60000);
            eq([reads(w) - n, says(w, 'ignition')], [0, true], name + ', the ignition stays off for 20 minutes: not one request more');
            w.car.state = 3; await w.run(60000); w.car.state = 5; await w.run(60000);
            eq(reads(w) - n, 0, '... nor when a door makes the car change its state');
            on(w); await w.run(15000);
            eq([reads(w) - n, says(w, 'ignition'), w.tick()], [1, false, true], '... it comes on: read by itself, once, and the answer is there');
            await w.run(4 * 60000); eq(reads(w) - n, 1, '... and that was all');
        }
        {
            const w = await start({ units: off(), state: 5 }); await w.openPage(9000); const n = reads(w);
            w.car.state = 7; await w.run(20 * 60000);
            eq([reads(w) - n, says(w, 'ignition')], [1, true], 'the ignition is on and still nobody answers: one more read, not a row of them');
            w.car.state = 10; await w.run(1500); w.car.speed = 40; await w.run(3000);
            ok(says(w, 'movingNote') && reads(w) - n <= 2, 'it drives off: says that it will check when the car stands', w.all());
            w.car.units.forEach((u) => { u.read = 'ok'; }); w.car.speed = 0; await w.run(9000);
            ok(w.tick() && !says(w, 'ignition'), '... and does', w.all());
            const w2 = await start({ units: off(), state: 5 }); await w2.openPage(9000); await w2.closePage(); w2.car.sent.length = 0; on(w2); await w2.run(20 * 60000);
            eq(w2.car.log.length && w2.car.sent.length, 0, 'the page closed meanwhile: nothing is sent');
        }
        /* the question that waits for the ignition goes on by itself, and with a list of its own */
        const old = async (o) => { const w = await opened(o); await w.closePage(); await w.run(3600000); return w; };
        {
            const w = await old(); w.car.state = 5; w.car.speed = null; w.car.rpm = null; await w.openPage(3000); await w.tap('clear', 5000);
            ok(says(w, 'no_speed') && !w.target('hold'), 'asked with the ignition off: it says to switch it on', w.all());
            w.car.sent.length = 0; await w.run(60000); eq(w.car.sent, [], 'nothing is asked while it is off');
            w.car.speed = 0; w.car.rpm = 0; w.car.state = 7; await w.run(12000);
            ok(!says(w, 'no_speed') && !!w.target('hold') && says(w, 'saved'), 'it is on: the question is asked anew, its list read and saved', w.all());
            eq([reads(w), writes(w.car.sent)], [1, []], '... with one read, and nothing that writes');
            await w.run(4 * 60000); ok(!w.target('hold') && !!w.target('again'), 'and it goes stale as any other', w.all());
            const m = await old(); await m.openPage(9000); m.car.speed = 5; m.car.sent.length = 0;
            m.model.shown = Object.assign({}, m.model.shown, { old: true }); m.page.ask('all'); await m.run(3000);
            ok(says(m, 'no_moving') && !m.target('hold') && !m.car.sent.length, 'asked while it rolls: stop first', m.all());
            m.car.speed = 0; await m.run(12000); ok(!!m.target('hold') && !writes(m.car.sent).length, 'it stands: the question is back, nothing written', m.all());
            const b2 = await old(); await b2.openPage(9000); await b2.run(3 * 60000); b2.car.refuse = 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED'; await b2.tap('clear', 30000);
            const s = b2.car.log.length; await b2.run(60000);
            ok(says(b2, 'no_link') && !!b2.target('again') && b2.car.log.length === s, 'the transport is busy: it says so, has the button to try again, and does not go on by itself', b2.all());
            b2.car.refuse = null; if (b2.target('again')) await b2.tap('again', 12000); ok(!!b2.target('hold'), '... which does', b2.all());
        }
        /* the unit's own word on an entry that is opened is what the page says, and what the question warns of */
        for (const [was, now] of [[0x28, 0x2F], [0x2F, 0x28]]) {
            const w = await opened({ units: clean().map((u) => (u.a === DSC ? { a: DSC, type: '0A0B29', dtcs: { FFFF01: was }, records: { FFFF01: { counters: [1, 7], record: [1, 2] } } } : u)) }), last = w.model.real.last();
            w.car.units.get(DSC).dtcs.FFFF01 = now; await w.run(20000);
            if (was === 0x28) await w.tap('past', 300);
            await w.tap('e:41:FFFF01', 3000);
            eq([says(w, 'whatNow'), says(w, 'whatWas')], [now === 0x2F, now === 0x28], 'an entry of 0x' + was.toString(16) + ' that its unit now gives as 0x' + now.toString(16) + ': the page says what the unit says');
            await w.tap('master', 300); await w.tap('clear', 1000);
            eq([!!w.target('hold'), says(w, 'danger', X.L('ofBrakes'))], [true, now === 0x2F], '... and the question warns of the brakes only when it is there');
            ok(w.model.real.last() === last && last.list[0].st === was, '... the read that a clear goes by is as it was read');
            await w.tap('back'); await w.tap('back'); if (w.target('back')) await w.tap('back');
            ok(w.has(now === 0x2F ? /^Есть 1 неисправность сейчас$/ : NONE_NOW) && w.tick() === (now === 0x28), '... and so does the first page', w.all());
            const o = await opened({ units: clean().map((u) => (u.a === DSC ? { a: DSC, type: '0A0B29', dtcs: { FFFF01: was }, records: { FFFF01: { counters: [1, 7], record: [1, 2] } } } : u)) });
            o.car.speed = 20; await o.run(1500); o.car.speed = 0; await o.run(1500); o.car.units.get(DSC).dtcs.FFFF01 = now;
            if (was === 0x28) await o.tap('past', 300);
            await o.tap('e:41:FFFF01', 3000);
            ok(!says(o, 'whatNow') && !says(o, 'whatWas') && o.model.shown.list[0].st === was, 'in a list of before it stays what it was at that check', o.all());
        }
        /* a new defect after a clear is not «done» */
        for (const [a, where] of [[DSC, 'the same unit'], [EPS, 'another unit']]) {
            const w = await opened({ units: clean().map((u) => (u.a === DSC ? { a: DSC, dtcs: { FFFF01: 0x28 }, back: a === DSC ? { FFFF02: 0xAF } : {} } : u)) });
            if (a !== DSC) w.car.onSend = (s) => { if (/ 14 /.test(s)) w.car.units.get(a).dtcs = { FFFF02: 0x2F }; };
            await w.tap('clear', 500); await hold(w, 2100, a === DSC ? 60000 : 100); if (a !== DSC) { w.car.units.get(a).back = { FFFF02: 0x2F }; w.car.units.get(a).dtcs = { FFFF02: 0x2F }; await w.run(60000); }
            ok(w.model.result && w.model.result.out.back.length === 0 && says(w, 'backNote') && w.texts().indexOf(X.L('done')) < 0, 'another code is there right after the clear, in ' + where + ': said, and not «Готово»', w.all());
            await w.tap('tolist'); await w.tap('more'); await w.tap('history'); await w.tap('h:1');
            ok(says(w, 'backNoteThen'), '... the history says it too', w.all());
        }
        {
            const w = await opened({ units: clean().map((u) => (u.a === DSC ? { a: DSC, dtcs: { FFFF01: 0x28 }, back: { FFFF02: 0x28 } } : u)) });
            await w.tap('clear', 500); await hold(w, 2100, 60000);
            ok(w.texts().indexOf(X.L('done')) >= 0 && !says(w, 'backNote'), 'another code that is not there now: no alarm', w.all());
        }
        /* «erased a short time ago»: not after a refusal, and whatever the clock does */
        {
            const w = await opened({ units: clean().map((u) => (u.a === DME ? { a: DME, dtcs: { A1B2C3: 0x28 }, clear: 0x22, session: 0x12 } : u)) });
            await w.tap('past', 300); await w.tap('e:18:A1B2C3', 2000); await w.tap('master', 200); await w.tap('clear', 500); await hold(w, 2100, 60000);
            ok(w.model.result.run.sent > 0 && !w.model.result.run.done.length, 'the engine refuses the clear sent to it alone'); await w.tap('tolist', 500);
            ok(!says(w, 'erasedLine') && w.has(NONE_NOW) && w.tick(), '... then nothing was erased, and the first page does not say so', w.all());
        }
        for (const [ms, name] of [[0, 'the clock stands right'], [3 * 3600000, 'the clock is set 3 h ahead'], [3 * 365 * 86400000, 'the clock is set 3 years ahead'], [-3600000, 'the clock is set an hour back']]) {
            const w = await opened({ units: clean().map((u) => (u.a === DME ? { a: DME, dtcs: { A1B2C3: 0x28 } } : u)) });
            await w.tap('clear', 500); await hold(w, 2100, 60000); await w.tap('tolist', 500);
            T.setWall(ms); await w.run(1000); await w.tap('read', 9000);
            ok(w.has(new RegExp('^' + X.L('erased') + '$')) && !w.has(NONE_NOW), name + ' after a clear: a minute later it is still «erased», not «no defects»', w.all());
            await w.tap('more'); await w.tap('history'); ok(!w.has(/^Неисправностей не было$/), '... in the history too', w.all()); await w.tap('back'); await w.tap('back');
            await w.run(31 * 60000); await w.tap('read', 9000);
            ok(w.has(NONE_NOW) && w.tick(), '... and half an hour later it is «no defects»', w.all());
            T.setWall(0);
        }
        { // the app starts again in between: its steady clock knows nothing of that clear any more
            const d = dirs(); T.setWall(3 * 365 * 86400000);
            const w = await opened(Object.assign({}, d, { units: clean().map((u) => (u.a === DME ? { a: DME, dtcs: { A1B2C3: 0x28 } } : u)) }));
            await w.tap('clear', 500); await hold(w, 2100, 60000); await w.tap('tolist', 500); ok(w.has(new RegExp('^' + X.L('erased') + '$')) && !w.has(NONE_NOW) && !w.tick(), 'a clear just now, seen on the first page at once: «erased», without a second read', w.all());
            await w.closePage(); T.setWall(2 * 3600000);
            const v = await world(Object.assign({ lang: 'ru', car: w.car }, d)); await v.openPage(9000);
            ok(v.has(NONE_NOW) && v.tick() && !v.has(new RegExp('^' + X.L('erased') + '$')), '... made with the clock three years ahead, the clock put right and the app started again: not «erased a short time ago» for three years', v.all());
            T.setWall(0);
        }
        /* an entry whose question the transport turned away */
        {
            const w = await opened({ units: clean().map((u) => (u.a === DME ? { a: DME, type: '0A0B12', dtcs: { FFFF01: 0x2F }, records: { FFFF01: { counters: [1, 7], record: [1, 2, 3] } } } : u)) });
            w.car.refuse = 'APP_REQUEST_REJECTED'; await w.tap('e:18:FFFF01', 500); await w.tap('master', 500);
            const n = w.car.log.length; await w.run(60000);
            ok(w.car.log.length - n >= 3 && w.car.log.length - n <= 5, 'the transport turns an entry\'s question away for a minute: asked again every 15 s, no faster', w.car.log.length - n);
            w.car.refuse = null; await w.run(16000);
            ok(w.has(/^01 07$/) && w.has(/^01 02 03$/), '... and it is answered when the transport is free', w.all());
        }
        /* the example, closed while it loads */
        {
            const w = await start({ units: clean(), speed: null }); await w.openPage(3000); await w.tap('example', 300); await w.closePage(); await w.run(20000); w.car.speed = 0; await w.run(3600000);
            w.car.sent.length = 0; await w.openPage(9000);
            ok(w.model.demo === null && reads(w) === 1 && w.tick(), 'the page closed while the example loads: the next time it is the car', w.all());
            const k = await start({ units: clean(), speed: null }); await k.openPage(3000); await k.tap('example', 300); await k.closePage(); await k.openPage(9000);
            ok(k.model.demo !== null && !k.car.sent.length, 'closed and opened at once: the example goes on', k.all());
        }
        /* a unit was replaced */
        {
            const d = dirs(), w = await opened(Object.assign({ units: clean([{ a: BDC, type: '0A0B40', dtcs: { FFFFF1: 0x2F } }]) }, d)), type = (v) => v.model.shown.units.find((u) => u.a === BDC).type;
            w.car.units.get(BDC).type = '0A0B41'; await w.tap('read', 9000); eq(type(w), '0A0B41', '«Check again»: the type of the unit that is there now');
            w.car.units.get(BDC).ident = 'silent'; await w.tap('read', 9000); eq(type(w), '0A0B41', '... one that does not say it: the kept one stays');
            w.car.units.get(BDC).ident = 'ok'; w.car.units.get(BDC).type = '0A0B42'; w.car.sent.length = 0;
            const v = await world(Object.assign({ lang: 'ru', car: w.car }, d)); await v.openPage(9000);
            eq([type(v), w.car.sent], ['0A0B42', READ.concat('40 22 F1 50')], 'a new run of the app asks once by itself');
            await v.closePage(); w.car.sent.length = 0; await v.openPage(9000); eq(w.car.sent, READ, '... once');
            eq([w, v].map((q) => errors(q).length), [0, 0], 'no errors in the log');
        }
    }
    part('11. what comes or goes while the page is open', b);
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });
