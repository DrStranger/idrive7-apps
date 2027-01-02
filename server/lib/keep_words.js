'use strict';
/**
 * keep_words.js - what a file is called where the owner reads of it (keep_web.js, the page «Данные»): what it holds, in his words, never a path.
 *
 *   titleOf(rel, when)   rel: a path under RECV_DATA, one in unread/ too; when(car, trip) -> the trip's day as a text, or null: not known
 *                        -> 'поездка 12.10.2026, 18:42 (машина my-car)'; a file that nobody knows: 'файл «name»'
 *   titles(list, when)   the same of many, each once: a trip of thirty broken minutes is one line
 */
const Map1 = require('./keep_map');
const OLDER = /^(.+)\.(\d{4})(?:-\d{1,2})?\.json$/;

const CARS = { wheels: 'смены колёс', prices: 'цены топлива', index: 'список отчётов о поездках', health: 'история поездок для шин и топлива', tyres: 'давление в шинах', records: 'рекорды', state: 'состояние машины' };
const FIXED = {
    'papers/index.json': 'список документов', 'papers/marks.json': 'отметки о работах', 'papers/cards.json': 'карточка машины', 'papers/uploads.json': 'список отправленных с телефона документов', 'papers/me.json': 'настройки общения', 'papers/up_by.json': 'список отправленных с телефона документов', 'password_set.json': 'дата последнего пароля',
    'reports/prices_seen.json': 'счётчик цен топлива', 'reports/bmw_faults.json': 'ошибки машины по данным BMW', 'cams/in/settings.json': 'настройки камер', 'cams/in/manual.json': 'ваши камеры', 'cams/in/marks.json': 'отметки о камерах',
    'tg/out/papers.json': 'список фото из Telegram, которые ждали чтения', 'tg/out/prices.json': 'ответы о ценах из Telegram',
    'mine.json': 'список ваших машин', 'keys.json': 'подключения машин и телефонов', 'phones.json': 'подключения телефонов', 'settings.json': 'настройки сервера', 'MANIFEST.json': 'список файлов архива'
};
const FOLDER = { cars: 'поездки и журналы', papers: 'документы', reports: 'отчёты и рекорды', racebox: 'файлы RaceBox', dash: 'приборы', faults: 'ошибки машины', cams: 'камеры', tiles: 'карта', unread: 'отложенные файлы', tg: 'обмен с Telegram', cardata: 'обмен с BMW', keep: 'служебная папка', tmp: 'временные файлы' };
const clean = (s) => String(s).replace(/[^\x20-\x7e\u0400-\u04ff]/g, '?').slice(0, 100);

function titleOf(path, when) {
    const s = String(path), rel = (Map1.inner(s) || s).replace(/\/$/, ''), bare = rel.replace(/\.(bad\d*|broken\d*)$|\.broken-\d+$/, ''), of = (car) => (car === '_' ? '' : ' (машина ' + car + ')');
    const trip = (car, id) => { const t = when ? when(car, id) : null; return (t ? 'поездка ' + t : 'поездка ' + id) + of(car); };
    if (Object.prototype.hasOwnProperty.call(FIXED, bare)) return FIXED[bare];
    const y = OLDER.exec(bare);
    if (y) return titleOf(y[1] + '.json') + ', ' + y[2] + ' год';
    let m = /^cars\/([a-z0-9-]+)\/trips\/([A-Za-z0-9-]+)(\/|$)/.exec(bare);
    if (m) return trip(m[1], m[2]);
    if ((m = /^cars\/([a-z0-9-]+)\/logs(\/|$)/.exec(bare))) return 'журнал машины ' + m[1];
    if (/^papers\/files(\/|$)/.test(bare)) return 'фотография документа';
    if (/^papers\/unread(\/|$)/.test(bare)) return 'документ, который не удалось прочитать';
    if ((m = /^reports\/([a-z0-9-]+)\/([A-Za-z0-9-]+)\.json$/.exec(bare))) return Object.prototype.hasOwnProperty.call(CARS, m[2]) ? CARS[m[2]] + of(m[1]) : 'отчёт: ' + trip(m[1], m[2]);
    if ((m = /^racebox\/([a-z0-9-]+)\/rb(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/.exec(bare))) return 'файл RaceBox от ' + m[4] + '.' + m[3] + '.' + m[2] + ', ' + m[5] + ':' + m[6] + of(m[1]);
    if ((m = /^dash\/([a-z0-9_-]+)\//.exec(bare))) return 'приборы' + of(m[1]);
    if ((m = /^faults\/([a-z0-9-]+)\.json$/.exec(bare))) return 'ошибки машины ' + m[1];
    if ((m = /^cars\/([a-z0-9-]+)$/.exec(bare))) return 'поездки и журналы машины ' + m[1];
    if ((m = /^cars\/([a-z0-9-]+)\/trips$/.exec(bare))) return 'поездки машины ' + m[1];
    if ((m = /^([a-z]+)(\/|$)/.exec(bare)) && !/\.[A-Za-z0-9]+$/.test(bare) && Object.prototype.hasOwnProperty.call(FOLDER, m[1])) return FOLDER[m[1]];
    return 'файл «' + clean(bare.split('/').pop()) + '»';
}
const titles = (list, when) => Array.from(new Set(list.map((x) => titleOf(x, when))));

module.exports = { titleOf, titles };
