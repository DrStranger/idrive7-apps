'use strict';
/**
 * The letters of an own dashboard (docs/DASH_FORMAT.md, "Fonts"). A file names a face and a size; the car has baked sheets
 * (apps/cat_clusters/panel/fonts, OFL 1.1) of fixed sizes, not all with the same characters. pick() finds the sheet: the
 * smallest one not smaller than the size asked that has every character needed, for shrinking stays sharp; larger than its
 * largest sheet a face gets soft (SOFT: a warning) and then ugly (UGLY: refused).
 *
 *   FACES                       [{ id, name, sizes: [px of its sheets], letters: 'digits' | 'gear' | 'caps' | 'latin' | 'cyrillic', max }]
 *   pick(face, px, letters)     { sheet, size, font (the engine's name), grow, missing } (missing: characters none of its sheets has)
 *   measure(pick, text, spacing), cell(pick)     its width and line height in px, exactly as shared/hud_text.js draws it
 *   withLetters(letters)        the ids of the faces that have them all
 *
 * SHEETS is written by "node tools/dash_check.js --write" from the font files, and the check fails when the two differ.
 * Pure: no files. Plain ES2017 (the car's Node 8).
 */
const SOFT = 1.3, UGLY = 1.6;
const PX_MIN = 12, PX_MAX = 330;        // hud_text.js MAX_PX

const FACES = [
    { id: 'calm', name: 'Спокойный', letters: 'digits', sheets: ['k_val', 'c_val', 'c_speed', 'n_speed'] },
    { id: 'calmgear', name: 'Спокойный, для передачи', letters: 'gear', sheets: ['k_scale', 'n_gear'] },
    { id: 'cond', name: 'Узкий жирный', letters: 'digits', sheets: ['small', 'y_val', 'value', 'big', 'timer', 'gear'] },
    { id: 'condgear', name: 'Узкий жирный, для передачи', letters: 'gear', sheets: ['y_gear'] },
    { id: 'caps', name: 'Узкие заглавные', letters: 'caps', sheets: ['head', 'unit'] },
    { id: 'wide', name: 'Широкий', letters: 'gear', sheets: ['v_time', 's_gl', 'v_val', 's_val', 's_scale', 's_gear', 's_speed', 's_hero'] },
    { id: 'seg', name: 'Табло', letters: 'digits', sheets: ['d7_sm', 'd7_val', 'd7_big', 'd7_gear'] },
    { id: 'label', name: 'Подписи', letters: 'latin', sheets: ['v_label', 'r_label', 'k_label', 'n_unit', 'v_title'] },
    { id: 'text', name: 'Текст, русский тоже', letters: 'cyrillic', sheets: ['ru_artist', 'ru_title'] },
];

/** sheet: [px, line height, baseline, its characters, the advance of each]. Written by tools/dash_check.js --write. */
const SHEETS = {
    k_val: [40, 37, 35, '+-.0123456789:°', '19 14 10 20 20 20 20 20 20 20 20 20 20 12 15'],
    c_val: [62, 55, 52, '+-.0123456789:°', '29 22 15 31 31 31 31 31 31 31 31 31 31 18 23'],
    c_speed: [150, 112, 109, '-0123456789', '54 76 76 76 76 76 76 76 76 76 76'],
    n_speed: [260, 192, 187, '-0123456789', '94 132 132 132 132 132 132 132 132 132 132'],
    k_scale: [42, 36, 33, '-0123456789DMNPRS', '19 26 26 26 26 26 26 26 26 26 26 28 32 30 27 28 27'],
    n_gear: [110, 83, 80, '-0123456789DMNPRS', '40 57 57 57 57 57 57 57 57 57 57 60 69 65 58 59 56'],
    small: [50, 45, 43, ' -.0123456789:°', '10 17 11 24 24 24 24 24 24 24 24 24 24 14 18'],
    y_val: [76, 60, 57, '+-.0123456789:°', '33 25 17 37 37 37 37 37 37 37 37 37 37 21 27'],
    value: [92, 70, 67, ' -.0123456789:DNPR°', '18 30 21 45 45 45 45 45 45 45 45 45 45 25 44 47 43 43 33'],
    big: [124, 93, 90, '-.0123456789:', '41 28 60 60 60 60 60 60 60 60 60 60 34'],
    timer: [220, 164, 159, '-.0123456789', '73 49 106 106 106 106 106 106 106 106 106 106'],
    gear: [330, 244, 238, '-0123456789DNPR', '109 160 160 160 160 160 160 160 160 160 160 157 170 153 155'],
    y_gear: [300, 222, 216, '-0123456789DMNPRS', '99 145 145 145 145 145 145 145 145 145 145 143 164 154 140 141 133'],
    head: [24, 27, 23, ' %+-./0123456789:>ABCDEFGHIJKLMNOPQRSTUVWXYZ°·', '5 19 11 8 5 9 11 11 11 11 11 11 11 11 11 11 6 11 11 11 11 11 10 10 11 11 5 11 11 10 13 12 11 11 11 11 10 11 11 11 16 11 11 10 9 5'],
    unit: [34, 37, 31, ' %-./0123456789:>ABCDEFGHIJKLMNOPQRSTUVWXYZ°·', '7 26 11 7 13 16 16 16 16 16 16 16 16 16 16 9 15 16 16 16 16 15 14 16 16 8 15 16 14 18 17 16 16 15 16 15 15 16 16 23 16 16 14 12 7'],
    v_time: [16, 18, 15, '-0123456789:', '10 18 18 18 18 18 18 18 18 18 18 6'],
    s_gl: [21, 22, 19, '/0123456789', '12 23 23 23 23 23 23 23 23 23 23'],
    v_val: [22, 23, 20, '+-.0123456789', '17 13 7 24 24 24 24 24 24 24 24 24 24'],
    s_val: [26, 26, 23, '+-.0123456789:', '20 15 8 28 28 28 28 28 28 28 28 28 28 8'],
    s_scale: [27, 27, 24, '-0123456789', '16 29 29 29 29 29 29 29 29 29 29'],
    s_gear: [70, 65, 58, '-0123456789DMNPRS', '41 76 76 76 76 76 76 76 76 76 76 81 102 85 74 77 79'],
    s_speed: [74, 68, 62, '-0123456789', '43 80 80 80 80 80 80 80 80 80 80'],
    s_hero: [132, 115, 107, '-0123456789', '72 138 138 138 138 138 138 138 138 138 138'],
    d7_sm: [42, 47, 45, '-.0123456789:', '34 0 34 34 34 34 34 34 34 34 34 34 9'],
    d7_val: [60, 64, 62, '-.0123456789:', '49 0 49 49 49 49 49 49 49 49 49 49 12'],
    d7_big: [170, 175, 173, '-0123456789', '139 139 139 139 139 139 139 139 139 139 139'],
    d7_gear: [190, 195, 193, '-0123456789NPR', '155 155 155 155 155 155 155 155 155 155 155 155 155 155'],
    v_label: [19, 24, 18, ' %-./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz°', '4 15 7 5 8 10 10 10 10 10 10 10 10 10 10 10 10 10 10 10 9 10 11 5 10 10 9 12 11 10 10 10 10 10 10 11 10 15 10 10 9 9 9 9 9 9 6 9 9 4 4 9 4 14 9 9 10 10 7 8 6 9 9 13 9 8 8 7'],
    r_label: [24, 30, 23, ' %+-./0123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz°', '5 19 11 9 6 10 13 13 13 13 13 13 13 13 13 13 7 13 13 13 13 12 12 13 13 6 12 13 12 15 14 13 13 13 13 12 12 13 13 19 13 13 12 11 12 11 12 12 8 12 12 6 6 11 5 18 12 12 12 12 8 11 8 12 11 16 11 11 10 9'],
    k_label: [30, 36, 28, ' +-./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZahikmpx°', '6 14 11 7 12 15 15 15 15 15 15 15 15 15 15 16 16 16 16 15 15 16 17 7 15 16 15 19 18 16 16 15 16 15 15 17 16 23 16 15 14 14 15 7 14 22 15 13 11'],
    n_unit: [34, 36, 27, '/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', '14 21 21 21 21 20 19 21 22 9 20 21 19 24 23 21 20 20 21 20 20 22 20 30 21 20 19 18 19 18 19 18 12 18 18 9 8 17 8 28 18 19 19 19 13 17 13 18 17 25 17 16 15'],
    v_title: [38, 45, 36, ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~ÀÁÂÄÆÇÈÉÊËÌÍÎÏÐÒÓÔÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĩĪīĭĮįİıĳĴĵĶķĹĺĻļĽľŀŁłŃńŅņŇňŊŋŌōŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧũŪūŬŭůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚț', '8 11 12 24 19 30 24 6 11 11 14 18 9 14 9 16 20 20 20 20 20 20 20 20 20 20 12 10 18 18 18 17 30 21 21 20 21 20 19 20 21 9 19 21 19 24 22 21 20 20 20 20 20 21 21 29 20 20 18 14 16 14 17 17 8 18 19 18 19 18 13 19 19 9 9 18 8 28 19 19 19 19 13 17 12 19 17 26 18 17 16 13 7 13 19 21 21 21 21 32 20 20 20 20 20 9 9 9 9 22 21 21 21 21 23 21 21 21 21 20 20 19 18 18 18 18 18 18 29 18 18 18 18 18 8 8 8 8 19 19 19 19 19 19 19 19 19 19 19 19 17 19 17 21 18 21 18 21 18 20 18 20 18 20 18 20 18 21 19 22 19 20 18 20 18 20 18 20 18 20 19 20 19 20 19 20 19 21 19 21 19 8 9 8 8 9 9 9 8 17 19 9 21 18 19 8 19 8 19 15 9 21 14 22 19 22 19 22 19 22 19 21 19 19 21 19 31 29 20 13 20 13 20 13 20 17 20 17 20 17 20 17 20 12 20 12 20 12 19 21 19 21 19 19 21 19 21 19 30 26 20 17 20 18 16 18 16 18 16 20 17 20 12'],
    ru_artist: [26, 35, 27, ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~«·»ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĽľĿŀŁłŃńŇňŉŊŋŌōŎŏŐőŒœŔŕŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžſЁЂЄІЇЈЉЊЋЎЏАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяёђєіїјљњћўџҐґ—№', '6 7 8 14 13 17 15 4 8 8 12 13 6 8 7 9 13 13 13 13 13 13 13 13 13 13 7 6 12 13 12 11 20 15 14 15 15 13 12 15 16 7 13 14 12 20 16 16 15 16 14 14 14 15 15 20 14 14 14 7 10 7 10 10 8 12 13 12 13 12 8 13 13 6 6 12 6 19 13 13 13 13 8 12 8 13 11 17 12 11 12 8 6 8 15 11 7 11 15 15 15 15 15 15 21 15 13 13 13 13 7 7 7 7 15 16 16 16 16 16 16 16 15 15 15 15 14 14 14 12 12 12 12 12 12 19 12 12 12 12 12 6 6 6 6 13 13 13 13 13 13 13 13 13 13 13 13 11 13 11 15 12 15 12 15 12 15 12 15 12 15 12 15 12 15 15 15 14 13 12 13 12 13 12 13 12 13 12 15 13 15 13 15 13 13 16 13 16 13 7 6 7 6 7 6 7 6 7 6 19 12 13 7 14 12 13 12 12 8 12 9 13 7 16 13 16 13 13 16 13 16 13 16 13 16 13 22 20 14 8 14 8 14 12 14 12 14 12 14 12 14 8 14 8 14 8 15 13 15 13 15 13 15 13 15 13 15 13 20 17 14 11 14 14 12 14 12 14 12 6 13 17 15 7 7 13 24 24 18 14 16 15 14 14 13 17 13 22 14 16 16 15 16 20 16 16 16 15 15 14 14 18 14 17 16 21 23 17 20 14 15 21 14 12 13 13 10 14 12 18 12 13 13 13 13 17 13 13 13 13 12 11 11 16 12 14 13 19 20 14 18 13 12 18 13 12 13 12 6 6 6 19 19 13 11 13 13 11 17 23'],
    ru_title: [38, 48, 37, ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~«°·»ÀÁÂÃÄÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĽľĿŀŁłŃńŇňŉŊŋŌōŎŏŐőŒœŔŕŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭůŰűŲųŴŵŶŷŸŹźŻżŽžſЁЂЄІЇЈЉЊЋЎЏАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяёђєіїјљњћўџҐґ—№', '9 10 12 20 19 24 22 6 12 12 17 18 9 13 11 13 19 19 19 19 19 19 19 19 19 19 10 9 17 19 17 17 29 23 21 22 22 19 18 22 23 10 19 21 18 29 23 23 21 23 21 20 20 22 22 29 21 20 20 10 14 10 15 15 12 18 19 18 19 18 12 19 19 9 9 18 9 28 19 19 19 19 12 17 12 19 17 24 17 17 17 11 10 11 21 17 15 10 17 23 23 23 23 23 31 22 19 19 19 19 10 10 10 10 22 23 23 23 23 23 23 23 22 22 22 22 20 20 21 18 18 18 18 18 18 28 18 18 18 18 18 10 10 10 10 19 19 19 19 19 19 19 19 19 19 19 19 17 19 17 23 18 23 18 23 18 22 18 22 18 22 18 22 18 22 22 22 21 19 18 19 18 19 18 19 18 19 18 22 19 22 19 22 19 19 23 19 24 19 10 10 10 10 10 10 10 9 10 10 29 19 19 10 21 18 20 18 18 12 18 13 19 11 23 19 23 19 19 23 19 23 19 23 19 23 19 32 29 21 12 21 12 20 17 20 17 20 17 20 17 20 12 20 12 20 12 22 19 22 19 22 19 19 22 19 22 19 29 24 20 17 20 20 17 20 17 20 17 9 19 25 22 10 10 19 35 35 26 21 23 23 21 21 19 25 19 33 20 23 23 21 23 29 23 23 23 21 22 20 21 27 21 25 23 31 34 25 29 21 22 31 20 18 19 19 14 21 18 28 17 19 19 19 19 25 19 19 19 19 18 17 17 24 17 20 19 27 30 21 27 19 17 27 19 18 19 17 9 10 9 28 28 19 17 19 18 16 25 33'],
};

const BY_ID = Object.create(null), HAS = Object.create(null);
Object.keys(SHEETS).forEach((n) => {
    const s = SHEETS[n], adv = s[4].split(' '), glyphs = Object.create(null);
    let i = 0;
    for (const ch of s[3]) glyphs[ch] = Number(adv[i++]);
    HAS[n] = glyphs;
});
FACES.forEach((f) => {
    f.sizes = f.sheets.map((n) => SHEETS[n][0]).filter((v, i, a) => a.indexOf(v) === i);
    f.max = Math.min(PX_MAX, Math.floor(f.sizes[f.sizes.length - 1] * UGLY));
    BY_ID[f.id] = f;
});

const lacks = (sheet, letters) => { let out = ''; for (const ch of letters) if (HAS[sheet][ch] === undefined && out.indexOf(ch) < 0) out += ch; return out; };

function pick(face, px, letters) {
    const sheets = BY_ID[face].sheets, need = letters || '';
    const fit = sheets.filter((n) => !lacks(n, need));
    const from = fit.length ? fit : [sheets.reduce((a, b) => (lacks(b, need).length < lacks(a, need).length ? b : a))];
    const sheet = from.find((n) => SHEETS[n][0] >= px) || from[from.length - 1], size = SHEETS[sheet][0];
    return { sheet, size, px, font: size === px ? sheet : sheet + '@' + px, grow: px / size, missing: fit.length ? '' : lacks(sheet, need) };
}

/** Width in px of `text` in a picked font; a character the sheet lacks counts as its widest one (the engine writes it with others). */
function measure(p, text, spacing) {
    const glyphs = HAS[p.sheet], r = p.px / p.size;
    let w = 0, n = 0, widest = 0;
    for (const ch of text) {
        let a = glyphs[ch];
        if (a === undefined) { if (!widest) Object.keys(glyphs).forEach((c) => { widest = Math.max(widest, glyphs[c]); }); a = widest; }
        w += (n++ ? spacing || 0 : 0) + Math.round(a * r);
    }
    return w;
}

/** The height of a line in px, and where its letters stand on (from its top). */
function cell(p) { return Math.max(1, Math.round(SHEETS[p.sheet][1] * p.px / p.size)); }
function baseline(p) { return Math.round(SHEETS[p.sheet][2] * p.px / p.size); }

function withLetters(letters) {
    return FACES.filter((f) => f.sheets.some((n) => !lacks(n, letters))).map((f) => f.id);
}

module.exports = { FACES, BY_ID, SHEETS, SOFT, UGLY, PX_MIN, PX_MAX, pick, measure, cell, baseline, withLetters };
