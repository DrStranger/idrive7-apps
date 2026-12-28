'use strict';
/**
 * What an own dashboard is made of (docs/DASH_FORMAT.md): the elements and their settings, the palette, the map windows, the
 * icons and the limits. The checker (check.js), the compiler (compile.js) and the editor's inspector read these tables, so a setting is
 * described once: { kind, name (Russian), min, max, step, options, def, required }.
 *
 *   kind   int, number, text (max: characters), bool, color ("#RRGGBB", "#RRGGBBAA" or "@role"), enum (options [{ id, name }]),
 *          source (options: the ids that have a scale), font ({ face, px }), zones (up to max of { from, color }), pos (x, y, w, h: whole px)
 *   def    what stands when the key is left out; for a required one: what a new element starts with
 *
 * Pure. Plain ES2017 (the car's Node 8).
 */
const S = require('./sources');
const F = require('./faces');
const P = require('./place');
const R = require('./rim');

const LIMITS = {
    elements: 64, texts: 48, groups: 8, name: 24, text: 80, bytes: 65536, edit: 4096, thumb: 49152,
    layers: 28, connLayers: 8,          // hud.js LAYER_BUDGET; connections 0..2 for the dashboard, 3 for the warning's plate
    area: 1.7,                          // shaded area in panels: the heaviest built-in theme (Rally) has 1.69
    shader: 6800,                       // tokens x loops x share of the panel: M view had 6,825 up to 0.45.0, 8,306 took a cluster down
    moving: 14,                         // shader layers that change while driving
    pixels: 9 * 1048576,                // the renderer's 16 MiB are for all apps
    fonts: 8,                           // face and size pairs
    flow: 1700,                         // KB of new pictures of numbers a second in the busiest five seconds (cost.js FLOW): Track sends 1,600 and drives
};

/** The features beyond the base of v1 that a file names in "need", so an app that has them not says "a newer version", not "broken". */
const NEEDS = ['arc', 'rim'];

const PALETTE = {
    fg: { name: 'Основной', required: true, def: '#F4F7FC' },
    dim: { name: 'Приглушённый', required: true, def: '#96AACD' },
    accent: { name: 'Акцент', required: true, def: '#3CD7FF' },
    track: { name: 'Погашенное', required: true, def: '#28303C' },
    line: { name: 'Линии', required: false, def: '#465064' },
    cold: { name: 'Холодное', required: false, def: '#5AB4FF' },
    warm: { name: 'Тёплое', required: false, def: '#FFC21A' },
};
const HOT = '#FF2A2A';                  // "@hot": the same in every dashboard, a file cannot change it
const ROLES = Object.keys(PALETTE).map((id) => ({ id, name: PALETTE[id].name })).concat([{ id: 'hot', name: 'Красный' }]);

/** Map windows: w, h on the cluster, part: what of the phone's 1088x480 picture shows in it. */
const SHAPES = [
    { id: 'full', name: 'Во весь экран', w: 1920, h: 648, part: [0, 74, 1088, 367] },
    { id: 'wide', name: 'Широкая', w: 1632, h: 486, part: [0, 107, 1088, 324] },
    { id: 'mid', name: 'Средняя', w: 1088, h: 470, part: [0, 10, 1088, 470] },
    { id: 'half', name: 'Половина', w: 760, h: 470, part: [164, 10, 760, 470] },
    { id: 'low', name: 'Низкая', w: 680, h: 288, part: [111, 75, 866, 367] },
];

/** shared/icons.js's drawings. */
const ICON_NAMES = {
    gauge: 'Прибор', shock: 'Амортизатор', wheel: 'Руль', cog: 'Шестерня', stack: 'Программа', therm: 'Термометр', fuel: 'Бензоколонка',
    tyre: 'Колесо', oilcan: 'Маслёнка',
};
const ICONS = Object.keys(ICON_NAMES);

const ID = /^[a-z][a-z0-9_]{0,23}$/;
const DASH_ID = /^(u_[a-z0-9]{6}|b_[a-z0-9_]{1,22})$/;

const pos = (w, h, o) => {
    const k = Object.assign({ minW: 4, minH: 4, maxW: P.SIZE[0], maxH: P.FIELD_H }, o);
    return {
        x: { kind: 'pos', name: 'Слева', min: 0, max: P.SIZE[0], step: 10, def: Math.round((P.SIZE[0] - w) / 20) * 10, required: true },
        y: { kind: 'pos', name: 'Сверху', min: 0, max: P.FIELD_H, step: 10, def: 280, required: true },
        w: { kind: 'pos', name: 'Ширина', min: k.minW, max: k.maxW, step: 10, def: w, required: true },
        h: { kind: 'pos', name: 'Высота', min: k.minH, max: k.maxH, step: 10, def: h, required: true },
    };
};
const color = (name, def) => ({ kind: 'color', name, def });
const int = (name, min, max, def, o) => Object.assign({ kind: 'int', name, min, max, step: 1, def }, o);
const bool = (name, def) => ({ kind: 'bool', name, def });
const pick = (name, options, def, o) => Object.assign({ kind: 'enum', name, options, def }, o);
const SCALES = S.SOURCES.filter((s) => s.signal && s.max > s.min).map((s) => ({ id: s.id, name: s.name }));
const scale = () => ({
    src: { kind: 'source', name: 'Что показывает', options: SCALES, def: 'rpm', required: true },
    min: { kind: 'number', name: 'От', min: -50, max: 9000, step: 1, def: 0, required: true },
    max: { kind: 'number', name: 'До', min: -50, max: 9000, step: 1, def: 7000, required: true },
});
const PEAK = int('Держать максимум, мс', 0, 10000, 0, { step: 500 });

const ELEMENTS = {
    text: {
        name: 'Надпись', need: null,
        keys: Object.assign({
            text: { kind: 'text', name: 'Что написано', max: LIMITS.text, def: 'Текст', required: true },
            font: { kind: 'font', name: 'Шрифт', min: F.PX_MIN, max: F.PX_MAX, step: 1, options: F.FACES.map((f) => ({ id: f.id, name: f.name })), def: { face: 'text', px: 38 }, required: true },
            color: color('Цвет', '@fg'),
            align: pick('Выравнивание', [{ id: 'left', name: 'Слева' }, { id: 'center', name: 'По центру' }, { id: 'right', name: 'Справа' }], 'left'),
            spacing: int('Между буквами, px', 0, 12, 0),
            fit: pick('Если не помещается', [{ id: 'none', name: 'Обрезать' }, { id: 'ellipsis', name: 'Многоточие' }], 'none'),
            shift: pick('Когда пора переключить', [{ id: 'none', name: 'Не меняется' }, { id: 'red', name: 'Краснеет' }], 'none'),
        }, pos(300, 50)),
    },
    bar: {
        name: 'Полоса', need: null,
        keys: Object.assign(scale(), {
            dir: pick('Растёт', [{ id: 'right', name: 'Вправо' }, { id: 'up', name: 'Вверх' }], 'right'),
            segments: int('Делений', 1, 120, 40),
            gap: int('Между делениями, px', 0, 20, 4),
            color: color('Цвет', '@fg'),
            track: color('Погашенные деления', '@track'),
            zones: { kind: 'zones', name: 'Другой цвет с', max: 2, def: [] },
            peak: PEAK,
        }, pos(600, 24)),
    },
    arc: {
        name: 'Дуга', need: 'arc',
        keys: Object.assign(scale(), {
            start: int('Начало, градусов от верха', -360, 360, 225, { step: 5, required: true }),
            sweep: int('Длина, градусов', 10, 360, 270, { step: 5, required: true }),
            band: int('Толщина, px', 2, 80, 16, { required: true }),
            color: color('Цвет', '@accent'),
            peak: PEAK,
        }, pos(300, 300, { minW: 40, minH: 40 })),
    },
    lights: {
        name: 'Лампы переключения', need: null,
        keys: Object.assign({
            count: int('Сколько ламп', 4, 16, 12),
            from: int('Первая загорается с, об/мин', 500, 8000, 3000, { step: 100 }),
            round: bool('Круглые', false),
            idle: bool('Видны погашенными', true),
        }, pos(700, 30, { minW: 80, minH: 6, maxH: 120 })),
    },
    gball: {
        name: 'Шар перегрузок', need: null,
        keys: Object.assign({ color: color('Шар', '@fg'), line: color('Круги', '@dim') }, pos(260, 260, { minW: 80, minH: 80 })),
    },
    shape: {
        name: 'Плашка', need: null,
        keys: Object.assign({
            fill: color('Заливка', undefined),
            line: color('Рамка', undefined),
            border: int('Толщина рамки, px', 1, 24, 2),
            radius: int('Скругление, px', 0, 330, 0, { step: 2 }),
        }, pos(400, 200, { minW: 1, minH: 1 })),
    },
    icon: {
        name: 'Значок', need: null,
        keys: Object.assign({
            icon: pick('Рисунок', ICONS.map((id) => ({ id, name: ICON_NAMES[id] })), 'therm', { required: true }),
            color: color('Цвет', '@dim'),
        }, pos(40, 40, { minW: 8, minH: 8, maxW: 400, maxH: 400 })),
    },
    turn: {
        name: 'Ближайший поворот', need: null,
        keys: Object.assign({
            brief: bool('Без названия улицы', false),
            plate: bool('На тёмной плашке', false),
            color: color('Цвет', '@fg'),
        }, pos(400, 152, { minW: 100, minH: 38, maxW: 800, maxH: 304 })),
    },
    map: {
        name: 'Карта', need: null,
        keys: Object.assign({
            shape: pick('Форма', SHAPES.map((s) => ({ id: s.id, name: s.name })), 'mid', { required: true }),
            radius: int('Скругление, px', 0, 120, 28, { step: 2 }),
        }, (() => { const p = pos(1088, 470); p.x.def = 416; p.y.def = 100; return { x: p.x, y: p.y }; })()),
    },
    rim: {
        name: 'Карта в рамке со шкалами', need: 'rim',
        keys: {
            color: color('Линия и деления', '@fg'),
            glow: color('Свечение и стрелки', '@accent'),
            numbers: color('Цифры', '@fg'),
            speed: pick('Скорость до', Object.keys(R.SPEEDS).map((v) => ({ id: Number(v), name: v + ' км/ч' })), 260),
            rpm: pick('Обороты до', R.RPMS.map((v) => ({ id: v, name: String(v) })), 7000),
            gauges: bool('Топливо и масло по углам', true),
            map: bool('Карта внутри', true),
        },
    },
};
/** The keys every element may have besides its own. */
const COMMON = { id: 'Название в списке', type: 'Вид', group: 'Группа', when: 'Когда видно' };
const SHAPE_BY_ID = Object.create(null);
SHAPES.forEach((s) => { SHAPE_BY_ID[s.id] = s; });

module.exports = { LIMITS, NEEDS, PALETTE, HOT, ROLES, SHAPES, SHAPE_BY_ID, ICONS, ICON_NAMES, ELEMENTS, COMMON, ID, DASH_ID };
