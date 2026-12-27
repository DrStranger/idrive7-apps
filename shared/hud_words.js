'use strict';
/**
 * hud_words.js - the cluster themes' own words in Russian (0.45.0): FRONT LEFT, OIL, NOW PLAYING on a page in Russian.
 *
 * The layouts and the sensors keep their English words; the engine (hud.js _update) asks here just before it draws one:
 *
 *   on(hud)                 whether hud's words are to be said in Russian now: the cluster, the page in Russian (page_text.js
 *                           lang(): the head unit's language or "uiLanguage"), a layout of ours. A layout of the data folder
 *                           and an own dashboard keep what their author wrote. In English nothing here runs.
 *   said(hud, template)     the ways to say a text widget's template in Russian, the fullest first, or null when there is
 *                           nothing of ours in it (a number, a song, a unit, a drive mode)
 *   fit(tr, w, list, room)  which of them, and in what font: { s, font, offsetY }. tr: hud_text.js of('panel'); room: px
 *
 * What stays: the drive modes as BMW writes them (COMFORT, SPORT, ECO PRO), the units as the theme has them (KM/H, BAR),
 * the badge, the song, the car's messages. The header fonts have no Cyrillic: a Russian word stands in ru_head (Roboto
 * Condensed, baked at 24 and 18 px by tools/bake_fonts.py; other sizes are made from it, 27 px and more from ru_title), its
 * capitals as tall as the theme's own, on the same baseline. It is never cut: a word too wide for its box gives way to a
 * shorter one, then the size goes down. The four tyres' words take one size (SAME).
 * tools/words_check.js draws every word of every cluster layout and looks whether it is whole and in nobody's way.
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
const SPOKEN = /^(slotHead|slotHeadS|slotHeadU):|^(mapHead|eta|warmLine|verdict|runState|holiday)$/;
/** A template with nothing of ours in it (a number, a song): most of them, seen at once. */
const OURS = /[A-Z]|\{\{(verdict|holiday|eta)\}\}/;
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
const PHRASE = new RegExp('(^|[^A-Z0-9/-])(' + Object.keys(RU).sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![A-Z0-9/-])', 'g');
const TOKEN = /\{\{([a-zA-Z0-9:]+)\}\}/g;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

let i18n = null;                    // the kit's, not page_text.js: the site's live picture is built of this file too and has no page
try { i18n = require('./kit/i18n'); } catch (e) { i18n = null; }
/** 'ru' when the page speaks Russian (as page_text.js lang()). */
function lang() { return i18n && typeof i18n.getLanguage === 'function' && i18n.getLanguage() === 'ru' ? 'ru' : 'en'; }

function on(hud) { return hud.target === 'panel' && !hud.wordsKept && lang() === 'ru'; }

/** s with our words in their k-th form (the last one when there are fewer). */
const words = (s, k) => s.replace(PHRASE, (_, before, en) => before + RU[en][Math.min(k, RU[en].length - 1)]);
const letters = (s, map) => s.replace(/[A-Z]+/g, (q) => (has(map, q) ? map[q] : q));

function said(hud, template) {
    const t = String(template == null ? '' : template), whole = has(WHOLE, t) ? WHOLE[t] : null;
    if (!whole && !OURS.test(t)) return null;
    const vals = {};                // a token once, whatever the number of forms
    const val = (tok) => (has(vals, tok) ? vals[tok] : (vals[tok] = hud._token(tok)));
    const en = t.replace(TOKEN, (_, tok) => val(tok));
    const say = (src, k, done) => {
        let out = '', at = 0;
        src.replace(TOKEN, (m, tok, i) => {
            const lit = src.slice(at, i), v = val(tok);
            out += done ? lit : words(lit, k);
            out += has(LETTERS, tok) ? letters(SPOKEN.test(tok) ? words(v, k) : v, LETTERS[tok]) : SPOKEN.test(tok) ? words(v, k) : v;
            at = i + m.length;
            return m;
        });
        return out + (done ? src.slice(at) : words(src.slice(at), k));
    };
    const list = [];
    const add = (s) => { if (list.indexOf(s) < 0) list.push(s); };
    if (whole) whole.forEach((q) => add(say(q, 0, true)));
    else for (let k = 0; k < 3; k++) add(say(t, k, false));
    return list.length === 1 && list[0] === en ? null : list;
}

/** The Russian font as tall as `font`'s capitals, `less` px smaller. */
function fontOf(tr, font, less) {
    const cap = tr.capHeight(font), px = Math.max(MIN_PX, Math.round(cap / 0.74) - (less || 0));
    return (px >= BIG_PX ? 'ru_title@' : 'ru_head@') + px;
}

function fit(tr, w, list, room) {
    const sp = w.spacing || 0;
    if (w.align === 'center' && w.w < 100) room -= 12;       // Vector's small rings: the line inside one is nearer than the box's edge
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

module.exports = { on, said, fit, lang, RU, WHOLE, SAME, LETTERS };
