// The dashboard while it is drawn: the document of shared/dash with what only the editor knows beside it.
//
// `elements` of a Draft holds every layer of the list, the hidden ones too; what goes into the file is visible(): the format
// has no "hidden", and the car must never show a layer the picture here does not. Hidden layers and the locks wait in the
// file's `edit` (the car does not read it, 4 KB at most), so another computer finds them again.
//
// Pure, like all of this folder: no React, no page. tools/dash_edit_check.js runs it in Node.
import dash, { type Condition, type Doc, type Element, type Key, type Rect, type Trouble, type Verdict } from 'car:dash';

export type { Condition, Doc, Element, Key, Rect, Trouble, Verdict };

export interface Draft {
  /** Without `edit`, `thumb` and `groups`: those are made when the file is written. */
  doc: Doc;
  /** Ids of layers that are in the list and not in the picture. */
  off: string[];
  /** Ids of layers the pointer passes over. */
  lock: string[];
}

/** The warning's plate among the layers: it is in every dashboard and no element of the document. */
export const PLATE = '@plate';
export const FIELD = dash.PLACES.field;
export const [W, H] = dash.SIZE;
export const EDIT_MAX = dash.LIMITS.edit!;

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const bytes = (s: string) => new TextEncoder().encode(s).length;

/* ---------- the file and the draft ---------- */

/**
 * Whether a setting is at least of its kind. A size out of range or a font that has no such letters is his to put right, check() has the words
 * for it; a number where a colour belongs nobody drew, and no field of the page could show it.
 */
function ofKind(k: Key, v: unknown): boolean {
  switch (k.kind) {
    case 'int': case 'pos': case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'bool': return typeof v === 'boolean';
    case 'color': return typeof v === 'string' && (v[0] === '@' ? dash.ROLES.some((r) => r.id === v.slice(1)) : /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v));
    case 'enum': case 'source': return !!k.options && k.options.some((o) => o.id === v);
    case 'font': return isObj(v) && dash.FACES.some((f) => f.id === v.face) && typeof v.px === 'number' && Number.isFinite(v.px);
    case 'zones': return Array.isArray(v) && v.every((z) => isObj(z) && typeof z.from === 'number' && Number.isFinite(z.from) && typeof z.color === 'string');
    default: return typeof v === 'string';
  }
}
/** The conditions the format knows, each as it writes them. */
const whenOf = (list: unknown): Condition[] => (Array.isArray(list) ? list : []).flatMap((c): Condition[] => {
  if (!isObj(c)) return [];
  const not = c.not === true ? { not: true } : {};
  if (typeof c.is === 'string') return dash.CONDITIONS.is.some((i) => i.id === c.is) ? [{ is: c.is, ...not }] : [];
  const mode = dash.CONDITIONS.modes.map((m) => String(m.id)).filter((m) => Array.isArray(c.mode) && c.mode.includes(m));
  return mode.length ? [{ mode, ...not }] : [];
}).slice(0, 8);
const COLOR = { kind: 'color', name: '' } as Key;
/** The element with everything the editor cannot show left out, and what it must have put in. */
function mend(e: Element): Element {
  const only = (k: Key, v: unknown): unknown => (k.kind === 'font' ? { face: (v as { face: string }).face, px: (v as { px: number }).px }
    : k.kind === 'zones' ? (v as { from: number; color: string }[]).slice(0, k.max).map((z) => ({ from: z.from, color: ofKind(COLOR, z.color) ? z.color : '@accent' })) : v);
  const keys = dash.ELEMENTS[e.type]!.keys, out: Element = { id: e.id, type: e.type }, when = whenOf(e.when);
  Object.keys(e).forEach((k) => { if (has(keys, k) && ofKind(keys[k]!, e[k])) out[k] = only(keys[k]!, e[k]); });
  Object.entries(keys).forEach(([k, s]) => { if (out[k] === undefined && s.required && s.def !== undefined) out[k] = clone(s.def); });
  if (e.type === 'shape' && !out.fill && !out.line) out.fill = '@line';          // it needs one of the two
  if (typeof e.group === 'string') out.group = e.group;
  if (when.length) out.when = when;
  return out;
}
/** An element that may stand in the list whatever else is wrong with it. */
const isElement = (e: unknown): e is Element => isObj(e) && typeof e.id === 'string' && dash.ID.test(e.id) && typeof e.type === 'string' && has(dash.ELEMENTS, e.type);

/**
 * A file as the server gives it. A group is one condition for several elements; here every element has its own, which means the
 * same to the car, and the editor needs no second notion for «when it shows».
 */
export function openFile(file: Doc): Draft {
  const { edit, thumb, groups, ...rest } = clone(file);
  void thumb;
  // the frame round the drawing is nobody's to edit: what is damaged in it is put right here, for no button of the page could
  const b = dash.blank(), whole = Number.isInteger(rest.rev) && rest.rev > 0 && rest.rev < 1000, own = typeof rest.id === 'string' && dash.DASH_ID.test(rest.id);
  const colors = isObj(rest.palette) ? rest.palette : {}, plate = rest.alert as unknown;
  const doc: Doc = {
    format: b.format, v: b.v, need: [], id: own ? rest.id : b.id, rev: whole ? rest.rev : 1, name: typeof rest.name === 'string' ? rest.name.slice(0, dash.LIMITS.name) : b.name,
    ...(typeof rest.from === 'string' && /^[a-z0-9_]{1,32}$/.test(rest.from) ? { from: rest.from } : {}), for: b.for, size: b.size, strip: rest.strip === 'none' ? 'none' : b.strip,
    palette: Object.fromEntries(Object.keys(dash.PALETTE).flatMap((k) => (typeof colors[k] === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(colors[k] as string) ? [[k, colors[k]]] : b.palette[k] && dash.PALETTE[k]!.required ? [[k, b.palette[k]]] : []))) as Record<string, string>,
    ...(isObj(plate) && ['x', 'y', 'w', 'h'].every((k) => typeof plate[k] === 'number' && Number.isFinite(plate[k])) ? { alert: { x: plate.x, y: plate.y, w: plate.w, h: plate.h } as Rect } : {}),
    elements: rest.elements,
  };
  const list = (Array.isArray(groups) ? groups : []).filter(isObj) as { id: string; when?: Condition[] }[], names = new Set<string>();
  doc.elements = (Array.isArray(doc.elements) ? doc.elements : []).filter(isElement).slice(0, dash.LIMITS.elements).map(mend);
  doc.elements.forEach((e) => { if (names.has(e.id)) e.id = freeId(doc, e.id); names.add(e.id); });
  doc.elements.forEach((e) => {
    if (e.group === undefined) return;
    const g = list.find((x) => x.id === e.group);
    delete e.group;
    const when = [...whenOf(g && g.when), ...(e.when || [])];
    if (when.length) e.when = when.slice(0, 8);
  });
  const off: string[] = [], lock: string[] = [], taken = new Set(doc.elements.map((e) => e.id));
  if (isObj(edit)) {
    (Array.isArray(edit.off) ? edit.off : []).forEach((x) => {
      if (!Array.isArray(x) || !Number.isInteger(x[0]) || !isElement(x[1]) || taken.has(x[1].id) || doc.elements.length >= dash.LIMITS.elements!) return;
      taken.add(x[1].id);
      off.push(x[1].id);
      doc.elements.splice(Math.max(0, Math.min(doc.elements.length, x[0] as number)), 0, mend(x[1]));
    });
    (Array.isArray(edit.lock) ? edit.lock : []).forEach((id) => { if (typeof id === 'string' && taken.has(id) && !lock.includes(id)) lock.push(id); });
  }
  return { doc, off, lock };
}

/** What the car would be given of it: without the hidden layers, with the features it uses named. */
export function visible(d: Draft): Doc {
  const elements = d.off.length ? d.doc.elements.filter((e) => !d.off.includes(e.id)) : d.doc.elements;
  return { ...d.doc, elements, need: dash.needOf(elements) };
}
function editOf(d: Draft): object | null {
  const off = d.doc.elements.map((e, i) => [i, e] as const).filter(([, e]) => d.off.includes(e.id)), lock = d.lock.filter((id) => d.doc.elements.some((e) => e.id === id));
  return off.length || lock.length ? { ...(off.length ? { off } : {}), ...(lock.length ? { lock } : {}) } : null;
}
/** The file to save. */
export function fileOf(d: Draft, thumb?: string | null): Doc {
  const edit = editOf(d);
  return { ...visible(d), ...(edit ? { edit } : {}), ...(thumb ? { thumb } : {}) };
}
/** Whether the hidden layers still fit into the file's own corner for the editor. */
export const editFits = (d: Draft) => { const e = editOf(d); return !e || bytes(JSON.stringify(e)) <= EDIT_MAX; };

/* ---------- elements ---------- */

export const defOf = (e: Element, k: string): unknown => dash.ELEMENTS[e.type]?.keys[k]?.def;
/** A setting, or what stands when it is left out. */
export const val = (e: Element, k: string): unknown => (e[k] === undefined ? defOf(e, k) : e[k]);
export const shapeOf = (e: Element) => dash.SHAPES.find((s) => s.id === e.shape) || dash.SHAPES[0]!;

/** The map in its frame has one place, the released theme's: this much of the screen (shared/dash/rim.js FRAME). */
export const RIM_BOX: Rect = { x: 30, y: 52, w: 1860, h: 596 };

/** Where an element stands. */
export function boxOf(e: Element): Rect {
  if (e.type === 'rim') return RIM_BOX;
  if (e.type === 'map') { const s = shapeOf(e); return { x: Number(e.x) || 0, y: Number(e.y) || 0, w: s.w, h: s.h }; }
  return { x: Number(e.x) || 0, y: Number(e.y) || 0, w: Number(e.w) || 1, h: Number(e.h) || 1 };
}
export const plateOf = (doc: Doc): Rect => ({ ...dash.ALERT, ...doc.alert });
/** The place of a layer by its id, the warning's plate too. */
export function placeOf(doc: Doc, id: string): Rect | null {
  if (id === PLATE) return plateOf(doc);
  const e = doc.elements.find((x) => x.id === id);
  return e ? boxOf(e) : null;
}

const TOKEN = /\{([A-Za-z]+)(\.unit)?\}/g;
export type Part = { text: string } | { source: string; unit: boolean };
/** A text taken apart into plain pieces and values. */
export function partsOf(text: string): Part[] {
  const out: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (!dash.SOURCES.some((s) => s.id === m[1])) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ source: m[1]!, unit: !!m[2] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
export const textOfParts = (parts: Part[]) => parts.map((p) => ('text' in p ? p.text : '{' + p.source + (p.unit ? '.unit' : '') + '}')).join('');
export const sourceName = (id: unknown) => dash.SOURCES.find((s) => s.id === id)?.name || '';

export const isSpeed = (e: Element) => e.type === 'text' && typeof e.text === 'string' && e.text.includes('{speed}');
/** The one speed left: it is neither deleted nor hidden. */
export const onlySpeed = (d: Draft, id: string) => {
  const all = d.doc.elements.filter((e) => isSpeed(e) && !d.off.includes(e.id));
  return all.length === 1 && all[0]!.id === id;
};

/** What a layer is called in the list: by what it shows. */
export function nameOf(e: Element): string {
  if (e.type === 'text') {
    const parts = partsOf(String(e.text ?? '')), v = parts.find((p) => 'source' in p && !p.unit) as { source: string } | undefined;
    if (v) return sourceName(v.source);
    const u = parts.find((p) => 'source' in p) as { source: string } | undefined;
    if (u && parts.length === 1) return sourceName(u.source) + ': единица';
    const said = parts.map((p) => ('text' in p ? p.text : dash.SOURCES.find((s) => s.id === p.source)?.unitName || '')).join('').trim();
    return '«' + (said.length > 26 ? said.slice(0, 25) + '…' : said) + '»';
  }
  if (e.type === 'bar') return sourceName(e.src) + (e.dir === 'up' ? ': столбик' : ': полоса');
  if (e.type === 'arc') return sourceName(e.src) + ': дуга';
  if (e.type === 'map') return 'Карта';
  if (e.type === 'icon') return 'Значок: ' + (dash.ICON_NAMES[String(e.icon)] || '').toLowerCase();
  if (e.type === 'shape') return Math.min(Number(e.w), Number(e.h)) <= 6 ? 'Линия' : e.fill ? 'Плашка' : 'Рамка';
  return dash.ELEMENTS[e.type]?.name || e.type;
}
export const layerName = (doc: Doc, id: string) => { if (id === PLATE) return 'Предупреждение'; const e = doc.elements.find((x) => x.id === id); return e ? nameOf(e) : ''; };

/** A free id of the same kind: speed, speed_2, speed_3 … */
export function freeId(doc: Doc, base: string): string {
  const taken = new Set(doc.elements.map((e) => e.id)), b = base.replace(/_\d+$/, '').slice(0, 20);
  if (!taken.has(b)) return b;
  for (let i = 2; ; i++) if (!taken.has(b + '_' + i)) return b + '_' + i;
}

/** The same draft with one element changed; a key set to undefined goes, and so does one that says what stands anyway. */
export function patch(d: Draft, ids: string | string[], change: Record<string, unknown> | ((e: Element) => Record<string, unknown>)): Draft {
  const on = Array.isArray(ids) ? ids : [ids];
  const elements = d.doc.elements.map((e) => {
    if (!on.includes(e.id)) return e;
    const n: Element = { ...e, ...(typeof change === 'function' ? change(e) : change) }, keys = dash.ELEMENTS[e.type]!.keys;
    for (const k of Object.keys(n)) if (n[k] === undefined || (keys[k] && !keys[k].required && same(n[k], keys[k].def))) delete n[k];
    if (n.when && !n.when.length) delete n.when;
    return n;
  });
  return { ...d, doc: { ...d.doc, elements } };
}
export const setDoc = (d: Draft, change: Partial<Doc>): Draft => ({ ...d, doc: { ...d.doc, ...change } });
export function setPlate(d: Draft, r: Partial<Rect>): Draft {
  const { x, y, w, h } = { ...plateOf(d.doc), ...r };
  return setDoc(d, { alert: { x, y, w, h } });
}

export function remove(d: Draft, ids: string[]): Draft {
  const gone = ids.filter((id) => !onlySpeed(d, id));
  // two speeds chosen together: one of them stays
  const left = d.doc.elements.filter((e) => !gone.includes(e.id));
  if (!left.some((e) => isSpeed(e) && !d.off.includes(e.id))) { const keep = d.doc.elements.find((e) => isSpeed(e) && !d.off.includes(e.id)); if (keep) gone.splice(gone.indexOf(keep.id), 1); }
  return { doc: { ...d.doc, elements: d.doc.elements.filter((e) => !gone.includes(e.id)) }, off: d.off.filter((x) => !gone.includes(x)), lock: d.lock.filter((x) => !gone.includes(x)) };
}

/** Copies of these elements put on top, a little aside; -> the draft and the new ids. */
export function insert(d: Draft, list: Element[], by = 20): { draft: Draft; ids: string[] } {
  const doc = { ...d.doc, elements: [...d.doc.elements] }, ids: string[] = [];
  for (const x of list) {
    if (!isElement(x) || doc.elements.length >= dash.LIMITS.elements!) continue;
    // the map is there once, by itself or in its frame
    if ((x.type === 'map' || x.type === 'rim') && doc.elements.some((e) => e.type === 'map' || e.type === 'rim')) continue;
    const e = clone(x), b = boxOf(e);
    e.id = freeId(doc, e.id);
    if (e.type !== 'rim') { e.x = Math.max(0, Math.min(W - b.w, b.x + by)); e.y = Math.max(0, Math.min(FIELD - b.h, b.y + by)); }
    doc.elements.push(e);
    ids.push(e.id);
  }
  return { draft: { ...d, doc }, ids };
}

/** One place up or down among the layers, or to an end. The list's order is what lies on what. */
export function reorder(d: Draft, ids: string[], to: 'up' | 'down' | 'top' | 'bottom' | number): Draft {
  const all = d.doc.elements, mine = all.filter((e) => ids.includes(e.id)), rest = all.filter((e) => !ids.includes(e.id));
  if (!mine.length) return d;
  const first = all.indexOf(mine[0]!), last = all.indexOf(mine[mine.length - 1]!);
  const at = to === 'top' ? rest.length : to === 'bottom' ? 0
    : to === 'up' ? all.slice(0, last + 1).filter((e) => !ids.includes(e.id)).length + 1
      : to === 'down' ? all.slice(0, first).filter((e) => !ids.includes(e.id)).length - 1 : to;
  const i = Math.max(0, Math.min(rest.length, at));
  return setDoc(d, { elements: [...rest.slice(0, i), ...mine, ...rest.slice(i)] });
}

export function toggle(list: string[], id: string): string[] { return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]; }
