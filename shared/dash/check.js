'use strict';
/**
 * Is a document a dashboard the car may show (docs/DASH_FORMAT.md, "What is refused")? The same file answers in the editor while one
 * draws, on the server at «Отправить» and in the car before the first draw:
 *
 *   check(doc)   -> { ok, errors: [{ code, element, path, text }], warnings: [the same], cost }
 *   parse(text)  -> { doc, bad }     JSON text to a document that may be walked; bad: null or the one error
 *
 * text says in Russian what to do; element is the element's id (null: the document itself), path where in the file. A document is a stranger's
 * input: whatever it is (30,000 lists in one another, 1e999, "__proto__", 10 MB, no object at all) the answer is a refusal with a
 * code, never a throw and never a long wait. walk() bounds its size and shape with a loop before anything reads it.
 *
 * What no document may do (the rules a file cannot turn off): be without an always shown, large, legible, uncovered speed; reach the
 * warning's plate but to place it; draw on the seat-belt lamp or on BMW's gear window; cost more than what drives today. And no
 * document may cost the checker itself more than a moment: it runs in the car before a file is stored, so one that took all the memory
 * would take the app with it at every start (behind(), BEHIND).
 *
 * Pure. Plain ES2017 (the car's Node 8).
 */
const S = require('./sources');
const F = require('./faces');
const E = require('./elements');
const P = require('./place');
const R = require('./rim');
const C = require('./cost');
const K = require('./compile');

const L = E.LIMITS;
const FORMAT = 'catdash', V = 1;
const DEPTH = 12, VALUES = 8192, MANY = 60;     // a real document is 5 deep and has about 1,500 values; at most MANY errors are told
// the contrast of the speed by day; in the night's colours; and gone red at the shift point (large letters, without the sun or not for long)
const SPEED_PX = 80, CONTRAST = 4.5, NIGHT_CONTRAST = 3, RED_CONTRAST = 3;
const LOST = 2;                                 // under this contrast another text is told to be lost on its plate
const BEHIND = 64;                              // colours that can stand behind one text, told apart; more: refused
// of no use when a part of it is hidden; a bar, shift lights or a plate may run on behind the driver camera
const WHOLE = { text: true, icon: true, gball: true, turn: true };
// what an element draws besides the colours its settings name (hud.js, hud_themes.js LIGHTS, the G-meter's own amber)
const ALSO = { lights: ['#2FD27A', '#FFC21A', '#FF2A2A'], gball: ['#FFB028', '@hot', '@fg'], arc: ['@track'] };
const BAD_KEYS = { ['__proto__']: true, constructor: true, prototype: true };
const TOP = ['format', 'v', 'need', 'id', 'rev', 'name', 'for', 'size', 'strip', 'palette', 'alert', 'groups', 'elements', 'from', 'edit', 'thumb'];
// letters, digits and plain marks: what the car's Russian sheet can write
const NAME = /^[0-9A-Za-z\u00c0-\u017e\u0410-\u044f\u0401\u0451 .,:;!?'"\u00ab\u00bb()+&#%/_\u2013\u2014-]+$/;
const HEX = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
// a PNG of 280 x 105 px and no other: the first 24 bytes of one (its signature, width and height) are these 32 characters, so the
// car never unpacks a picture larger than the place it has for it
const THUMB_SIZE = [280, 105], THUMB = /^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUgAAARgAAABp[A-Za-z0-9+/]+={0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]/;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isWord = (v, re) => typeof v === 'string' && re.test(v);
const num = (v) => String(v).replace('.', ',');
const NO_COST = () => ({ layers: 0, conns: [0], area: 0, shader: 0, moving: 0, pixels: 0, fonts: 0, flow: 0, big: 0, share: 0, tight: 'layers', blame: null });
const quote = (v) => { const t = typeof v === 'string' ? v : ''; return '«' + t.replace(/[^0-9A-Za-z\u0410-\u044f\u0401\u0451_. -]/g, '?').slice(0, 24) + '»'; };

/** The UTF-8 length of a string of at most `max` bytes; more: max + 1. */
function utf8(s, max) {
    let n = 0;
    for (let i = 0; i < s.length && n <= max; i++) { const c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : c >= 0xd800 && c < 0xdc00 ? (i++, 4) : 3; }
    return Math.min(n, max + 1);
}

/** Null, or the error that keeps the value from being read at all: too deep, too much of it, no JSON value, a key that is a trap. */
function walk(doc) {
    const no = (code, text, path) => ({ code, element: null, path: path || '', text });
    if (!isObj(doc)) return no('type', 'Это не файл приборов.');
    const todo = [[doc, 1, '']];
    let n = 0, chars = 0;
    while (todo.length) {
        const [v, depth, at] = todo.pop();
        if (depth > DEPTH) return no('depth', 'Это не файл приборов: слишком много вложений.', at.slice(0, 80));
        const keys = Object.keys(v);
        if (n + keys.length > VALUES) return no('values', 'Файл слишком большой.', at.slice(0, 80));
        for (const k of keys) {
            n++;
            const here = Array.isArray(v) ? at + '[' + k + ']' : at + (at ? '.' : '') + k.slice(0, 32);
            if (BAD_KEYS[k] === true || k.length > 32) return no('key', 'В файле лишнее: ' + quote(k) + '.', here.slice(0, 80));
            const x = v[k], t = typeof x;
            chars += k.length + 4;
            if (t === 'string') chars += x.length;
            else if (t === 'number' ? !isFinite(x) : t !== 'boolean' && t !== 'object' && x !== null) return no('type', 'В файле негодное число или значение.', here.slice(0, 80));
            if (chars > L.bytes) return no('bytes', 'Файл больше 64 КБ: уберите лишнее или упростите картинку.');
            if (x && t === 'object') todo.push([x, depth + 1, here]);
        }
    }
    return null;
}

function parse(text) {
    const bad = (code, t) => ({ doc: null, bad: { code, element: null, path: '', text: t } });
    if (typeof text !== 'string') return bad('type', 'Это не файл приборов.');
    if (utf8(text, L.bytes) > L.bytes) return bad('bytes', 'Файл больше 64 КБ: уберите лишнее или упростите картинку.');
    let doc = null;
    try { doc = JSON.parse(text); } catch (e) { return bad('json', 'Файл не читается: он повреждён или обрезан.'); }
    const b = walk(doc);
    return b ? { doc: null, bad: b } : { doc, bad: null };
}

/* ---------------- one value of an element ---------------- */

/** Null, or [code, what to do] of a colour. */
function colorBad(v) {
    if (isWord(v, HEX)) return null;
    if (typeof v === 'string' && v.charAt(0) === '@' && E.ROLES.some((r) => r.id === v.slice(1))) return null;
    return ['color', 'цвет не понят: возьмите его из палитры или задайте как #RRGGBB'];
}

/** Null, or [code, what to do, sub path] of a setting's value by its line in ELEMENTS. */
function valueBad(k, v) {
    const range = 'от ' + num(k.min) + ' до ' + num(k.max);
    if (k.kind === 'int' || k.kind === 'pos') return isInt(v, k.min, k.max) ? null : ['range', 'нужно целое число ' + range];
    if (k.kind === 'number') return isNum(v) && v >= k.min && v <= k.max ? null : ['range', 'нужно число ' + range];
    if (k.kind === 'bool') return typeof v === 'boolean' ? null : ['type', 'может быть только «да» или «нет»'];
    if (k.kind === 'color') return colorBad(v);
    if (k.kind === 'enum' || k.kind === 'source') return k.options.some((o) => o.id === v) ? null : ['choice', 'такого варианта нет'];
    if (k.kind === 'text') {
        if (typeof v !== 'string') return ['type', 'нужен текст'];
        if (!v.length || v.length > k.max) return ['range', 'нужно от 1 до ' + k.max + ' знаков'];
        return CONTROL.test(v) ? ['letters', 'уберите переносы строк и невидимые знаки'] : null;
    }
    if (k.kind === 'font') {
        if (!isObj(v)) return ['type', 'выберите шрифт и размер'];
        const x = Object.keys(v).find((q) => q !== 'face' && q !== 'px');
        if (x !== undefined) return ['key', 'лишнее: ' + quote(x), '.' + x];
        if (typeof v.face !== 'string' || !F.BY_ID[v.face]) return ['choice', 'такого шрифта нет: выберите из списка', '.face'];
        return isInt(v.px, k.min, k.max) ? null : ['range', 'размер шрифта: целое число ' + range, '.px'];
    }
    if (k.kind === 'zones') {
        if (!Array.isArray(v)) return ['type', 'нужен список'];
        if (v.length > k.max) return ['range', 'других цветов не больше ' + k.max];
        for (let i = 0; i < v.length; i++) {
            const z = v[i], at = '[' + i + ']';
            if (!isObj(z)) return ['type', 'нужны «с какого числа» и цвет', at];
            const x = Object.keys(z).find((q) => q !== 'from' && q !== 'color');
            if (x !== undefined) return ['key', 'лишнее: ' + quote(x), at + '.' + x];
            if (!isNum(z.from)) return ['type', 'нужно число, с которого меняется цвет', at + '.from'];
            if (i && !(z.from > v[i - 1].from)) return ['order', 'числа цветов должны расти', at + '.from'];
            const c = colorBad(z.color);
            if (c) return [c[0], c[1], at + '.color'];
        }
        return null;
    }
    return ['type', 'не понято'];
}

/** The errors of a "when": [[code, text, path]]. */
function whenBad(v, at) {
    if (!Array.isArray(v) || v.length > 8) return [['type', 'условий может быть не больше 8', at]];
    const out = [];
    v.forEach((c, i) => {
        const p = at + '[' + i + ']';
        if (!isObj(c)) { out.push(['type', 'условие не понято', p]); return; }
        const extra = Object.keys(c).find((k) => k !== 'mode' && k !== 'is' && k !== 'not');
        if (extra !== undefined) out.push(['key', 'лишнее в условии: ' + quote(extra), p + '.' + extra]);
        else if (own(c, 'mode') === own(c, 'is')) out.push(['choice', 'в условии нужно одно: режим езды или событие', p]);
        else if (own(c, 'not') && typeof c.not !== 'boolean') out.push(['type', '«не» может быть только «да» или «нет»', p + '.not']);
        else if (own(c, 'is') && !(typeof c.is === 'string' && S.IS_BY_ID[c.is])) out.push(['choice', 'такого события нет', p + '.is']);
        else if (own(c, 'mode') && !(Array.isArray(c.mode) && c.mode.length && c.mode.length <= S.MODES.length
            && c.mode.every((m, j) => typeof m === 'string' && S.MODE_BY_ID[m] && c.mode.indexOf(m) === j))) out.push(['choice', 'выберите режимы езды из списка, каждый один раз', p + '.mode']);
    });
    return out;
}

/* ---------------- colours ---------------- */

const lum = (c) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const over = (top, base) => { const a = top[3] / 255; return [0, 1, 2].map((i) => top[i] * a + base[i] * (1 - a)); };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Whether a rectangle meets an arc's ring (the speed usually stands in the middle of one). */
function onRing(e, r) {
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2, out = Math.min(e.w, e.h) / 2, inn = Math.max(0, out - e.band);
    const nx = Math.max(r.x, Math.min(cx, r.x + r.w)), ny = Math.max(r.y, Math.min(cy, r.y + r.h));
    const fx = Math.max(Math.abs(r.x - cx), Math.abs(r.x + r.w - cx)), fy = Math.max(Math.abs(r.y - cy), Math.abs(r.y + r.h - cy));
    return Math.hypot(nx - cx, ny - cy) < out && Math.hypot(fx, fy) > inn;
}
const touches = (e, r) => P.hit(e, r) && (e.type !== 'arc' || onRing(e, r));

/** The map's window of a document (its own or the rim's), or null. */
function windowOf(els) {
    const rim = els.find((e) => e.type === 'rim'), map = els.find((e) => e.type === 'map');
    if (rim) { const h = R.FRAME.hole; return rim.map === false ? null : { x: h[0], y: h[1], w: h[2], h: h[3], rim: true }; }
    if (!map) return null;
    const s = E.SHAPE_BY_ID[map.shape];
    return { x: map.x, y: map.y, w: s.w, h: s.h, rim: false };
}

/* ---------------- the check ---------------- */

function check(doc) {
    const errors = [], warnings = [];
    let cost = NO_COST();
    const done = () => ({ ok: !errors.length, errors, warnings, cost });
    const add = (list) => (code, element, path, text) => { if (list.length < MANY) list.push({ code, element, path, text }); };
    const err = add(errors), warn = add(warnings);
    try {
        const bad = walk(doc);
        if (bad) { errors.push(bad); return done(); }
        run(doc, err, warn, (c) => { cost = c; });
    } catch (e) {
        // our own fault, not the file's: still an answer, never a throw into the car
        errors.push({ code: 'checker', element: null, path: '', text: 'Эти приборы не удалось проверить.' });
    }
    return done();
}

function run(doc, err, warn, setCost) {
    /* what it is, and whether this app can read it at all */
    if (doc.format !== FORMAT) { err('format', null, 'format', 'Это не файл приборов.'); return; }
    if (doc.v !== V) { err(isInt(doc.v, 2, 1e6) ? 'v' : 'format', null, 'v', isInt(doc.v, 2, 1e6) ? 'Нужна новая версия Cat Clusters.' : 'Это не файл приборов.'); return; }
    if (!Array.isArray(doc.need) || doc.need.length > 16 || !doc.need.every((x) => isWord(x, /^[A-Za-z0-9_]{1,24}$/))) { err('type', null, 'need', 'Файл повреждён: список возможностей не читается.'); return; }
    if (doc.need.some((x) => E.NEEDS.indexOf(x) < 0)) { err('need', null, 'need', 'Нужна новая версия Cat Clusters.'); return; }

    Object.keys(doc).forEach((k) => { if (TOP.indexOf(k) < 0) err('key', null, k, 'В файле лишнее: ' + quote(k) + '.'); });
    if (!isWord(doc.id, E.DASH_ID)) err('id', null, 'id', 'У приборов негодный номер: сохраните их заново.');
    if (!isInt(doc.rev, 1, 999)) err('range', null, 'rev', 'Номер версии: от 1 до 999.');
    if (typeof doc.name !== 'string' || !doc.name.trim() || doc.name.length > L.name || !NAME.test(doc.name)) err('name', null, 'name', 'Название: от 1 до 24 букв и цифр.');
    if (doc.for !== 'panel') err('choice', null, 'for', 'Эти приборы не для этого экрана.');
    if (!(Array.isArray(doc.size) && doc.size.length === 2 && doc.size[0] === P.SIZE[0] && doc.size[1] === P.SIZE[1])) err('choice', null, 'size', 'Размер экрана: 1920 на 720.');
    if (doc.strip !== 'own' && doc.strip !== 'none') err('choice', null, 'strip', 'Нижняя полоса: «наша» или «пустая».');
    if (own(doc, 'from') && !isWord(doc.from, /^[a-z0-9_]{1,32}$/)) err('type', null, 'from', 'Шаблон не понят.');
    if (own(doc, 'edit') && utf8(JSON.stringify(doc.edit), L.edit) > L.edit) err('bytes', null, 'edit', 'Служебная часть файла слишком большая.');
    if (own(doc, 'thumb') && !(isWord(doc.thumb, THUMB) && doc.thumb.length <= L.thumb)) err('thumb', null, 'thumb', 'Картинка для списка негодная: сохраните приборы заново.');
    if (utf8(JSON.stringify(doc), L.bytes) > L.bytes) err('bytes', null, '', 'Файл больше 64 КБ: уберите лишнее или упростите картинку.');

    /* the palette */
    let palette = isObj(doc.palette);
    if (!palette) err('type', null, 'palette', 'Нет палитры.');
    else {
        Object.keys(doc.palette).forEach((k) => {
            if (!own(E.PALETTE, k)) err('key', null, 'palette.' + k, 'Лишний цвет в палитре: ' + quote(k) + '.');
            else if (!isWord(doc.palette[k], HEX)) { palette = false; err('color', null, 'palette.' + k, 'Цвет «' + E.PALETTE[k].name + '»: задайте как #RRGGBB.'); }
        });
        Object.keys(E.PALETTE).forEach((k) => { if (E.PALETTE[k].required && !own(doc.palette, k)) { palette = false; err('missing', null, 'palette.' + k, 'В палитре нет цвета «' + E.PALETTE[k].name + '».'); } });
    }

    /* the warning's place */
    const alert = alertOf(doc, err);

    /* groups */
    const groups = [], groupIds = Object.create(null);
    if (own(doc, 'groups')) {
        if (!Array.isArray(doc.groups) || doc.groups.length > L.groups) err('range', null, 'groups', 'Групп не больше ' + L.groups + '.');
        else doc.groups.forEach((g, i) => {
            const at = 'groups[' + i + ']';
            if (!isObj(g)) { err('type', null, at, 'Группа не понята.'); return; }
            if (!isWord(g.id, E.ID) || groupIds[g.id]) { err('id', null, at + '.id', 'Группы нужно назвать по-разному.'); return; }
            groupIds[g.id] = true;
            const extra = Object.keys(g).find((k) => k !== 'id' && k !== 'name' && k !== 'when');
            if (extra !== undefined) { err('key', null, at + '.' + extra, 'В группе лишнее: ' + quote(extra) + '.'); return; }
            if (typeof g.name !== 'string' || !g.name.trim() || g.name.length > 40 || !NAME.test(g.name)) err('name', null, at + '.name', 'Название группы: от 1 до 40 букв и цифр.');
            const w = own(g, 'when') ? whenBad(g.when, at + '.when') : [];
            w.forEach((b) => err(b[0], null, b[2], 'Группа: ' + b[1] + '.'));
            if (!w.length) groups.push(g);
        });
    }

    /* the elements one by one */
    const list = Array.isArray(doc.elements) ? doc.elements : [];
    if (!Array.isArray(doc.elements)) err('type', null, 'elements', 'В файле нет списка элементов.');
    if (list.length > L.elements) { err('elements', null, 'elements', 'Элементов ' + list.length + ', а можно ' + L.elements + ': удалите лишние.'); return; }
    const ids = Object.create(null), good = [];
    list.forEach((e, i) => { if (elementOk(e, i, ids, groupIds, doc.need, err)) good.push(e); });
    const texts = good.filter((e) => e.type === 'text');
    if (texts.length > L.texts) err('texts', null, 'elements', 'Надписей ' + texts.length + ', а можно ' + L.texts + ': объедините соседние.');
    ['map', 'rim'].forEach((t) => {
        const more = good.filter((e) => e.type === t);
        if (more.length > 1) err('second', more[1].id, 'elements[' + list.indexOf(more[1]) + ']', (t === 'map' ? 'Карта' : 'Рамка') + ' может быть только одна: удалите вторую.');
    });
    const map = good.find((e) => e.type === 'map');
    if (map && good.some((e) => e.type === 'rim')) err('second', map.id, 'elements[' + list.indexOf(map) + ']', 'В рамке уже есть своя карта: удалите эту.');
    if (!palette) return;

    /* what only the whole shows. The good elements are judged also while others are broken: one is in the middle of drawing */
    const part = Object.assign({}, doc, { groups, alert, elements: good });
    const at = (e) => 'elements[' + list.indexOf(e) + ']';
    const made = good.filter((e) => e.type === 'rim').length > 1 || good.filter((e) => e.type === 'map').length > 1 ? null : K.compile(part, {});
    speed(part, at, err, Array.isArray(doc.elements) && list.length === good.length, made ? made.grounds : []);
    good.forEach((e) => look(part, e, at(e), warn));
    const dark = contrast(K.colours(part).rgba('@fg'), [0, 0, 0]);
    if (dark < 3) warn('dark', null, 'palette.fg', 'Основной цвет почти не виден на чёрном: возьмите светлее.');

    /* what it costs */
    if (!made) return;
    const fonts = Object.create(null);
    made.notes.forEach((n) => warn(n.code, n.element, at(good.find((e) => e.id === n.element)), n.text));
    texts.forEach((e) => { fonts[e.font.face + ' ' + e.font.px] = true; });
    const flow = texts.map((e) => { const k = K.inkOf(e); return { id: 'e_' + e.id, kb: C.flowOf(k.t.sources, F.measure(k.f, k.t.moves, K.val(e, 'spacing')), k.box.h, K.val(e, 'shift') === 'red') }; });
    const cost = C.count(made.layout.widgets, Object.keys(fonts).length, made.layout.packWaste, flow), blame = isWord(cost.blame, /^e_/) ? cost.blame.slice(2) : null;
    cost.blame = blame;
    setCost(cost);
    const heavy = { fonts: 'Разных шрифтов и размеров ' + cost.fonts + ', а можно ' + L.fonts + ': сделайте размеры одинаковыми.',
        pixels: 'Надписи занимают слишком много места в памяти приборов: уменьшите их поля.',
        area: 'Слишком много закрашено: уменьшите или удалите плашки и шкалы.',
        shader: 'Слишком тяжело для приборов: уменьшите или удалите самый большой прибор.',
        moving: 'Подвижных шкал ' + cost.moving + ', а можно ' + L.moving + ': удалите лишние.',
        flow: 'Крупные числа меняются слишком часто, и скорость на экране будет отставать: уберите или уменьшите лишнее крупное число.',
        layers: 'Слишком много слоёв: уберите лишнее или разнесите то, что лежит друг на друге.' };
    ['fonts', 'pixels', 'area', 'shader', 'moving', 'flow', 'layers'].forEach((k) => {
        if (cost[k] > L[k] || (k === 'layers' && cost.conns.some((n) => n > L.connLayers))) err(k, cost.tight === k ? blame : null, 'elements', heavy[k]);
    });
    if (cost.big > 1) {
        const e = good.find((x) => x.type !== 'map' && x.type !== 'rim' && x.type !== 'text' && x.w * x.h * 2 >= P.SIZE[0] * P.SIZE[1]);
        err('big', e ? e.id : null, e ? at(e) : 'elements', 'Больше половины экрана может занимать только фон: уменьшите этот элемент.');
    }
}

/** The warning's plate: its place, or the default one where the document's is no good (then it is an error besides). */
function alertOf(doc, err) {
    if (!own(doc, 'alert')) return K.ALERT;
    const a = doc.alert, bad = (path, text) => { err('alert', null, 'alert' + path, text); return K.ALERT; };
    if (!isObj(a)) return bad('', 'Место предупреждения не понято.');
    const extra = Object.keys(a).find((k) => !own(K.ALERT, k));
    if (extra !== undefined) return bad('.' + extra, 'У предупреждения лишнее: ' + quote(extra) + '.');
    const r = Object.assign({}, K.ALERT, a);
    if (!isInt(r.w, 500, 900)) return bad('.w', 'Ширина предупреждения: от 500 до 900.');
    if (r.h !== K.ALERT.h) return bad('.h', 'Высота предупреждения: ' + K.ALERT.h + '.');
    if (!isInt(r.x, 0, P.SIZE[0] - r.w)) return bad('.x', 'Предупреждение выходит за экран: сдвиньте его.');
    if (!isInt(r.y, 0, P.SIZE[1] - r.h)) return bad('.y', 'Предупреждение выходит за экран: сдвиньте его.');
    if (P.underHood(r)) return bad('.y', 'Козырёк закроет предупреждение: опустите его.');
    if (P.hit(r, P.BELT)) return bad('.y', 'Предупреждение закроет лампу ремня: сдвиньте его.');
    if (P.hit(r, P.GEAR)) return bad('.y', 'Предупреждение закроет передачу BMW: сдвиньте его.');
    if (P.hit(r, P.CAMERA)) return bad('.y', 'На части машин здесь камера водителя, она закроет предупреждение: опустите его ниже ' + P.CAMERA.h + '.');
    return r;
}

/** One element against its table: true when the rest of the check may read it. */
function elementOk(e, i, ids, groupIds, need, err) {
    const at = 'elements[' + i + ']';
    if (!isObj(e)) { err('type', null, at, 'Элемент не понят.'); return false; }
    const id = isWord(e.id, E.ID) ? e.id : null;
    let ok = true;
    const no = (code, path, text) => { ok = false; err(code, id, at + path, text); };
    if (!id) no('id', '.id', 'Имя элемента: латинские буквы, цифры и _, до 24 знаков, первая буква.');
    else if (ids[id]) no('id', '.id', 'Два элемента с одним именем: переименуйте один.');
    else ids[id] = true;
    if (typeof e.type !== 'string' || !own(E.ELEMENTS, e.type)) { no('choice', '.type', 'Такого элемента нет.'); return false; }
    const T = E.ELEMENTS[e.type], keys = T.keys;
    if (T.need && need.indexOf(T.need) < 0) no('needs', '', '«' + T.name + '»: в файле не сказано, что она нужна. Сохраните приборы заново.');
    Object.keys(e).forEach((k) => {
        if (own(keys, k)) { const b = valueBad(keys[k], e[k]); if (b) no(b[0], '.' + k + (b[2] || ''), '«' + keys[k].name + '»: ' + b[1] + '.'); return; }
        if (!own(E.COMMON, k)) no('key', '.' + k, 'У элемента лишнее: ' + quote(k) + '.');
    });
    Object.keys(keys).forEach((k) => { if (keys[k].required && !own(e, k)) no('missing', '.' + k, 'Не задано: «' + keys[k].name + '».'); });
    if (own(e, 'group') && !(typeof e.group === 'string' && groupIds[e.group])) no('choice', '.group', 'Такой группы нет.');
    if (own(e, 'when')) whenBad(e.when, '.when').forEach((b) => no(b[0], b[2], 'Когда видно: ' + b[1] + '.'));
    if (!ok) return false;

    /* its place */
    if (e.type !== 'rim') {
        const s = e.type === 'map' ? E.SHAPE_BY_ID[e.shape] : e;
        if (e.x + s.w > P.SIZE[0]) no('place', '.x', 'Выходит за правый край: сдвиньте или уменьшите.');
        if (e.y + s.h > P.FIELD_H) no('place', '.y', 'Заходит на нижнюю полосу с лампами BMW: поднимите выше ' + P.FIELD_H + '.');
    }
    /* what its own settings say to each other */
    if (e.type === 'text') textOk(e, no);
    else if (e.type === 'bar' || e.type === 'arc') {
        const s = S.BY_ID[e.src], range = 'Для «' + s.name + '» шкала от ' + num(s.min) + ' до ' + num(s.max) + ' ' + s.unitName + '.';
        if (!(e.max > e.min)) no('order', '.max', 'Конец шкалы должен быть больше начала.');
        else if (e.min < s.min) no('range', '.min', range);
        else if (e.max > s.max) no('range', '.max', range);
        else if (e.type === 'bar') {
            const len = K.val(e, 'dir') === 'up' ? e.h : e.w, n = K.val(e, 'segments'), gap = K.val(e, 'gap');
            K.val(e, 'zones').forEach((q, j) => { if (!(q.from > e.min && q.from < e.max)) no('range', '.zones[' + j + '].from', 'Другой цвет должен начинаться внутри шкалы.'); });
            if ((len + gap) / n - gap < 1) no('thin', '.segments', 'Деления не видны: сделайте их меньше или промежутки уже.');
        } else if (e.band * 2 >= Math.min(e.w, e.h)) no('range', '.band', 'Дуга толще, чем её поле: сделайте тоньше.');
    } else if (e.type === 'shape' && !own(e, 'fill') && !own(e, 'line')) no('missing', '.fill', 'Плашке нужна заливка или рамка.');
    return ok;
}

/** A text's tokens and letters. */
function textOk(e, no) {
    const rest = e.text.replace(K.TOKEN, (m, id, unit) => {
        const s = S.BY_ID[id];
        return s && (!unit || s.unitText !== null) ? '' : '{';
    });
    if (/[{}]/.test(rest)) { no('token', '.text', 'В фигурных скобках может быть только значение из списка, например {speed}.'); return; }
    if (!e.text.trim()) { no('letters', '.text', 'Надпись пустая.'); return; }
    const t = K.template(e.text), f = F.pick(e.font.face, e.font.px, t.letters);
    if (f.missing) {
        const other = F.withLetters(t.letters).map((id) => '«' + F.BY_ID[id].name + '»');
        no('letters', '.text', 'В шрифте «' + F.BY_ID[e.font.face].name + '» нет знаков: ' + f.missing.slice(0, 12).split('').join(' ').replace(/^ /, 'пробел') + '. ' +
            (other.length ? 'Возьмите ' + other.join(' или ') + '.' : 'Разделите надпись на две.'));
    } else if (f.grow > F.UGLY) {
        no('large', '.font.px', 'Этот шрифт так не увеличить: с такими буквами он бывает до ' + Math.floor(f.size * F.UGLY) + ' px.');
    }
}

/**
 * The rules of the speed: one that is always there. The errors told are those of the best try. whole: every element is good; else the
 * missing one may be the speed, or the plate under it, and only what is wrong with the speed itself is told. grounds: compile()'s.
 */
function speed(doc, at, err, whole, grounds) {
    const tries = doc.elements.filter((e) => e.type === 'text' && e.text.indexOf('{speed}') >= 0).map((e) => ({ e, bad: speedBad(doc, e, grounds) }));
    if (!tries.length) { if (whole) err('speed', null, 'elements', 'Нет скорости: добавьте её. Без скорости приборы показать нельзя.'); return; }
    const best = tries.reduce((a, b) => (b.bad.length < a.bad.length ? b : a));
    best.bad.filter((b) => whole || b[0] !== 'speed_pale').forEach((b) => err(b[0], best.e.id, at(best.e) + b[2], b[1]));
}
function speedBad(doc, e, grounds) {
    const out = [], no = (code, text, path) => out.push([code, text, path || '']);
    const k = K.inkOf(e), i = doc.elements.indexOf(e);
    // with a word or a number beside it "{speed}" could be read as another number (1140, 60 140); no face of this size has a unit's letters
    if (e.text.trim() !== '{speed}') no('speed_text', 'В этой надписи может быть только скорость: остальное напишите отдельной надписью.', '.text');
    if (K.whens(doc, e).length) no('speed_when', 'Скорость должна быть видна всегда: уберите у неё условие и группу с условием.', '.when');
    if (e.font.px < SPEED_PX) no('speed_small', 'Скорость слишком мелкая: размер букв не меньше ' + SPEED_PX + '.', '.font.px');
    if (k.tall) no('speed_cut', 'Скорость не помещается: сделайте поле выше, не меньше ' + F.cell(k.f) + '.', '.h');
    else if (!k.fits) no('speed_cut', 'Скорость не помещается: сделайте поле шире, не меньше ' + k.ink.w + '.', '.w');
    if (P.underHood(k.ink)) no('speed_hood', 'Козырёк закроет скорость: опустите её.', '.y');
    else if (P.hit(k.ink, P.CAMERA)) no('speed_camera', 'На части машин здесь камера водителя, она закроет скорость: опустите её ниже ' + P.CAMERA.h + '.', '.y');
    const cover = doc.elements.find((x, j) => j > i && x.type !== 'map' && x.type !== 'rim' && touches(x, k.ink));
    if (cover) no('speed_covered', 'Скорость закрыта элементом «' + cover.id + '»: разведите их или поставьте скорость выше в списке.');
    if (onScale(doc, k.ink)) no('speed_scale', 'Скорость попала на шкалу рамки, её цифры смешаются: сдвиньте скорость внутрь.', '.x');
    if (P.hit(doc.alert, k.ink)) no('speed_alert', 'Предупреждение закроет скорость: разведите их.', '.y');
    const { rgba, night } = K.colours(doc), color = e.color || '@fg', win = windowOf(doc.elements), map = win && !win.rim && P.hit(win, k.ink);
    const back = behind(doc, e, k.ink, rgba, grounds), dusk = behind(doc, e, k.ink, night, grounds);
    if (!back || !dusk) no('speed_busy', 'Под скоростью слишком много разных цветов: уберите лишние плашки.');
    else if (!legible(rgba(color), back, CONTRAST)) {
        no('speed_pale', map ? 'Скорость над картой не прочесть: положите под неё тёмную плашку.' : 'Скорость сливается с тем, что под ней: возьмите цвет поярче или плашку темнее.', '.color');
    } else if (!legible(night(color), dusk, NIGHT_CONTRAST)) {
        no('speed_pale', 'Ночью часть цветов тускнеет, и скорость сольётся с тем, что под ней: возьмите плашку темнее или цвет поярче.', '.color');
    } else if (K.val(e, 'shift') === 'red' && !(legible(rgba('@hot'), back, RED_CONTRAST) && legible(night('@hot'), dusk, RED_CONTRAST))) {
        no('speed_red', 'Когда пора переключить, скорость покраснеет и сольётся с тем, что под ней: возьмите плашку темнее или выключите «Краснеет».', '.shift');
    }
    return out;
}

/**
 * Every colour that can stand behind the letters at `ink` of text e: black, a bright map, and what the elements before it lay there, one
 * over the other. Each is kept once, so equal plates in a row cost nothing; null: more than BEHIND of them. (It was a list that
 * doubled with every plate: 24 small ones took all the memory there is.) rgba: a colour's value by day or by night (compile.js colours());
 * grounds: compile()'s.
 */
function behind(doc, e, ink, rgba, grounds) {
    const win = windowOf(doc.elements), key = (c) => Math.round(c[0]) * 65536 + Math.round(c[1]) * 256 + Math.round(c[2]);
    let set = new Map([[0, [0, 0, 0]]]);
    const lay = (to, color, from) => { const c = rgba(color); from.forEach((b) => { const v = over(c, b); to.set(key(v), v); }); };
    // a rim darkens the map under what has no plate (compile.js grounds()); under a plate, a half clear one too, it is as bright as anywhere
    if (win && P.hit(win, ink)) { const v = win.rim && grounds.indexOf(e.id) >= 0 ? over([0, 0, 0, 240], [255, 255, 255]) : [255, 255, 255]; set.set(key(v), v); }
    for (const x of doc.elements.slice(0, doc.elements.indexOf(e))) {
        if (x.type === 'map' || x.type === 'rim' || !touches(x, ink)) continue;
        const was = new Map(set);
        if (x.type === 'shape') {
            const r = K.radiusOf(x), b = x.line ? K.val(x, 'border') : 0;
            if (x.fill && P.holds(x, r, ink) && !K.whens(doc, x).length) set = new Map();
            if (x.fill) lay(set, x.fill, was);
            // the frame takes the fill's place, and stands behind the letters unless they are wholly inside it
            if (x.line && !P.holds({ x: x.x + b, y: x.y + b, w: x.w - 2 * b, h: x.h - 2 * b }, Math.max(0, r - b), ink)) lay(set, x.line, was);
        } else {
            const has = E.ELEMENTS[x.type].keys;
            ['color', 'track', 'line'].filter((q) => has[q]).map((q) => K.val(x, q)).concat((x.zones || []).map((z) => z.color), ALSO[x.type] || [],
                x.peak ? ['@fg'] : [], x.shift === 'red' ? ['@hot'] : [], x.plate ? ['#000000'] : []).forEach((c) => lay(set, c, was));
        }
        if (set.size > BEHIND) return null;
    }
    return Array.from(set.values());
}
/** Whether letters of the colour c keep a contrast to all of them. */
function legible(c, back, least) {
    return back.every((b) => contrast(over(c, b), b) >= least);
}
/** Whether a place lies on the rim's scales, line or gauges. */
function onScale(doc, ink) {
    const r = doc.elements.find((x) => x.type === 'rim');
    return !!r && R.onScale(ink, { speed: K.val(r, 'speed'), rpm: K.val(r, 'rpm'), gauges: K.val(r, 'gauges') });
}

/** The plate a text stands on: the last one before it that is filled, always there and holds all its letters; or undefined. */
function plateOf(doc, e, ink) {
    return doc.elements.slice(0, doc.elements.indexOf(e)).reverse().find((x) => x.type === 'shape' && x.fill && !K.whens(doc, x).length && P.holds(x, K.radiusOf(x), ink));
}

/** What is allowed and yet will not look as meant. */
function look(doc, e, at, warn) {
    if (e.type === 'rim') return;
    const s = e.type === 'map' ? E.SHAPE_BY_ID[e.shape] : e, box = { x: e.x, y: e.y, w: s.w, h: s.h };
    const d = e.type === 'map' ? 0 : P.underHood(box);
    if (d > 6) warn('hood', e.id, at + '.y', 'Верх закроет козырёк: ' + d + ' px.');
    const k = e.type === 'text' ? K.inkOf(e) : null, ink = !k ? box : k.t.open || !k.fits ? k.box : k.ink;
    if (WHOLE[e.type] && P.hit(ink, P.CAMERA)) warn('camera', e.id, at + '.y', 'На машинах с камерой водителя это место закрыто: лучше опустить ниже ' + P.CAMERA.h + '.');
    if (!k) return;
    const dots = e.fit === 'ellipsis';
    if (e.text.indexOf('{speed}') >= 0 && /[0-9+.,:-]\s*\{speed\}|\{[a-zA-Z]+\}\s*\{speed\}|\{speed\}\s*([0-9.,:]|\{[a-zA-Z]+\})/.test(e.text)) warn('speed_text', e.id, at + '.text', 'Рядом со скоростью другое число: её прочтут неверно. Разделите надпись.');
    if (onScale(doc, ink)) warn('on_scale', e.id, at, 'Надпись попала на шкалу рамки: сдвиньте её.');
    const under = plateOf(doc, e, ink);
    if (under) {
        const { rgba, night } = K.colours(doc), lost = (color, as) => !legible(as(color), [over(as(under.fill), [0, 0, 0])], LOST), color = K.val(e, 'color');
        if (lost(color, rgba)) warn('pale', e.id, at + '.color', 'Надпись сливается со своей плашкой: возьмите другой цвет.');
        else if (lost(color, night)) warn('pale', e.id, at + '.color', 'Ночью часть цветов тускнеет, и надпись сольётся со своей плашкой: возьмите другой цвет или плашку темнее.');
        else if (e.shift === 'red' && (lost('@hot', rgba) || lost('@hot', night))) warn('pale_red', e.id, at + '.shift', 'Когда пора переключить, надпись покраснеет и сольётся с плашкой.');
    }
    if (k.tall) warn('tall', e.id, at + '.h', 'Строка выше поля: нужно не меньше ' + F.cell(k.f) + '.');
    if (k.t.open && !dots) warn('long', e.id, at + '.fit', 'Название песни бывает любой длины: включите многоточие.');
    else if (!k.fits && !dots) warn('wide', e.id, at + '.w', 'Не помещается: нужна ширина не меньше ' + k.ink.w + '.');
    if (k.t.open && F.withLetters('Ж').indexOf(e.font.face) < 0) warn('latin', e.id, at + '.font.face', 'Русские названия будут латиницей. По-русски пишет шрифт «Текст».');
    const win = windowOf(doc.elements);
    if (win && !win.rim && P.hit(win, box) && !K.onPlate(doc, e) && !K.whens(doc, e).some((c) => c.is === 'map' && c.not)) warn('on_map', e.id, at, 'Над яркой картой надпись не прочесть: положите под неё плашку.');
}

module.exports = { FORMAT, V, THUMB_SIZE, check, parse, contrast };
