// Moving and sizing on the cluster's 1920x720: what the pointer and the arrow keys do to a rectangle.
import { FIELD, H, PLATE, W, boxOf, isSpeed, patch, placeOf, setPlate, shapeOf, val, type Doc, type Draft, type Element, type Rect } from './doc';
import dash from 'car:dash';

export const GRID = 10;
/** A line one can stand against, and from where to where to draw it. */
export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const union = (list: Rect[]): Rect => {
  const x = Math.min(...list.map((r) => r.x)), y = Math.min(...list.map((r) => r.y));
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
};
export const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inside = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The first y the driver sees at x (shared/dash/place.js). */
export function hoodY(x: number): number {
  const L = dash.PLACES.hood;
  for (let i = 1; i < L.length; i++) { const a = L[i - 1]!, b = L[i]!; if (x <= b[0]) return a[1] + ((b[1] - a[1]) * Math.max(0, x - a[0])) / (b[0] - a[0]); }
  return L[L.length - 1]![1];
}
export const hoodOver = (r: Rect) => { let d = 0; for (let i = 0; i <= 8; i++) d = Math.max(d, hoodY(r.x + (r.w * i) / 8) - r.y); return Math.max(0, Math.ceil(d)); };

/** Whether it stands where it stands: the frame with the scales has one place. */
export const fixed = (e: Element | undefined) => !!e && e.type === 'rim';

/* ---------- lines to stand against ---------- */

interface Line { at: number; from: number; to: number }
/** The edges and middles of everything that does not move, and of the screen. */
export function linesOf(doc: Doc, moving: string[], off: string[]): { x: Line[]; y: Line[] } {
  const out = { x: [{ at: W / 2, from: 0, to: H }] as Line[], y: [] as Line[] };
  const add = (r: Rect) => {
    [r.x, r.x + r.w / 2, r.x + r.w].forEach((at) => out.x.push({ at, from: r.y, to: r.y + r.h }));
    [r.y, r.y + r.h / 2, r.y + r.h].forEach((at) => out.y.push({ at, from: r.x, to: r.x + r.w }));
  };
  doc.elements.forEach((e) => { if (!moving.includes(e.id) && !off.includes(e.id) && !fixed(e)) add(boxOf(e)); });
  if (!moving.includes(PLATE)) add(placeOf(doc, PLATE)!);
  return out;
}
/** How far to nudge a value onto the nearest line within `reach`: the marks are the rectangle's own places on that axis. */
function pull(marks: number[], lines: Line[], reach: number): { by: number; line: Line; at: number } | null {
  let best: { by: number; line: Line; at: number } | null = null;
  for (const m of marks) for (const l of lines) { const by = l.at - m; if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line: l, at: l.at }; }
  return best;
}
const guide = (axis: 'x' | 'y', p: { line: Line; at: number }, r: Rect): Guide => {
  const [a, b] = axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w];
  return { axis, at: p.at, from: Math.min(a, p.line.from), to: Math.max(b, p.line.to) };
};

/** Where a dragged rectangle comes to stand: against a neighbour within reach, else on the grid of 10 px; free: to the pixel. */
export function snapMove(r: Rect, lines: { x: Line[]; y: Line[] }, reach: number, free: boolean): { x: number; y: number; guides: Guide[] } {
  let { x, y } = r;
  const guides: Guide[] = [];
  if (free) return { x: Math.round(x), y: Math.round(y), guides };
  const px = pull([x, x + r.w / 2, x + r.w], lines.x, reach), py = pull([y, y + r.h / 2, y + r.h], lines.y, reach);
  x = px ? Math.round(x + px.by) : Math.round(x / GRID) * GRID;
  y = py ? Math.round(y + py.by) : Math.round(y / GRID) * GRID;
  if (px) guides.push(guide('x', px, { ...r, y }));
  if (py) guides.push(guide('y', py, { ...r, x }));
  return { x, y, guides };
}

/* ---------- moving ---------- */

/** These layers moved by dx, dy, kept together on the screen. A locked or a fixed one stays. */
export function moveBy(d: Draft, ids: string[], dx: number, dy: number): Draft {
  const els = ids.filter((id) => id === PLATE || !fixed(d.doc.elements.find((e) => e.id === id))), rects = els.map((id) => placeOf(d.doc, id)).filter((r): r is Rect => !!r);
  if (!rects.length) return d;
  const u = union(rects), low = els.includes(PLATE) && els.length === 1 ? H : FIELD;
  const x = Math.round(clamp(dx, -u.x, Math.max(-u.x, W - u.x - u.w))), y = Math.round(clamp(dy, -u.y, Math.max(-u.y, low - u.y - u.h)));
  if (!x && !y) return d;
  let out = patch(d, els, (e) => ({ x: Number(e.x) + x, y: Number(e.y) + y }));
  if (els.includes(PLATE)) { const p = placeOf(d.doc, PLATE)!; out = setPlate(out, { x: p.x + x, y: p.y + y }); }
  return out;
}

/* ---------- sizing ---------- */

const limitsOf = (e: Element) => { const k = dash.ELEMENTS[e.type]!.keys; return { minW: k.w?.min ?? 1, maxW: k.w?.max ?? W, minH: k.h?.min ?? 1, maxH: k.h?.max ?? FIELD }; };
/** The shapes that keep their proportions by a corner. */
const RATIO: Record<string, boolean> = { icon: true, gball: true, turn: true, arc: true };

/** The handles a layer has. The plate has a fixed height, the map five sizes, the frame none. */
export function handlesOf(doc: Doc, id: string): Handle[] {
  if (id === PLATE) return ['w', 'e'];
  const e = doc.elements.find((x) => x.id === id);
  if (!e || e.type === 'rim') return [];
  if (e.type === 'map') return ['nw', 'ne', 'se', 'sw'];
  return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
}

/**
 * One layer sized by a handle: `was` the draft when the drag began, dx and dy how far the pointer went. A text's corner makes its
 * letters larger with the box, its sides only give it room. A map takes the nearest of its shapes.
 */
export function resize(was: Draft, id: string, h: Handle, dx: number, dy: number, o: { lines: { x: Line[]; y: Line[] }; reach: number; free: boolean; keep?: boolean }): { draft: Draft; guides: Guide[] } {
  const r0 = placeOf(was.doc, id)!, west = h.includes('w'), east = h.includes('e'), north = h.includes('n'), south = h.includes('s'), corner = h.length === 2;
  const guides: Guide[] = [];
  let l = r0.x, t = r0.y, r = r0.x + r0.w, b = r0.y + r0.h;
  const edge = (v: number, axis: 'x' | 'y') => {
    if (o.free) return Math.round(v);
    const p = pull([v], o.lines[axis], o.reach);
    if (p) { guides.push(guide(axis, p, { x: l, y: t, w: r - l, h: b - t })); return Math.round(p.at); }
    return Math.round(v / GRID) * GRID;
  };
  if (west) l = edge(l + dx, 'x'); if (east) r = edge(r + dx, 'x');
  if (north) t = edge(t + dy, 'y'); if (south) b = edge(b + dy, 'y');

  if (id === PLATE) {
    const w = clamp(r - l, 500, 900);
    if (west) l = r - w;
    return { draft: setPlate(was, { x: clamp(l, 0, W - w), w }), guides };
  }
  const e = was.doc.elements.find((x) => x.id === id)!, m = limitsOf(e);
  if (e.type === 'map') {
    const want = Math.max(1, r - l), s = [...dash.SHAPES].sort((p, q) => Math.abs(p.w - want) - Math.abs(q.w - want))[0]!;
    const x = west ? r0.x + r0.w - s.w : r0.x, y = north ? r0.y + r0.h - s.h : r0.y;
    return { draft: patch(was, id, { shape: s.id, x: clamp(x, 0, W - s.w), y: clamp(y, 0, FIELD - s.h) }), guides: [] };
  }
  l = Math.max(0, l); t = Math.max(0, t); r = Math.min(W, r); b = Math.min(FIELD, b);
  let w = clamp(r - l, m.minW, Math.min(m.maxW, west ? r : W - l)), hh = clamp(b - t, m.minH, Math.min(m.maxH, north ? b : FIELD - t));
  const change: Record<string, unknown> = {};
  if (corner && (e.type === 'text' || RATIO[e.type] || o.keep)) {
    // as large as the pointer asks on the axis it went further along
    const kx = w / r0.w, ky = hh / r0.h;
    let k = Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky;
    if (e.type === 'text') {
      const f = val(e, 'font') as { face: string; px: number }, F = dash.ELEMENTS.text!.keys.font!;
      const px = clamp(Math.round(f.px * k), F.min!, F.max!);
      k = px / f.px;
      change.font = { face: f.face, px };
    }
    k = Math.min(k, (west ? r0.x + r0.w : W - r0.x) / r0.w, (north ? r0.y + r0.h : FIELD - r0.y) / r0.h);
    w = clamp(Math.round(r0.w * k), m.minW, m.maxW); hh = clamp(Math.round(r0.h * k), m.minH, m.maxH);
    guides.length = 0;
  }
  if (west) l = r0.x + r0.w - w; if (north) t = r0.y + r0.h - hh;
  if (!west) l = r0.x; if (!north) t = r0.y;
  return { draft: patch(was, id, { ...change, x: Math.round(l), y: Math.round(t), w: Math.round(w), h: Math.round(hh) }), guides };
}

/* ---------- several at once ---------- */

export type Align = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spreadX' | 'spreadY';
/** Lines them up with each other (one alone: with the screen); spread: equal gaps between them. */
export function align(d: Draft, ids: string[], how: Align): Draft {
  const list = ids.filter((id) => !fixed(d.doc.elements.find((e) => e.id === id))).map((id) => ({ id, r: placeOf(d.doc, id)! })).filter((x) => x.r);
  if (!list.length) return d;
  const u = list.length > 1 ? union(list.map((x) => x.r)) : { x: 0, y: 0, w: W, h: FIELD };
  let out = d;
  const to = (id: string, r: Rect, x: number, y: number) => { out = moveBy(out, [id], Math.round(x) - r.x, Math.round(y) - r.y); };
  if (how === 'spreadX' || how === 'spreadY') {
    if (list.length < 3) return d;
    const k = how === 'spreadX' ? ('x' as const) : ('y' as const), s = k === 'x' ? ('w' as const) : ('h' as const);
    list.sort((a, b) => a.r[k] - b.r[k]);
    const gap = (u[s] - list.reduce((a, x) => a + x.r[s], 0)) / (list.length - 1);
    let at = u[k];
    list.forEach(({ id, r }) => { to(id, r, k === 'x' ? at : r.x, k === 'y' ? at : r.y); at += r[s] + gap; });
    return out;
  }
  list.forEach(({ id, r }) => to(id, r,
    how === 'left' ? u.x : how === 'center' ? u.x + (u.w - r.w) / 2 : how === 'right' ? u.x + u.w - r.w : r.x,
    how === 'top' ? u.y : how === 'middle' ? u.y + (u.h - r.h) / 2 : how === 'bottom' ? u.y + u.h - r.h : r.y));
  return out;
}

/** What the pointer is on: the layers there, the topmost first. The frame with the scales counts where nothing else is. */
export function under(d: Draft, x: number, y: number, slack: number): string[] {
  const out: string[] = [], grow = (r: Rect): Rect => { const px = Math.max(0, slack - r.w / 2), py = Math.max(0, slack - r.h / 2); return { x: r.x - px, y: r.y - py, w: r.w + 2 * px, h: r.h + 2 * py }; };
  [...d.doc.elements].reverse().forEach((e) => {
    if (d.off.includes(e.id) || d.lock.includes(e.id)) return;
    if (inside(grow(boxOf(e)), x, y)) out.push(e.id);
  });
  return out;
}

/** A place for something new, near the middle: over no other thing where there is such a place, else over as little as can be and never over the speed;
 * where some cars have the driver's camera only when nothing else is left. */
export function freePlace(d: Draft, w: number, h: number): { x: number; y: number } {
  const on = d.doc.elements.filter((e) => !d.off.includes(e.id) && e.type !== 'rim' && e.type !== 'map' && !(e.type === 'shape' && Number(e.w) * Number(e.h) > (W * H) / 5));
  const speeds = on.filter(isSpeed).map(boxOf), busy = on.map(boxOf).concat([placeOf(d.doc, PLATE)!]);
  const common = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  let best = { x: Math.round((W - w) / 20) * 10, y: 280 }, score = Infinity;
  for (let y = 60; y + h <= FIELD; y += 20) for (let x = 60; x + w <= W - 60; x += 20) {
    const r = { x, y, w, h };
    if (hoodOver(r) > 0) continue;
    const s = Math.hypot((x + w / 2 - W / 2) / 2, y + h / 2 - 330) + busy.reduce((n, o) => n + common(r, o), 0) * 100 + (speeds.some((o) => hits(r, o)) ? 1e9 : 0) + (hits(r, dash.PLACES.camera) ? 1e6 : 0);
    if (s < score) { score = s; best = { x, y }; }
  }
  return { x: clamp(best.x, 0, Math.max(0, W - w)), y: clamp(best.y, 0, Math.max(0, FIELD - h)) };
}
/** Whether an element lies over the map's window. */
export const overMap = (doc: Doc, r: Rect) => doc.elements.some((e) => e.type === 'map' && hits(boxOf(e), r));
export const mapShape = shapeOf;
