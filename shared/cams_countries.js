'use strict';
/**
 * cams_countries.js - the 56 countries and territories of server/cams/countries.json for the car (Cat Clusters 0.33.0,
 * the speed cameras): names, default mode, the law in one short line (Russian and English, our own words), left-hand
 * traffic, the page's group. The pack carries the modes in force but never why, so the reasons are the car's own table.
 * tools/cams_data_check.js keeps cc, ru, mode, mobile, legal and fetch equal to server/cams/countries.json.
 *
 *   C.ROWS           [cc, mode, mobile, legal, fetch, ru, en, why ru, why en, lht, grp, ban], in the order of countries.json
 *   C.byCc('RS')     the row as an object { cc, mode, mobile, legal, fetch, ru, en, whyRu, whyEn, lht, grp, ban } or null
 *   C.line('DE', 'off', 'ru') -> { name: 'Германия', text: 'водителю нельзя: 75 евро и балл', warn: false }
 *
 * The fields: mode - the default ('warn' | 'zone' | 'off'); mobile - mobile camera spots may be warned about; legal -
 * 'allowed' | 'unclear' | 'restricted' | 'banned'; fetch - the server collects it by default; why - '' when allowed (no
 * line); lht - left-hand traffic (the camera window without a direction is mirrored there: GB IE MT CY IM JE GG); grp -
 * the page's group of the «off» list ('de', 'ch', 'tr', 'unclear', 'unstudied' or ''); ban - a default stricter than
 * «warn with mobile spots» because the law bans or limits it (DE CH LI TR FR MC NO).
 *
 * line(cc, modeInForce, lang, mobileInForce, rows): the page's line after a country's name, by the mode in force (the
 * live index's, else the pack's). The branches in this order: (1) off in force, the default not off: «switched off at
 * your server»; (2) a banned or limited one freer than its default (warn: true): off -> warn / zone «on at your server,
 * though it is banned there», zone -> warn (FR, MC) «exact places on ...», mobile false -> true (NO) «mobile cameras on
 * ...»; (3) freer than the default otherwise: «switched on at your server»; (4) the default: its why (when there is
 * one); (5) warn with no rows in the base: «no cameras in the base». Freer: off < zone < warn, mobile false < true. An
 * unknown cc: null. A mode that is none of the three, or no mobileInForce: the default's. Never throws.
 * bannedAt(lat, lon) (0.46.0): the country whose law forbids the warnings outright (legal 'banned') that the point is well inside of, or null.
 * Plain data and three functions: ES2017, nothing required.
 */
const ROWS = [
    // cc, mode, mobile, legal, fetch, ru, en, why ru, why en ('' = no line), lht, grp, ban
    ['RS', 'warn', true, 'allowed', true, 'Сербия', 'Serbia', '', '', false, '', false],
    ['HR', 'warn', true, 'allowed', true, 'Хорватия', 'Croatia', '', '', false, '', false],
    ['BA', 'off', true, 'unclear', true, 'Босния и Герцеговина', 'Bosnia and Herzegovina', 'закон неясен — выключено, включается на сервере', 'law unclear: off, can be switched on at your server', false, 'unclear', false],
    ['ME', 'warn', true, 'unclear', true, 'Черногория', 'Montenegro', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['MK', 'off', true, 'unclear', true, 'Северная Македония', 'North Macedonia', 'закон неясен — выключено, включается на сервере', 'law unclear: off, can be switched on at your server', false, 'unclear', false],
    ['AL', 'warn', true, 'unclear', true, 'Албания', 'Albania', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['XK', 'warn', true, 'unclear', true, 'Косово', 'Kosovo', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['SI', 'warn', true, 'allowed', true, 'Словения', 'Slovenia', '', '', false, '', false],
    ['BG', 'warn', true, 'unclear', true, 'Болгария', 'Bulgaria', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['RO', 'warn', true, 'allowed', true, 'Румыния', 'Romania', '', '', false, '', false],
    ['GR', 'warn', true, 'unclear', true, 'Греция', 'Greece', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['HU', 'warn', true, 'allowed', true, 'Венгрия', 'Hungary', '', '', false, '', false],
    ['DE', 'off', true, 'banned', false, 'Германия', 'Germany', 'водителю нельзя: 75 евро и балл', 'drivers may not use it: 75 euros and a point', false, 'de', true],
    ['AT', 'warn', true, 'allowed', true, 'Австрия', 'Austria', '', '', false, '', false],
    ['CH', 'off', true, 'banned', false, 'Швейцария', 'Switzerland', 'запрещено законом, даже в телефоне', 'banned by law, even on a phone', false, 'ch', true],
    ['LI', 'off', true, 'unclear', false, 'Лихтенштейн', 'Liechtenstein', 'как в Швейцарии: считаем запрещённым', 'as in Switzerland: taken as banned', false, 'ch', true],
    ['PL', 'warn', true, 'allowed', true, 'Польша', 'Poland', '', '', false, '', false],
    ['CZ', 'warn', true, 'allowed', true, 'Чехия', 'Czechia', '', '', false, '', false],
    ['SK', 'off', true, 'unclear', false, 'Словакия', 'Slovakia', 'закон неясен — выключено, включается на сервере', 'law unclear: off, can be switched on at your server', false, 'unclear', false],
    ['FR', 'zone', true, 'restricted', true, 'Франция', 'France', 'только зона: точное место нельзя по закону', 'zones only: exact places are banned by law', false, '', true],
    ['BE', 'warn', true, 'allowed', true, 'Бельгия', 'Belgium', '', '', false, '', false],
    ['NL', 'warn', true, 'allowed', true, 'Нидерланды', 'Netherlands', '', '', false, '', false],
    ['LU', 'warn', true, 'allowed', true, 'Люксембург', 'Luxembourg', '', '', false, '', false],
    ['GB', 'warn', true, 'allowed', true, 'Великобритания', 'United Kingdom', '', '', true, '', false],
    ['IE', 'warn', true, 'unclear', true, 'Ирландия', 'Ireland', 'закон неясен, запрета не нашли', 'law unclear, no ban found', true, '', false],
    ['MC', 'zone', true, 'unclear', true, 'Монако', 'Monaco', 'только зона, как во Франции', 'zones only, as in France', false, '', true],
    ['IT', 'warn', true, 'allowed', true, 'Италия', 'Italy', '', '', false, '', false],
    ['ES', 'warn', true, 'allowed', true, 'Испания', 'Spain', '', '', false, '', false],
    ['PT', 'warn', true, 'allowed', true, 'Португалия', 'Portugal', '', '', false, '', false],
    ['MT', 'warn', true, 'unclear', true, 'Мальта', 'Malta', 'закон неясен, запрета не нашли', 'law unclear, no ban found', true, '', false],
    ['CY', 'off', true, 'unclear', false, 'Кипр', 'Cyprus', 'закон неясен — выключено, включается на сервере', 'law unclear: off, can be switched on at your server', true, 'unclear', false],
    ['SM', 'warn', true, 'unclear', true, 'Сан-Марино', 'San Marino', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['AD', 'warn', true, 'allowed', true, 'Андорра', 'Andorra', '', '', false, '', false],
    ['VA', 'warn', true, 'unclear', true, 'Ватикан', 'Vatican City', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['DK', 'warn', true, 'unclear', true, 'Дания', 'Denmark', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['NO', 'warn', false, 'restricted', true, 'Норвегия', 'Norway', 'только стационарные: о мобильных камерах нельзя', 'fixed cameras only: no mobile cameras', false, '', true],
    ['SE', 'warn', true, 'allowed', true, 'Швеция', 'Sweden', '', '', false, '', false],
    ['FI', 'warn', true, 'allowed', true, 'Финляндия', 'Finland', '', '', false, '', false],
    ['IS', 'warn', true, 'unclear', true, 'Исландия', 'Iceland', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['EE', 'warn', true, 'allowed', true, 'Эстония', 'Estonia', '', '', false, '', false],
    ['LV', 'warn', true, 'allowed', true, 'Латвия', 'Latvia', '', '', false, '', false],
    ['LT', 'warn', true, 'allowed', true, 'Литва', 'Lithuania', '', '', false, '', false],
    ['UA', 'warn', true, 'unclear', true, 'Украина', 'Ukraine', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['MD', 'warn', true, 'unclear', true, 'Молдова', 'Moldova', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['BY', 'warn', true, 'unclear', true, 'Беларусь', 'Belarus', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['RU', 'warn', true, 'allowed', true, 'Россия (европейская часть)', 'Russia (European part)', '', '', false, '', false],
    ['TR', 'off', true, 'banned', false, 'Турция (Фракия)', 'Turkey (Thrace)', 'запрещено законом', 'banned by law', false, 'tr', true],
    ['GE', 'warn', true, 'unclear', true, 'Грузия', 'Georgia', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['AM', 'warn', true, 'unclear', true, 'Армения', 'Armenia', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['AZ', 'warn', true, 'unclear', true, 'Азербайджан', 'Azerbaijan', 'закон неясен, запрета не нашли', 'law unclear, no ban found', false, '', false],
    ['KZ', 'off', true, 'unclear', false, 'Казахстан (европейская часть)', 'Kazakhstan (European part)', 'не изучено — выключено', 'not researched: off', false, 'unstudied', false],
    ['FO', 'off', true, 'unclear', false, 'Фарерские острова', 'Faroe Islands', 'не изучено — выключено', 'not researched: off', false, 'unstudied', false],
    ['GI', 'off', true, 'unclear', false, 'Гибралтар', 'Gibraltar', 'не изучено — выключено', 'not researched: off', false, 'unstudied', false],
    ['IM', 'off', true, 'unclear', false, 'Остров Мэн', 'Isle of Man', 'не изучено — выключено', 'not researched: off', true, 'unstudied', false],
    ['JE', 'off', true, 'unclear', false, 'Джерси', 'Jersey', 'не изучено — выключено', 'not researched: off', true, 'unstudied', false],
    ['GG', 'off', true, 'unclear', false, 'Гернси', 'Guernsey', 'не изучено — выключено', 'not researched: off', true, 'unstudied', false],
];

const MODES = ['off', 'zone', 'warn'];          // freer to the right
const TEXT = {
    ru: { off: 'выключено на вашем сервере', banOn: 'включено на вашем сервере, хотя там это запрещено',
        banExact: 'точные места включены на вашем сервере, хотя там это запрещено',
        banMobile: 'мобильные включены на вашем сервере, хотя там это запрещено', on: 'включено на вашем сервере', none: 'камер в базе нет' },
    en: { off: 'switched off at your server', banOn: 'on at your server, though it is banned there',
        banExact: 'exact places on at your server, though that is banned there',
        banMobile: 'mobile cameras on at your server, though that is banned there', on: 'switched on at your server', none: 'no cameras in the base' },
};

const BY = Object.create(null);
ROWS.forEach((r) => {
    BY[r[0]] = Object.freeze({ cc: r[0], mode: r[1], mobile: r[2], legal: r[3], fetch: r[4], ru: r[5], en: r[6], whyRu: r[7], whyEn: r[8], lht: r[9], grp: r[10], ban: r[11] });
});

/** The row of cc as an object (see the top), or null. */
function byCc(cc) {
    return typeof cc === 'string' && Object.prototype.hasOwnProperty.call(BY, cc) ? BY[cc] : null;
}

/** The page's line for cc by the mode in force (see the top): { name, text, warn } or null for an unknown cc. */
function line(cc, modeInForce, lang, mobileInForce, rows) {
    const r = byCc(cc);
    if (!r) return null;
    const en = lang === 'en';
    const T = en ? TEXT.en : TEXT.ru;
    const name = en ? r.en : r.ru;
    const mode = MODES.indexOf(modeInForce) >= 0 ? modeInForce : r.mode;
    const mobile = typeof mobileInForce === 'boolean' ? mobileInForce : r.mobile;
    const was = MODES.indexOf(r.mode), now = MODES.indexOf(mode);
    const out = (text, warn) => ({ name, text, warn: !!warn });
    if (mode === 'off' && r.mode !== 'off') return out(T.off);
    if (r.ban) {
        if (r.mode === 'off' && now > was) return out(T.banOn, true);
        if (r.mode === 'zone' && mode === 'warn') return out(T.banExact, true);
        if (!r.mobile && mobile && mode !== 'off') return out(T.banMobile, true);
    }
    if (now > was || (!r.mobile && mobile && mode !== 'off')) return out(T.on);
    const why = en ? r.whyEn : r.whyRu;
    if (now === was && why) return out(why);
    if (mode === 'warn' && rows === 0) return out(T.none);
    return out(now === was ? why : '');
}

/**
 * Where the law forbids them outright: a rough shape well inside each border (10 km and more), [lat, lon] by hand from the map. Near a border, and
 * anywhere else, nothing is said: a camera then is warned of, or not, by the rows of the pack as ever.
 */
const BANNED = {
    DE: [[54.6, 9.2], [54.1, 12.0], [53.9, 13.5], [53.2, 14.0], [52.4, 14.2], [51.4, 14.6], [51.25, 14.5], [50.95, 13.5], [50.65, 12.7], [50.45, 11.9], [49.9, 11.9], [49.3, 12.4], [48.9, 13.0],
        [48.5, 12.8], [48.1, 12.4], [47.9, 11.9], [47.8, 10.5], [47.8, 9.9], [48.0, 8.9], [48.0, 8.0], [48.6, 8.1], [49.2, 8.5], [49.45, 7.4], [49.65, 6.9], [50.3, 6.6], [50.9, 6.4],
        [51.6, 6.6], [52.0, 7.1], [52.6, 7.4], [53.3, 7.5]],
    CH: [[47.3, 7.7], [47.4, 8.6], [47.35, 9.2], [46.95, 9.25], [46.75, 9.85], [46.6, 9.5], [46.7, 8.6], [46.55, 8.3], [46.35, 7.6], [46.3, 7.2], [46.5, 6.75], [46.75, 6.75], [47.0, 7.05], [47.15, 7.3]],
    TR: [[41.6, 27.2], [41.45, 28.0], [41.2, 28.8], [41.05, 28.6], [41.0, 27.5], [40.95, 26.75], [41.4, 26.9]],
};
/** The country of BANNED the point is in, or null. */
function bannedAt(lat, lon) {
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;
    return Object.keys(BANNED).find((cc) => {
        const p = BANNED[cc];
        let inside = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
            if ((p[i][0] > lat) !== (p[j][0] > lat) && lon < (p[j][1] - p[i][1]) * (lat - p[i][0]) / (p[j][0] - p[i][0]) + p[i][1]) inside = !inside;
        }
        return inside;
    }) || null;
}

module.exports = { ROWS, byCc, line, bannedAt };
