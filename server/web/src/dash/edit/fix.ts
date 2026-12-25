// What is wrong, in a person's words, and what the page can put right by itself. A repair is a guess tried on the checker: a button
// «Исправить» shows only when check() then says that this trouble is gone and nothing new came of it.
import dash, { type Doc, type Element, type Trouble, type Verdict } from 'car:dash';
import { FIELD, PLATE, W, boxOf, freeId, layerName, patch, setDoc, val, visible, type Draft } from './doc';
import { hoodOver, overMap } from './geometry';

/** Troubles the picture cannot be drawn with: such an element is left out of it until it is right. */
const BROKEN = new Set(['type', 'range', 'choice', 'color', 'order', 'missing', 'key', 'id', 'letters', 'token', 'large', 'place', 'thin', 'second', 'needs']);

export interface Said extends Trouble { bad: boolean }
/** The checker's list for the page: errors first, layers by their names in the list and not by their ids. */
export function said(doc: Doc, v: Verdict): Said[] {
  const words = (t: Trouble) => t.text.replace(/«([a-z][a-z0-9_]{0,23})»/g, (m, id) => { const n = layerName(doc, id); return n ? '«' + n.replace(/[«»]/g, '') + '»' : m; });
  const plate = (t: Trouble) => (t.code === 'alert' || t.path.startsWith('alert') ? PLATE : t.element);
  return [...v.errors.map((t) => ({ ...t, element: plate(t), text: words(t), bad: true })), ...v.warnings.map((t) => ({ ...t, element: plate(t), text: words(t), bad: false }))];
}

/* ---------- repairs ---------- */

const errorsOf = (d: Draft) => dash.check(visible(d));
const key = (t: Trouble) => t.code + ' ' + (t.element || '');
/** Whether `d` is rid of the trouble and no worse otherwise. easy: a new remark is no harm where an error goes. */
function better(was: Verdict, d: Draft, t: Trouble, easy?: boolean): boolean {
  const now = errorsOf(d), before = new Set([...was.errors, ...was.warnings].map(key));
  if (now.errors.concat(now.warnings).some((x) => key(x) === key(t))) return false;
  return now.errors.length <= was.errors.length && now.errors.every((x) => before.has(key(x))) && (!!easy || now.warnings.every((x) => before.has(key(x))));
}
/** The first of the guesses that helps; for an error the first that at least leaves only a remark, when none is without. */
function tries(was: Verdict, t: Trouble, list: Iterable<Draft | null>): Draft | null {
  const error = was.errors.some((x) => key(x) === key(t));
  let n = 0, second: Draft | null = null;
  for (const d of list) {
    if (d && better(was, d, t)) return d;
    if (d && error && !second && better(was, d, t, true)) second = d;
    if (++n > 400) break;
  }
  return second;
}
const range = function* (from: number, to: number, by: number) { for (let v = from; by > 0 ? v <= to : v >= to; v += by) yield v; };

/** A dark plate right under an element. */
function plateUnder(d: Draft, e: Element): Draft {
  const b = boxOf(e), x = Math.max(0, b.x - 16), y = Math.max(0, b.y - 12), i = d.doc.elements.indexOf(e);
  const p: Element = { id: freeId(d.doc, 'plate'), type: 'shape', x, y, w: Math.min(W - x, b.w + (b.x - x) + 16), h: Math.min(FIELD - y, b.h + (b.y - y) + 12), fill: '#000000C8', radius: 16 };
  return setDoc(d, { elements: [...d.doc.elements.slice(0, i), p, ...d.doc.elements.slice(i)] });
}

export function fix(d: Draft, v: Verdict, t: Trouble): Draft | null {
  const e = t.element && t.element !== PLATE ? d.doc.elements.find((x) => x.id === t.element) : undefined;
  const go = (list: Iterable<Draft | null>) => tries(v, t, list);
  const f = e && e.type === 'text' ? (val(e, 'font') as { face: string; px: number }) : null;
  const wider = function* (o: Element) { const b = boxOf(o), a = o.align; for (const w of range(b.w + 10, W, 10)) yield patch(d, o.id, { w, x: Math.max(0, Math.min(W - w, a === 'right' ? b.x + b.w - w : a === 'center' ? Math.round(b.x + (b.w - w) / 2) : b.x)) }); };
  const taller = function* (o: Element) { const b = boxOf(o); for (const h of range(b.h + 2, FIELD, 4)) yield patch(d, o.id, { h, y: Math.max(0, Math.min(FIELD - h, Math.round(b.y + (b.h - h) / 2))) }); };
  const smaller = function* (o: Element, q: { face: string; px: number }) { for (const px of range(q.px - 1, 12, -1)) yield patch(d, o.id, { font: { face: q.face, px } }); };
  const lower = function* (o: Element) { const b = boxOf(o); for (const y of range(b.y + 2, FIELD - b.h, 2)) yield patch(d, o.id, { y }); };
  const beside = function* (o: Element) { const b = boxOf(o); for (const n of range(10, 300, 10)) for (const [x, y] of [[b.x, b.y + n], [b.x, b.y - n], [b.x + n, b.y], [b.x - n, b.y]] as const) if (x >= 0 && y >= 0 && x + b.w <= W && y + b.h <= FIELD) yield patch(d, o.id, { x, y }); };

  switch (t.code) {
    case 'speed': {
      // hidden, or not there at all
      const hid = d.doc.elements.find((x) => d.off.includes(x.id) && x.type === 'text' && String(x.text).includes('{speed}'));
      if (hid) return go([{ ...d, off: d.off.filter((x) => x !== hid.id) }]);
      if (d.doc.elements.length >= dash.LIMITS.elements!) return null;             // full: one has to go first, and which is his to say
      const s = dash.blank().elements[0]!;
      const at = function* () { for (const y of range(200, 440, 20)) for (const x of [690, 120, 1260]) yield setDoc(d, { elements: [...d.doc.elements, { ...s, id: freeId(d.doc, 'speed'), x, y }] }); };
      return go(at()) || setDoc(d, { elements: [...d.doc.elements, { ...s, id: freeId(d.doc, 'speed') }] });
    }
    case 'speed_when': return e ? go([patch(d, e.id, { when: undefined, group: undefined })]) : null;
    case 'speed_small': return e && f ? go((function* () { const a = patch(d, e.id, { font: { face: f.face, px: 80 } }); yield a; const b = boxOf(e); for (const w of range(b.w, 400, 10)) yield patch(a, e.id, { h: Math.max(b.h, 90), w, x: Math.min(b.x, W - w), y: Math.min(b.y, FIELD - Math.max(b.h, 90)) }); })()) : null;
    case 'speed_cut': return e && f ? go((function* () { yield* /шире/.test(t.text) ? wider(e) : taller(e); yield* smaller(e, f); })()) : null;
    case 'speed_hood': case 'hood': case 'speed_camera': case 'camera': return e ? go(lower(e)) : null;
    // the remark of the same name is about another text, whose words are his to change
    case 'speed_text': return e && v.errors.some((x) => key(x) === key(t)) ? go([patch(d, e.id, { text: '{speed}' })]) : null;
    case 'speed_scale': case 'on_scale': return e ? go(beside(e)) : null;
    case 'speed_red': case 'pale_red': return e ? go([patch(d, e.id, { shift: undefined }), plateUnder(d, e)]) : null;
    case 'pale': return e ? go([patch(d, e.id, { color: undefined }), plateUnder(d, e), plateUnder(patch(d, e.id, { color: undefined }), e)]) : null;
    case 'speed_covered': return e ? go([setDoc(d, { elements: [...d.doc.elements.filter((x) => x !== e), e] })]) : null;
    case 'speed_alert': {
      if (!e) return null;
      const b = boxOf(e);
      return go((function* () {
        yield setDoc(d, { alert: { ...dash.ALERT } });
        const p = { ...dash.ALERT, ...d.doc.alert };
        for (const dy of range(10, 300, 10)) {
          if (b.y - dy >= 0 && hoodOver({ ...b, y: b.y - dy }) === 0) yield patch(d, e.id, { y: b.y - dy });
          if (p.y + dy <= 560) yield setDoc(d, { alert: { ...p, y: p.y + dy } });
        }
      })());
    }
    case 'speed_pale': return e ? go([patch(d, e.id, { color: undefined }), plateUnder(d, e), plateUnder(patch(d, e.id, { color: undefined }), e)]) : null;
    case 'on_map': case 'ground': return e ? go([plateUnder(d, e)]) : null;
    case 'letters': {
      if (!e || !f) return null;
      const like = ['text', 'label', 'caps', 'calm', 'calmgear', 'cond', 'condgear', 'wide', 'seg'].sort((a, b) => Number(b.startsWith(f.face) || f.face.startsWith(b)) - Number(a.startsWith(f.face) || f.face.startsWith(a)));
      return go((function* () { for (const face of like) { yield patch(d, e.id, { font: { face, px: f.px } }); const m = dash.FACES.find((x) => x.id === face)!.max; if (m < f.px) yield patch(d, e.id, { font: { face, px: m } }); } })());
    }
    case 'large': case 'soft': return e && f ? go(smaller(e, f)) : null;
    case 'tall': return e && f ? go((function* () { yield* taller(e); yield* smaller(e, f); })()) : null;
    case 'wide': return e && f ? go((function* () { yield* wider(e); yield* smaller(e, f); })()) : null;
    case 'long': return e ? go([patch(d, e.id, { fit: 'ellipsis' })]) : null;
    case 'latin': return e && f ? go([patch(d, e.id, { font: { face: 'text', px: f.px } }), patch(d, e.id, { font: { face: 'text', px: Math.min(f.px, 60) } })]) : null;
    case 'thin': return e ? go((function* () { for (const g of range(Number(val(e, 'gap')), 0, -1)) yield patch(d, e.id, { gap: g }); for (const s of range(Number(val(e, 'segments')), 1, -1)) yield patch(d, e.id, { segments: s, gap: Math.min(2, Number(val(e, 'gap'))) }); })()) : null;
    case 'place': { if (!e) return null; const b = boxOf(e); return go([patch(d, e.id, { x: Math.max(0, Math.min(W - b.w, b.x)), y: Math.max(0, Math.min(FIELD - b.h, b.y)) }), patch(d, e.id, { x: 0, y: 100, w: Math.min(b.w, W), h: Math.min(b.h, 500) })]); }
    case 'order': case 'range': {
      if (!e || (e.type !== 'bar' && e.type !== 'arc')) return null;
      const s = dash.SOURCES.find((x) => x.id === e.src); if (!s) return null;
      const lo = Math.max(s.min, Math.min(Number(e.min), Number(e.max))), hi = Math.min(s.max, Math.max(Number(e.min), Number(e.max))), z = [...((e.zones as { from: number; color: string }[]) || [])].sort((a, b) => a.from - b.from);
      const fits = z.filter((q) => q.from > lo && q.from < hi);
      return go([patch(d, e.id, { min: lo, max: hi }), patch(d, e.id, { zones: z }), patch(d, e.id, { min: lo, max: hi, zones: fits }), patch(d, e.id, { min: s.min, max: s.max, zones: [] })]);
    }
    case 'alert': return go([setDoc(d, { alert: { ...dash.ALERT } })]);
    case 'second': return e ? go([setDoc(d, { elements: d.doc.elements.filter((x) => x !== e) })]) : null;
    case 'dark': return go([setDoc(d, { palette: { ...d.doc.palette, fg: dash.PALETTE.fg!.def } })]);
    case 'fonts': {
      // the sizes nearest to each other become one
      const pairs = [...new Set(visible(d).elements.filter((x) => x.type === 'text').map((x) => JSON.stringify([(x.font as { face: string }).face, (x.font as { px: number }).px])))].map((x) => JSON.parse(x) as [string, number]);
      const close = pairs.flatMap((a) => pairs.filter((b) => b[0] === a[0] && b[1] < a[1]).map((b) => ({ from: a, to: b, k: a[1] / b[1] }))).sort((a, b) => a.k - b.k);
      let out = d;
      for (const c of close) {
        out = setDoc(out, { elements: out.doc.elements.map((x) => (x.type === 'text' && (x.font as { face: string; px: number }).face === c.from[0] && (x.font as { px: number }).px === c.from[1] ? { ...x, font: { face: c.to[0], px: c.to[1] } } : x)) });
        if (better(v, out, t)) return out;
      }
      return null;
    }
    default: return null;
  }
}

/* ---------- what the car said ---------- */

const HEAVY = /^(heavy|shader|moving|pixels|flow|fonts|layers|area|big|elements|texts|bytes)$/, BLAMELESS = /^(link|died|throw|draw)$/, OLDER = /^(v|need|format)$/;
/** What to do after «Машина отказалась» by its reason's code (server/lib/dash_web.js WHY). */
export function whatNow(why: string | null): string {
  if (HEAVY.test(why || '')) return 'Уберите часть слоёв и отправьте снова.';
  if (BLAMELESS.test(why || '')) return 'Возможно, дело не в приборах. Отправьте ещё раз.';
  if (why === 'full') return 'Удалите приборы, которые в машине не нужны: место освободится, когда она выйдет на связь.';
  return OLDER.test(why || '') ? 'Обновите Cat Clusters в машине.' : 'Отправьте ещё раз. Не помогло — обновите Cat Clusters в машине.';
}

/* ---------- the load ---------- */

const OF: Record<string, (c: Verdict['cost']) => string> = {
  layers: (c) => 'слоёв ' + c.layers + ' из ' + dash.LIMITS.layers, area: () => 'много закрашено', shader: () => 'тяжёлые приборы', pixels: () => 'крупные поля надписей',
  flow: () => 'много больших чисел, которые меняются',
  fonts: (c) => 'разных шрифтов и размеров ' + c.fonts + ' из ' + dash.LIMITS.fonts, moving: (c) => 'подвижных шкал ' + c.moving + ' из ' + dash.LIMITS.moving,
};
/** share: of the nearest limit; bar: how much of what he can still add is taken, 0 for an empty sheet (the black ground alone is two thirds of one limit). */
export interface Load { share: number; bar: number; word: 'ок' | 'почти предел' | 'слишком много'; tone: 'ok' | 'near' | 'over'; why: string; blame: string | null }
let empty: Verdict['cost'] | null = null;
const COUNTED = ['layers', 'area', 'shader', 'moving', 'pixels', 'fonts', 'flow'] as const;
/** «Нагрузка»: one word, and what it comes from. */
export function load(doc: Doc, c: Verdict['cost']): Load {
  const tone = c.share > 1 ? 'over' : c.share > 0.9 ? 'near' : 'ok';
  const from = empty || (empty = dash.check(dash.blank()).cost), bar = c.share > 1 ? 1 : Math.max(0, ...COUNTED.map((k) => (c[k] - from[k]) / (dash.LIMITS[k]! - from[k])));
  return { share: c.share, bar: Math.min(1, bar), tone, word: tone === 'over' ? 'слишком много' : tone === 'near' ? 'почти предел' : 'ок', why: (OF[c.tight] || OF.layers!)(c), blame: tone !== 'ok' && c.blame && layerName(doc, c.blame) ? c.blame : null };
}

/* ---------- the picture ---------- */

/**
 * What to draw now. A document with an error in it is drawn all the same, for one sees best what to do on the picture: without the elements
 * that cannot be drawn, with the default place of the warning where its own is no good. `shown`: layers under the hand, seen whatever their condition.
 */
export function pictureOf(d: Draft, v: Verdict, shown: string[]): object | null {
  const doc = visible(d), drop = new Set<string>(), alert = v.errors.some((t) => t.code === 'alert');
  v.errors.forEach((t) => { if (t.element && BROKEN.has(t.code)) drop.add(t.element); });
  const palette = { ...doc.palette };
  Object.keys(dash.PALETTE).forEach((k) => { if (!/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(palette[k] || '')) { if (dash.PALETTE[k]!.required) palette[k] = dash.PALETTE[k]!.def; else delete palette[k]; } });
  const elements = doc.elements.filter((e) => !drop.has(e.id)).map((e) => (e.when && shown.includes(e.id) ? { ...e, when: undefined } : e));
  const out: Doc = { ...doc, palette, elements };
  if (alert) delete out.alert;
  try { return dash.compile(out).layout; } catch { return null; }
}
/** The layers the picture leaves out: their boxes are drawn in red instead. */
export const leftOut = (v: Verdict) => new Set(v.errors.filter((t) => t.element && BROKEN.has(t.code)).map((t) => t.element!));

export { overMap };
