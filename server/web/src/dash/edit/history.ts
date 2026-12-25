// Undo and redo, a hundred steps. A drag is one step however many places it went through (live, then settle), and so is typing into one field.
export const STEPS = 100;
const JOIN = 1200;

export interface Hist<T> { past: T[]; now: T; next: T[]; base: T | null; tag: string; at: number }
export const start = <T>(now: T): Hist<T> => ({ past: [], now, next: [], base: null, tag: '', at: 0 });

/** A finished change. The same `tag` again within a moment goes on with the last step. */
export function set<T>(h: Hist<T>, now: T, tag = '', at = 0): Hist<T> {
  const s = settle(h);
  if (now === s.now) return s;
  if (tag && tag === s.tag && at - s.at < JOIN && s.past.length) return { ...s, now, next: [], at };
  return { past: [...s.past, s.now].slice(-STEPS), now, next: [], base: null, tag, at };
}
/** A place on the way: seen, not yet a step. */
export const live = <T>(h: Hist<T>, now: T): Hist<T> => ({ ...h, base: h.base ?? h.now, now });
export function settle<T>(h: Hist<T>): Hist<T> {
  if (h.base === null) return h;
  if (h.base === h.now) return { ...h, base: null };
  return { past: [...h.past, h.base].slice(-STEPS), now: h.now, next: [], base: null, tag: '', at: 0 };
}
/** Esc in the middle of a drag: as it was. */
export const drop = <T>(h: Hist<T>): Hist<T> => (h.base === null ? h : { ...h, now: h.base, base: null });
export function undo<T>(h0: Hist<T>): Hist<T> {
  const h = settle(h0), last = h.past[h.past.length - 1];
  return last === undefined ? h : { past: h.past.slice(0, -1), now: last, next: [h.now, ...h.next], base: null, tag: '', at: 0 };
}
export function redo<T>(h0: Hist<T>): Hist<T> {
  const h = settle(h0), n = h.next[0];
  return n === undefined ? h : { past: [...h.past, h.now], now: n, next: h.next.slice(1), base: null, tag: '', at: 0 };
}
