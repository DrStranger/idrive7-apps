'use strict';
/**
 * What an own dashboard can show (docs/DASH_FORMAT.md, "Sources" and "Conditions"): one table for the car, the server and
 * the editor. The numbers of a file (a bar's "min", "max", its "zones") are always in "unit", whatever units the driver has
 * chosen, so a file never changes its meaning with a setting; a text follows the driver's units (the engine's tokens do).
 *
 *   id        the name in a file: "{speed}" in a text, "src": "rpm" in a bar
 *   unit      the unit of a file's numbers ('' : none), unitName the same for a person
 *   decimals  of the number on the cluster (metric)
 *   min, max  what a scale of it may span (0, 0: it is no number)
 *   token     the engine's token (shared/hud.js _token)
 *   signal    the engine's number for a scale (hud.js _raw), or null: it can stand in a text only
 *   scale     a file's number times this is the engine's (the tank is 0..1 there, per cent here); 1 when left out
 *   unitText  what "{id.unit}" becomes: an engine token in braces, or plain letters; null: no unit
 *   letters   every character it can put on the cluster (tools/dash_check.js reads them off the engine)
 *   wide      its widest usual value, to tell whether a field is wide enough (null: any length, a song's title)
 *   unitWide  the same for the unit
 *
 * Pure: no files, no clock. Plain ES2017 (the car's Node 8).
 */
const DIGITS = '0123456789', CAPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', SMALL = 'abcdefghijklmnopqrstuvwxyz';
const NUM = '-' + DIGITS;

const SOURCES = [
    { id: 'speed', name: 'Скорость', unit: 'km/h', unitName: 'км/ч', decimals: 0, min: 0, max: 330, token: 'speed', signal: 'speed', unitText: '{{u:speedLc}}', letters: NUM, wide: '888', unitWide: 'km/h' },
    { id: 'rpm', name: 'Обороты', unit: '1/min', unitName: 'об/мин', decimals: 0, min: 0, max: 9000, token: 'rpm', signal: 'rpm', unitText: '1/min', letters: NUM, wide: '8888', unitWide: '1/min' },
    { id: 'gear', name: 'Передача', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'gear', signal: null, unitText: null, letters: NUM + 'DMNPRS', wide: 'M8', unitWide: '' },
    { id: 'mode', name: 'Режим езды', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'modeS', signal: null, unitText: null, letters: ' +ACDEFIMNOPRSTV', wide: 'COMFORT IND', unitWide: '' },
    { id: 'oil', name: 'Температура масла', unit: '°C', unitName: '°C', decimals: 0, min: -40, max: 180, token: 'oil', signal: 'oil', unitText: '{{u:temp}}', letters: NUM, wide: '888', unitWide: '°C' },
    { id: 'coolant', name: 'Температура двигателя', unit: '°C', unitName: '°C', decimals: 0, min: -40, max: 150, token: 'coolant', signal: 'coolant', unitText: '{{u:temp}}', letters: NUM, wide: '888', unitWide: '°C' },
    { id: 'boost', name: 'Наддув', unit: 'bar', unitName: 'бар', decimals: 2, min: -1, max: 3, token: 'boost', signal: 'boost', unitText: '{{u:boostLc}}', letters: '.' + NUM, wide: '-0.88', unitWide: 'bar' },
    { id: 'fuel', name: 'Топливо в баке', unit: '%', unitName: '%', decimals: 0, min: 0, max: 100, token: 'fuelPct', signal: 'fuel', scale: 0.01, unitText: '%', letters: NUM, wide: '100', unitWide: '%' },
    { id: 'range', name: 'Запас хода', unit: 'km', unitName: 'км', decimals: 0, min: 0, max: 1500, token: 'range', signal: 'range', unitText: '{{u:distLc}}', letters: NUM, wide: '888', unitWide: 'km' },
    { id: 'outside', name: 'Температура за бортом', unit: '°C', unitName: '°C', decimals: 0, min: -50, max: 60, token: 'ambientN', signal: 'ambient', unitText: '{{u:temp}}', letters: NUM, wide: '-88', unitWide: '°C' },
    { id: 'time', name: 'Время', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'time', signal: null, unitText: null, letters: '-:' + DIGITS, wide: '88:88', unitWide: '' },
    { id: 'ampm', name: 'AM или PM', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'ampm', signal: null, unitText: null, letters: 'AMP', wide: 'PM', unitWide: '' },
    { id: 'tripDist', name: 'Поездка: путь', unit: 'km', unitName: 'км', decimals: 1, min: 0, max: 0, token: 'tripKm', signal: null, unitText: '{{u:distLc}}', letters: '.' + DIGITS, wide: '88.8', unitWide: 'km' },
    { id: 'tripTime', name: 'Поездка: время', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'tripTime', signal: null, unitText: null, letters: ':' + DIGITS, wide: '8:88', unitWide: '' },
    { id: 'tripSpeed', name: 'Поездка: средняя скорость', unit: 'km/h', unitName: 'км/ч', decimals: 0, min: 0, max: 0, token: 'avgSpeed', signal: null, unitText: '{{u:speedLc}}', letters: NUM, wide: '888', unitWide: 'km/h' },
    { id: 'title', name: 'Музыка: песня', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'mediaTitle', signal: null, unitText: null, letters: ' ' + DIGITS + CAPS + SMALL, wide: null, unitWide: '' },
    { id: 'artist', name: 'Музыка: исполнитель', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'mediaArtist', signal: null, unitText: null, letters: ' ' + DIGITS + CAPS + SMALL, wide: null, unitWide: '' },
    { id: 'badge', name: 'Модель машины', unit: '', unitName: '', decimals: 0, min: 0, max: 0, token: 'badge', signal: null, unitText: null, letters: ' ' + DIGITS + CAPS + 'eirvt', wide: 'BMW i4 eDrive40', unitWide: '' },
];
/** The characters a unit token can put on the cluster, in either units. */
const UNIT_LETTERS = { '{{u:speedLc}}': '/hkmp', '{{u:temp}}': 'CF°', '{{u:boostLc}}': 'abiprs', '{{u:distLc}}': 'ikm' };

/** Drive modes: every state of the car is exactly one of them (hud.js _modeKey). */
const MODES = [
    { id: 'comfort', name: 'COMFORT' }, { id: 'comfortplus', name: 'COMFORT+' }, { id: 'adaptive', name: 'ADAPTIVE' },
    { id: 'sport', name: 'SPORT' }, { id: 'sportplus', name: 'SPORT+' }, { id: 'individual', name: 'INDIVIDUAL' },
    { id: 'eco', name: 'ECO PRO' }, { id: 'ecoplus', name: 'ECO PRO+' },
];
/** What else a condition can ask, and the engine's own word for it ("showWhen"), and for its opposite. */
const IS = [
    { id: 'map', name: 'Карта показывается', when: 'mapUp', not: 'mapWait' },          // mapWait: longer than a redraw of it takes
    { id: 'media', name: 'Играет музыка', when: 'media', not: '!media' },
    { id: 'cold', name: 'Двигатель холодный', when: 'cold', not: '!cold' },
    { id: 'fullLoad', name: 'Полный газ', when: 'fullLoad', not: '!fullLoad' },
    { id: 'alert', name: 'Есть предупреждение', when: 'alertUp', not: '!alertUp' },
    { id: 'run', name: 'Показан замер разгона', when: 'runCard', not: '!runCard' },
];

const index = (list) => { const o = Object.create(null); list.forEach((x) => { o[x.id] = x; }); return o; };
const BY_ID = index(SOURCES), MODE_BY_ID = index(MODES), IS_BY_ID = index(IS);

module.exports = { SOURCES, MODES, IS, BY_ID, MODE_BY_ID, IS_BY_ID, UNIT_LETTERS };
