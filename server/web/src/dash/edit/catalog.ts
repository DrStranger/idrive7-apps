// What can be added, by words, and the ready colours. An entry with several ways to show the same thing offers them in a small menu.
import dash, { type Element } from 'car:dash';
import { H, PLATE, W, boxOf, freeId, patch, setDoc, val, visible, type Draft } from './doc';
import { fix } from './fix';
import { freePlace, overMap } from './geometry';

type Raw = Element;
export interface Way {
  name: string;
  /** Elements as they stand to each other, from 0, 0. `w`, `h` of the whole; the place is found when it is added. */
  make: Raw[];
  /** The map in its frame or a window: it has a place of its own. */
  at?: [number, number];
}
export interface Addition { id: string; name: string; ways: Way[] }

const text = (id: string, t: string, face: string, px: number, x: number, y: number, w: number, h: number, more?: object): Raw =>
  ({ id, type: 'text', x, y, w, h, text: t, font: { face, px }, ...more });
const DIM = { color: '@dim' }, MID = { align: 'center' };
/** A large number with its small unit under it. */
const figure = (name: string, src: string, unit = true, w = 170, id = src): Way => ({
  name, make: [text(id, '{' + src + '}', 'calm', 62, 0, 0, w, 60, MID), ...(unit ? [text(id + '_u', '{' + src + '.unit}', 'label', 24, 0, 62, w, 30, { ...MID, ...DIM })] : [])],
});
const bar = (name: string, src: string, min: number, max: number, zones: [number, string][], up = false, more?: object): Way => ({
  name, make: [{ id: src + '_bar', type: 'bar', src, min, max, x: 0, y: 0, ...(up ? { w: 40, h: 260, dir: 'up', segments: 20 } : { w: 360, h: 16, segments: 30, gap: 3 }), zones: zones.map(([from, color]) => ({ from, color })), ...more }],
});
const HOT = '@hot', REVS: [number, string][] = [[5500, '@accent'], [6200, HOT]];

export const ADD: Addition[] = [
  { id: 'speed', name: 'Скорость', ways: [
    { name: 'Крупно', make: [text('speed', '{speed}', 'calm', 260, 0, 0, 540, 200, MID)] },
    { name: 'Жирным', make: [text('speed', '{speed}', 'cond', 220, 0, 0, 400, 170, MID)] },
    { name: 'Как на табло', make: [text('speed', '{speed}', 'seg', 170, 0, 0, 430, 180, { align: 'right' })] },
    { name: 'Единица: km/h', make: [text('speed_u', '{speed.unit}', 'label', 34, 0, 0, 200, 40, { ...MID, ...DIM })] },
  ] },
  { id: 'rpm', name: 'Обороты', ways: [
    bar('Полосой', 'rpm', 0, 7000, REVS, false, { w: 900, h: 30, segments: 60, color: '@fg' }),
    { name: 'Числом', make: [text('rpm', '{rpm}', 'calm', 62, 0, 0, 200, 60, MID)] },
    { name: 'Лампы переключения', make: [{ id: 'lights', type: 'lights', x: 0, y: 0, w: 640, h: 30, count: 12, from: 4500 }] },
  ] },
  { id: 'gear', name: 'Передача', ways: [
    { name: 'Крупно', make: [text('gear', '{gear}', 'calmgear', 110, 0, 0, 200, 90, { ...MID, shift: 'red' })] },
    { name: 'Очень крупно', make: [text('gear', '{gear}', 'condgear', 260, 0, 0, 340, 200, { ...MID, shift: 'red' })] },
    { name: 'Режим езды', make: [text('mode', '{mode}', 'label', 24, 0, 0, 240, 32, { ...MID, ...DIM, spacing: 2 })] },
  ] },
  { id: 'temp', name: 'Температура', ways: [
    figure('Масло, числом', 'oil'), bar('Масло, полосой', 'oil', 40, 150, [[80, '@fg'], [130, HOT]], false, { color: '@cold' }), bar('Масло, столбиком', 'oil', 40, 150, [[80, '@fg'], [130, HOT]], true, { color: '@cold' }),
    figure('Двигатель, числом', 'coolant'), bar('Двигатель, полосой', 'coolant', 40, 130, [[70, '@fg'], [115, HOT]], false, { color: '@cold' }),
    figure('За бортом', 'outside'),
  ] },
  { id: 'boost', name: 'Наддув', ways: [
    figure('Числом', 'boost', true, 210), bar('Полосой', 'boost', 0, 1.6, [[0.8, '@accent'], [1.4, HOT]], false, { peak: 3000 }), bar('Столбиком', 'boost', 0, 1.6, [[0.8, '@accent'], [1.4, HOT]], true, { peak: 3000 }),
  ] },
  { id: 'gball', name: 'Шар перегрузок', ways: [{ name: 'Шар перегрузок', make: [{ id: 'ball', type: 'gball', x: 0, y: 0, w: 260, h: 260, color: '@accent' }] }] },
  { id: 'map', name: 'Карта', ways: [
    { name: 'В рамке со шкалами', at: [0, 0], make: [{ id: 'rim', type: 'rim', color: '@accent' }] },
    ...dash.SHAPES.map((s): Way => ({ name: s.name, at: [Math.round((W - s.w) / 20) * 10, s.id === 'full' ? 12 : s.id === 'low' ? 160 : 100], make: [{ id: 'map', type: 'map', x: 0, y: 0, shape: s.id, radius: s.id === 'full' ? 0 : 28 }] })),
  ] },
  { id: 'trip', name: 'Поездка', ways: [
    { name: 'Путь и время', make: [text('trip', '{tripDist} {tripDist.unit} · {tripTime}', 'text', 38, 0, 0, 360, 50, MID)] },
    figure('Путь', 'tripDist', true, 200, 'way'), { name: 'Время в пути', make: [text('way_time', '{tripTime}', 'calm', 62, 0, 0, 190, 60, MID)] }, figure('Средняя скорость', 'tripSpeed', true, 170, 'average'),
    figure('Запас хода', 'range', true, 190), figure('Топливо, числом', 'fuel'), bar('Топливо, полосой', 'fuel', 0, 100, [[15, '@fg']], false, { color: HOT }),
  ] },
  { id: 'media', name: 'Музыка', ways: [
    { name: 'Песня и исполнитель', make: [
      text('song', '{title}', 'text', 38, 0, 0, 460, 50, { fit: 'ellipsis', when: [{ is: 'media' }] }), text('artist', '{artist}', 'text', 26, 0, 52, 460, 36, { ...DIM, fit: 'ellipsis', when: [{ is: 'media' }] })] },
    { name: 'Только песня', make: [text('song', '{title}', 'text', 38, 0, 0, 460, 50, { fit: 'ellipsis', when: [{ is: 'media' }] })] },
  ] },
  { id: 'turn', name: 'Поворот', ways: [{ name: 'Ближайший поворот', make: [{ id: 'turn', type: 'turn', x: 0, y: 0, w: 300, h: 114, plate: true, when: [{ is: 'map' }] }] }] },
  { id: 'text', name: 'Текст', ways: [
    { name: 'Своя надпись', make: [text('label', 'Текст', 'text', 38, 0, 0, 260, 50, MID)] },
    { name: 'Часы', make: [text('time', '{time}', 'calm', 62, 0, 0, 200, 60, MID)] },
    { name: 'Модель машины', make: [text('badge', '{badge}', 'label', 30, 0, 0, 340, 38, { ...MID, ...DIM })] },
  ] },
  { id: 'shape', name: 'Плашка', ways: [
    { name: 'Тёмная плашка', make: [{ id: 'plate', type: 'shape', x: 0, y: 0, w: 360, h: 200, fill: '#000000B8', line: '@line', radius: 18 }] },
    { name: 'Рамка', make: [{ id: 'frame', type: 'shape', x: 0, y: 0, w: 360, h: 200, line: '@line', radius: 18 }] },
    { name: 'Линия', make: [{ id: 'line', type: 'shape', x: 0, y: 0, w: 600, h: 2, fill: '@line' }] },
  ] },
  { id: 'icon', name: 'Значок', ways: dash.ICONS.map((id): Way => ({ name: dash.ICON_NAMES[id]!, make: [{ id: 'icon', type: 'icon', x: 0, y: 0, w: 44, h: 44, icon: id }] })) },
];

/**
 * One of them on the canvas, near the middle where nothing is yet. A dark plate goes below the rest, above the map; over a map a text gets a
 * plate of its own, for a bright one eats it. -> the draft and what to select, or why not.
 */
export function add(d: Draft, way: Way): { draft: Draft; ids: string[] } | { why: string; ids?: string[] } {
  const isMap = way.make[0]!.type === 'map' || way.make[0]!.type === 'rim';
  let base = d;
  if (isMap) {
    // the map is there once: another choice takes its place, at the very bottom of the list
    base = { ...setDoc(d, { elements: d.doc.elements.filter((e) => e.type !== 'map' && e.type !== 'rim') }), off: d.off.filter((id) => d.doc.elements.some((e) => e.id === id && e.type !== 'map' && e.type !== 'rim')) };
  }
  const boxes = way.make.map((e) => boxOf(e as Element)), w = Math.max(...boxes.map((b) => b.x + b.w)), h = Math.max(...boxes.map((b) => b.y + b.h));
  const at = way.at ? { x: way.at[0], y: way.at[1] } : freePlace(base, w, h);
  const doc = { ...base.doc, elements: [...base.doc.elements] }, ids: string[] = [], made: Element[] = [];
  const put = (raw: Raw) => { const e = { ...(JSON.parse(JSON.stringify(raw)) as Element), id: freeId({ ...doc, elements: [...doc.elements, ...made] }, raw.id) }; if (e.type !== 'rim') { e.x = at.x + (raw.x || 0); e.y = at.y + (raw.y || 0); } made.push(e); ids.push(e.id); };
  if (way.make.some((e) => e.type === 'text') && overMap(doc, { ...at, w, h })) {
    const x = Math.max(0, at.x - 16), y = Math.max(0, at.y - 12);
    made.push({ id: freeId(doc, 'plate'), type: 'shape', x, y, w: Math.min(W - x, w + 32), h: Math.min(dash.PLACES.field - y, h + 24), fill: '#000000B8', radius: 16 });
  }
  way.make.forEach(put);
  const low = isMap ? 0 : way.make[0]!.id === 'plate' ? doc.elements.reduce((n, e, i) => (e.type === 'map' || e.type === 'rim' || (e.type === 'shape' && e.fill) ? i + 1 : n), 0) : doc.elements.length;
  doc.elements.splice(low, 0, ...made);
  let draft: Draft = { ...base, doc };
  // a map put under a bare speed eats it: the plate the checker would ask for comes with it
  if (isMap) {
    const v = dash.check(visible(draft)), t = v.errors.find((x) => x.code === 'speed_pale');
    draft = (t && fix(draft, v, t)) || draft;
  }
  // a second large number may be more than the car's cluster can take in time: a smaller one is what he can have
  const slow = (x: Draft) => dash.check(visible(x)).errors.some((t) => t.code === 'flow'), big = made.find((e) => e.type === 'text');
  if (big && slow(draft) && !slow(base)) {
    const f = big.font as { face: string; px: number };
    for (let px = f.px - 10; px >= 40; px -= 10) { const n = patch(draft, big.id, { font: { face: f.face, px } }); if (!slow(n)) { draft = n; break; } }
  }
  // counted at the end: a plate may have come with it
  if (draft.doc.elements.length > dash.LIMITS.elements!) return { why: 'Не поместится: элементов может быть не больше ' + dash.LIMITS.elements + '. Удалите лишние.' };
  return { draft, ids };
}

/* ---------- colours ---------- */

export interface ColorSet { id: string; name: string; colors: Record<string, string> }
const set = (id: string, name: string, fg: string, dim: string, accent: string, track: string, line: string, cold = '#5AB4FF', warm = '#FFC21A'): ColorSet => ({ id, name, colors: { fg, dim, accent, track, line, cold, warm } });
export const SETS: ColorSet[] = [
  set('ice', 'Лёд', '#F4F7FC', '#96AACD', '#3CD7FF', '#28303C', '#465064'),
  set('white', 'Белый', '#F0F3F8', '#808692', '#F0F3F8', '#2C3038', '#464A52'),
  set('ocean', 'Океан', '#EAF1FF', '#8C9CC4', '#4B83FF', '#1D2A48', '#34466F'),
  set('emerald', 'Изумруд', '#EFFBF5', '#86AD9C', '#2BE39B', '#16332A', '#2B5747'),
  set('lime', 'Лайм', '#F6FAEE', '#9CA88A', '#B6F03A', '#2B331A', '#4C5930'),
  set('amber', 'Янтарь', '#FFF1D6', '#BC9A63', '#FFB224', '#382A12', '#5E4820'),
  set('sunset', 'Закат', '#FFF0E8', '#BD9484', '#FF7D3B', '#3B2219', '#5F3B2C'),
  set('copper', 'Медь', '#F5E9DF', '#A8907E', '#DE9565', '#33261E', '#574232'),
  set('rose', 'Малина', '#FFF0F5', '#BE8FA3', '#FF5C93', '#3A1B28', '#5F3044'),
  set('violet', 'Фиалка', '#F4F0FF', '#A096C4', '#A488FF', '#2A2446', '#473D6E'),
  set('retro', 'Табло', '#FFB224', '#E29C28', '#50FF78', '#4A3412', '#8A6218'),
];

type Rgb = [number, number, number];
export const rgbOf = (hex: string): Rgb => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const alphaOf = (hex: string) => (hex.length === 9 ? parseInt(hex.slice(7), 16) : 255);
const p2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
export const hexOf = ([r, g, b]: Rgb, a = 255) => ('#' + p2(r) + p2(g) + p2(b) + (a >= 255 ? '' : p2(a))).toUpperCase();
export const HEX = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const vivid = (c: Rgb) => { const hi = Math.max(...c), lo = Math.min(...c); return hi > 40 && (hi - lo) / hi > 0.35; };

/** The palette with every role it may have: a role the file leaves out stands at the format's own colour. */
export const paletteOf = (p: Record<string, string>): Record<string, string> => Object.fromEntries(Object.keys(dash.PALETTE).map((k) => [k, p[k] || dash.PALETTE[k]!.def]));
/** What a colour of an element is on the screen: a role or a hex -> a hex. */
export function resolve(c: unknown, palette: Record<string, string>): string {
  if (typeof c !== 'string') return '#00000000';
  if (c[0] !== '@') return HEX.test(c) ? c : '#00000000';
  return c === '@hot' ? dash.HOT : paletteOf(palette)[c.slice(1)] || '#FFFFFF';
}
const COLOR_KEYS = (type: string) => Object.entries(dash.ELEMENTS[type]!.keys).filter(([, k]) => k.kind === 'color').map(([k]) => k);

/**
 * The whole dashboard in other colours. Its roles take the set's; a strong colour an element has of its own takes the new colour of the role it
 * was nearest to and keeps its own transparency, so nothing stays behind in the old hue. Blacks and greys stay.
 */
export function recolor(d: Draft, colors: Record<string, string>): Draft {
  const was = paletteOf(d.doc.palette), roles = ['accent', 'fg', 'dim', 'cold', 'warm', 'line'];
  const swap = (c: unknown): string | null => {
    if (typeof c !== 'string' || !HEX.test(c)) return null;
    const v = rgbOf(c);
    if (!vivid(v)) return null;
    const far = (r: string) => { const q = rgbOf(was[r]!); return vivid(q) || r === 'accent' ? Math.hypot(q[0] - v[0], q[1] - v[1], q[2] - v[2]) : 1e4; };
    const near = roles.reduce((a, b) => (far(b) < far(a) ? b : a));
    return hexOf(rgbOf(colors[near] || was[near]!), alphaOf(c));
  };
  const elements = d.doc.elements.map((e) => {
    const n: Element = { ...e };
    COLOR_KEYS(e.type).forEach((k) => { const c = swap(e[k]); if (c) n[k] = c; });
    if (Array.isArray(e.zones)) n.zones = (e.zones as { from: number; color: string }[]).map((z) => { const c = swap(z.color); return c ? { ...z, color: c } : z; });
    return n;
  });
  return setDoc(d, { palette: { ...colors }, elements });
}
export const isSet = (p: Record<string, string>, colors: Record<string, string>) => { const a = paletteOf(p), b = paletteOf(colors); return Object.keys(b).every((k) => a[k]!.toUpperCase() === b[k]!.toUpperCase()); };

/* ---------- templates ---------- */

/** The order on the page and one line about each: by the id a template has in its file. */
export const TEMPLATE: { id: string; about: string }[] = [
  { id: 'b_map', about: 'Карта на весь экран, скорость и обороты по краям' },
  { id: 'b_route', about: 'Карта во всю ширину, цифры на тёмных плашках' },
  { id: 'b_tour', about: 'Карта рядом с крупной скоростью, поездка и музыка' },
  { id: 'b_minimal', about: 'Крупная скорость и ничего лишнего' },
  { id: 'b_cruise', about: 'Скорость и пять цифр под ней' },
  { id: 'b_rally', about: 'Крупная передача, лампы и шар перегрузок' },
  { id: 'b_retro80s', about: 'Табло с сегментами, как в восьмидесятых' },
  { id: 'blank', about: 'Только скорость: остальное добавите сами' },
];

export { H, PLATE, patch, val };
