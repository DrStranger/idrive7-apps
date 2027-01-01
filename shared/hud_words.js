'use strict';
/**
 * hud_words.js - the language of the words our themes draw (0.45.0: the cluster's in Russian; 0.46.0: the setting "labelLang").
 *
 * The layouts and the sensors keep their English words; the engine (hud.js _update) asks here just before it draws one:
 *
 *   fixed(hud)              the setting "labelLang": 'ru' or 'en' on every display, '' (as the page, the default): each word as it was before
 *                           that setting: the cluster's themes and the cameras by the page, the HUD in English, the box of warnings in Russian
 *   on(hud)                 the language hud's words are to be put into now, '' for none: 'ru' for the cluster with the page in Russian
 *                           (page_text.js lang(): the head unit's language or "uiLanguage") or with the setting so, for the HUD with the
 *                           setting so; 'en' with the setting so. A layout of the data folder and an own dashboard keep what their
 *                           author wrote.
 *   noteIn(hud, note)       a note of the box of warnings (its .ru and .en: bmw_alerts.js, runs.js, tyres.js, cams_show.js) in fixed(hud)
 *   said(hud, template)     the ways to say a text widget's template in Russian, the fullest first, or null when there is
 *                           nothing of ours in it (a number, a song, a unit, a drive mode)
 *   said(hud, template, 'en') the one way in English, for the lines that are written in Russian (EN), else null
 *   fit(tr, w, list, room)  which of them, and in what font: { s, font, offsetY }. tr: hud_text.js of('panel'); room: px
 *
 * What stays: the drive modes as BMW writes them (COMFORT, SPORT, ECO PRO), the units as the theme has them (KM/H, BAR),
 * the badge, the song, the car's messages. The header fonts have no Cyrillic: a Russian word stands in ru_head (Roboto
 * Condensed, baked at 24 and 18 px by tools/bake_fonts.py; other sizes are made from it, 27 px and more from ru_title), its
 * (the HUD takes them from the cluster's folder, hud_text.js) capitals as tall as the theme's own, on the same baseline. It is never cut: a word too wide for its box gives way to a
 * shorter one, then the size goes down. The four tyres' words take one size (SAME).
 * tools/words_check.js draws every word of every cluster layout and looks whether it is whole and in nobody's way;
 * tools/labels_check.js draws everything on both displays in both languages and looks for a word of the other one.
 * Plain Node 8 (the car's 8.16.2).
 */

/** English -> Russian, the fullest first, then shorter ones for a box that has no room for it. Capitals, as the headers are. */
const RU = {
    /* ---- the layouts' own ---- */
    'FRONT LEFT': ['ПЕРЕД СЛЕВА'], 'FRONT RIGHT': ['ПЕРЕД СПРАВА'], 'REAR LEFT': ['ЗАД СЛЕВА'], 'REAR RIGHT': ['ЗАД СПРАВА'],
    'NOW PLAYING': ['СЕЙЧАС ИГРАЕТ'], 'NOTHING PLAYING': ['НИЧЕГО НЕ ИГРАЕТ'], 'THIS TRIP': ['ЭТА ПОЕЗДКА'],
    'DIST': ['ПУТЬ'], 'AVG': ['СРЕДНЯЯ', 'СРЕДН.'], 'AVERAGE': ['СРЕДНЯЯ'], 'MODE': ['РЕЖИМ'], 'GEAR': ['ПЕРЕДАЧА', 'КПП'], 'SHIFT': ['ПЕРЕКЛ.'],
    'RPM X1000': ['ОБ/МИН X1000'], 'WATER': ['ОЖ'], 'COOL': ['ОЖ'], 'PEAK BOOST': ['ПИК НАДДУВА'], 'BEST': ['ЛУЧШЕЕ'],
    'G-FORCE': ['ПЕРЕГРУЗКИ'], 'LATERAL G': ['БОКОВАЯ G'],
    /* ---- the readout slots (sensors.js head) ---- */
    'RPM': ['ОБОРОТЫ'], 'BOOST': ['НАДДУВ'], 'TORQUE': ['МОМЕНТ'], 'POWER': ['МОЩНОСТЬ'], 'OIL': ['МАСЛО'], 'COOLANT': ['ОЖ'],
    'INTAKE': ['ВПУСК'], 'OUTSIDE': ['СНАРУЖИ'], 'SPEED': ['СКОРОСТЬ', 'СКОР.'], 'LAT G': ['БОКОВАЯ G'], 'LONG G': ['ПРОДОЛЬНАЯ G', 'ВДОЛЬ G'],
    'FUEL': ['ТОПЛИВО', 'БАК'], 'RANGE': ['ЗАПАС ХОДА', 'ЗАПАС'], 'BATTERY': ['БАТАРЕЯ'], 'FL': ['ПЛ'], 'FR': ['ПП'], 'RL': ['ЗЛ'], 'RR': ['ЗП'],
    'SHIFT AT': ['ПЕРЕКЛ. НА', 'ПЕРЕКЛ.'], 'LAST SHIFT': ['ПОСЛ. ПЕРЕКЛ.', 'БЫЛО НА'], 'SHIFTED': ['БЫЛО НА'], 'TIME': ['ВРЕМЯ'],
    'GEARBOX': ['КОРОБКА', 'КПП'], 'REAR AXLE': ['ЗАДНИЙ МОСТ', 'ЗАД. МОСТ'], 'CHARGE AIR': ['НАДД. ВОЗДУХ', 'ВОЗДУХ'], 'EXHAUST': ['ВЫХЛОП'],
    'RADIATOR': ['РАДИАТОР'], 'OIL PRESS': ['ДАВЛ. МАСЛА', 'P МАСЛА'], 'OIL LEVEL': ['УРОВЕНЬ МАСЛА', 'УР. МАСЛА'],
    'VOLTAGE': ['НАПРЯЖЕНИЕ', 'БОРТСЕТЬ'], 'BOOST TGT': ['ЦЕЛЬ НАДДУВА', 'ЦЕЛЬ'], 'TIMING': ['УОЗ'], 'KNOCK': ['ОТКАТ УОЗ'],
    'REV LIMIT': ['ПРЕДЕЛ'], 'REV LIMIT RPM': ['ПРЕДЕЛ ОБ/МИН', 'ПРЕДЕЛ'], 'RAIL': ['РАМПА'], 'LAMBDA': ['ЛЯМБДА'], 'BRAKE': ['ТОРМОЗ'],
    'REAR TORQUE': ['МОМЕНТ СЗАДИ', 'М. СЗАДИ'], 'XDRIVE CLUTCH': ['МУФТА XDRIVE', 'МУФТА'], 'REAR SHARE': ['ЗАДНЯЯ ОСЬ', 'ЗАД. ОСЬ'],
    /* ---- what the engine says: the map's head, the warm-up, the shifts, the run, the holidays ---- */
    'MAP': ['КАРТА'], 'ARRIVE': ['ПРИБЫТИЕ', 'ПРИБ.'], 'WARM-UP': ['ПРОГРЕВ'], 'WARM': ['ПРОГРЕТО'],
    'CAMERA': ['КАМЕРА'], 'RED LIGHT': ['СВЕТОФОР'], 'TICKET': ['ПО БИЛЕТУ', 'БИЛЕТ'], 'MOBILE': ['МОБИЛЬНАЯ'], 'ZONE': ['ЗОНА'],
    'SPOT ON': ['В ТОЧКУ'], 'EARLY': ['РАНО'], 'LATE': ['ПОЗДНО'], 'COLD REV': ['НА ХОЛОДНУЮ', 'ХОЛОДНАЯ'], 'LIMITER': ['ОТСЕЧКА'], 'AUTO': ['АВТО'], 'CRUISE': ['СПОКОЙНО'],
    'READY': ['ГОТОВ'], 'GO': ['РАЗГОН'], 'DONE': ['ФИНИШ'],
    'MERRY CHRISTMAS': ['С РОЖДЕСТВОМ'], 'HAPPY NEW YEAR': ['С НОВЫМ ГОДОМ'], 'HAPPY THANKSGIVING': ['С ДНЕМ БЛАГОДАРЕНИЯ'], 'FOURTH OF JULY': ['С ДНЕМ НЕЗАВИСИМОСТИ'],
};
/** More of them, only with the setting at Russian (fixed): the HUD's, and a few that the cluster has said in English on a Russian page so far
 *  (GT3's COLD, DEMO of "BMW + map"): "as the page" moves nothing. */
const CHOSEN = {
    'PEAK': ['ПИК'], 'LAST': ['БЫЛО'], 'WARMING UP': ['ПРОГРЕВ'], 'ENGINE WARM': ['МОТОР ПРОГРЕТ', 'ПРОГРЕТ'],
    'OIL COLD': ['МАСЛО ХОЛОДНОЕ'], 'GO EASY': ['НЕ СПЕШИТЕ', 'СПОКОЙНО'], 'COLD': ['ХОЛОДНЫЙ', 'ХОЛОД.'],
    'NEW BEST': ['НОВЫЙ РЕКОРД', 'РЕКОРД'], 'FIRST': ['ПЕРВЫЙ ЗАМЕР', 'ПЕРВЫЙ'], 'LOW RATE': ['НЕТОЧНО'], 'TYRE': ['ШИНА'],
    'HAPPY 4TH OF JULY': ['С ДНЕМ НЕЗАВИСИМОСТИ'], 'DEMO': ['ДЕМО'],
};
/** The lines of our layouts that are written in Russian, in English. */
const EN = {
    'ПЕРЕГРУЗКИ': 'G-FORCE', 'Последний поворот': 'Last corner', 'Карта ждёт телефон': 'The map waits for the phone',
    'Карта в темах выключена': 'The map in the themes is off', 'Включить: Cat Clusters, плитка «Карта»': 'To turn it on: Cat Clusters, the Map tile',
};
/** Shorter ones still, for the HUD's narrow places. */
const HUD = {
    'RPM': 'ОБ.',
    'SHIFT': 'ВВЕРХ', 'BOOST': 'НАДД.', 'AVG': 'СР.', 'POWER': 'МОЩН.', 'HAPPY THANKSGIVING': 'С ПРАЗДНИКОМ', 'HAPPY 4TH OF JULY': 'С 4 ИЮЛЯ',
};
/** A whole template said another way than word by word: two heads in one text, a word that means something else there. */
const WHOLE = {
    'OIL {{u:temp}}        WATER {{u:temp}}': ['МАСЛО {{u:temp}}        ОЖ {{u:temp}}'],
    'LAST SHIFT  {{lastGears}}': ['ПЕРЕКЛЮЧЕНИЕ  {{lastGears}}'],
    'BEST {{gBest}}  ·  RANGE {{gMax}} G': ['ПИК {{gBest}}  ·  ШКАЛА {{gMax}} G'],
    'OIL {{u:temp}}': ['МАСЛО {{u:temp}}', 'МАСЛО'],
    'COOL {{u:temp}}': ['ОЖ'],         // Vector's rings: as the oil's beside it, which has no room for the unit
    'RPM': ['ОБ/МИН'],                  // Cruise: the unit behind the figure, not a head over it
};
/** The tokens that say words of ours (hud.js _token); any other token's text goes in as it is. */
const SPOKEN = /^(slotHead|slotHeadS|slotHeadU):|^(mapHead|eta|warmLine|verdict|runState|holiday|warm|coldNote|shiftPrompt|autoLine|runCard|greeting)$/;
/** A template with nothing of ours in it (a number, a song): most of them, seen at once. */
const OURS = /[A-Z]|\{\{(verdict|holiday|eta|warm|greeting)\}\}/;
/** Letters that are words in one token only: the sides and ways of the g. */
const LETTERS = {
    gSide: { L: 'ВЛЕВО', R: 'ВПРАВО' }, gFwd: { ACC: 'РАЗГОН', BRK: 'ТОРМОЗ' },
};
/** Words that stand together in a theme and take one size: the smallest any of them needs. */
const SAME = [['FRONT LEFT', 'FRONT RIGHT', 'REAR LEFT', 'REAR RIGHT']];

const BIG_PX = 27;                  // from here up ru_title is the sharper one to make the size from
const MIN_PX = 14;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// whole words only (GEAR, not GEARBOX), the longest first
const phrase = (o) => new RegExp('(^|[^A-Z0-9/-])(' + Object.keys(o).sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![A-Z0-9/-])', 'g');
const ALL = Object.assign({}, RU, CHOSEN), PHRASE = phrase(RU), PHRASES = phrase(ALL);
const TOKEN = /\{\{([a-zA-Z0-9:]+)\}\}/g;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

let i18n = null;                    // the kit's, not page_text.js: the site's live picture is built of this file too and has no page
try { i18n = require('./kit/i18n'); } catch (e) { i18n = null; }
/** 'ru' when the page speaks Russian (as page_text.js lang()). */
function lang() { return i18n && typeof i18n.getLanguage === 'function' && i18n.getLanguage() === 'ru' ? 'ru' : 'en'; }

const SETTING = 'labelLang';
function fixed(hud) { const v = typeof hud.setting === 'function' ? hud.setting(SETTING) : ''; return v === 'ru' || v === 'en' ? v : ''; }
function on(hud) { return hud.wordsKept ? '' : fixed(hud) || (hud.target === 'panel' && lang() === 'ru' ? 'ru' : ''); }
function noteIn(hud, n) { const l = n && fixed(hud); return l && n[l] ? Object.assign({}, n, n[l]) : n; }

/** s with our words in their k-th form (the last one when there are fewer); k 3: the HUD's own short ones; all: CHOSEN's too. */
const words = (s, k, all) => s.replace(all ? PHRASES : PHRASE, (_, before, en) => before + (k > 2 && has(HUD, en) ? HUD[en] : ALL[en][Math.min(k, ALL[en].length - 1)]));
const letters = (s, map) => s.replace(/[A-Z]+/g, (q) => (has(map, q) ? map[q] : q));

function said(hud, template, to) {
    const t = String(template == null ? '' : template);
    if (to === 'en') return has(EN, t) ? [EN[t]] : null;
    const whole = has(WHOLE, t) ? WHOLE[t] : null;
    if (!whole && !OURS.test(t)) return null;
    const vals = {};                // a token once, whatever the number of forms
    const val = (tok) => (has(vals, tok) ? vals[tok] : (vals[tok] = hud._token(tok)));
    const en = t.replace(TOKEN, (_, tok) => val(tok)), all = fixed(hud) === 'ru', put = (s, k) => words(s, k, all);
    const say = (src, k, done) => {
        let out = '', at = 0;
        src.replace(TOKEN, (m, tok, i) => {
            const lit = src.slice(at, i), v = val(tok);
            out += done ? lit : put(lit, k);
            out += has(LETTERS, tok) ? letters(SPOKEN.test(tok) ? put(v, k) : v, LETTERS[tok]) : SPOKEN.test(tok) ? put(v, k) : v;
            at = i + m.length;
            return m;
        });
        return out + (done ? src.slice(at) : put(src.slice(at), k));
    };
    const list = [];
    const add = (s) => { if (list.indexOf(s) < 0) list.push(s); };
    if (whole) { whole.forEach((q) => add(say(q, 0, true))); if (hud.target === 'hud' && has(HUD, t)) add(HUD[t]); }
    else for (let k = 0; k < (hud.target === 'hud' ? 4 : 3); k++) add(say(t, k, false));
    return list.length === 1 && list[0] === en ? null : list;
}

/** The Russian font as tall as `font`'s capitals, `less` px smaller. */
function fontOf(tr, font, less) {
    const cap = tr.capHeight(font), px = Math.max(MIN_PX, Math.round(cap / 0.74) - (less || 0));
    return (px >= BIG_PX ? 'ru_title@' : 'ru_head@') + px;
}

function fit(tr, w, list, room) {
    const sp = w.spacing || 0;
    if (w.align === 'center' && w.w < 100 && tr.dir !== 'hud') room -= 12;       // Vector's small rings: the line inside one is nearer than the box's edge
    const mates = SAME.find((g) => g.indexOf(w.text) >= 0);
    const wide = (s, font) => Math.max.apply(null, (mates ? mates.map((q) => RU[q][0]) : [s]).map((q) => tr.measure(q, font, sp)));
    const tries = (some, from, to) => {
        for (let less = from; less <= to; less++) {
            const font = fontOf(tr, w.font, less), s = some.find((q) => wide(q, font) <= room);
            if (s !== undefined) return { s, font };
            if (font.slice(-3) === '@' + MIN_PX) return null;
        }
        return null;
    };
    // one pixel off the size is not seen: then a shorter word, and only then a size smaller still
    let pick = null;
    list.forEach((q) => { pick = pick || tries([q], 0, 1); });
    pick = pick || tries(list, 2, 99);
    if (!pick) pick = { s: list[list.length - 1], font: fontOf(tr, w.font, 99) };
    pick.offsetY = tr.loadFont(w.font).metrics.baseline - tr.loadFont(pick.font).metrics.baseline;
    return pick;
}

module.exports = { on, fixed, noteIn, said, fit, lang, RU, CHOSEN, EN, HUD, WHOLE, SAME, LETTERS, SETTING };
