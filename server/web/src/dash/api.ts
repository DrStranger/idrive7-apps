// The page's side of server/DASH.md: the answers' shapes, the save, and the copies this browser keeps of what the server has not got yet.
import { HttpError, post } from '@/lib/api';
import type { Doc, Verdict } from './edit/doc';

export interface DashCar { car: string; paired: boolean; seen: number | null; asked: number | null; app: string | null; canDraw: boolean | null }
export type CardState = 'nocar' | 'draft' | 'update' | 'sent' | 'car' | 'on' | 'old' | 'refused';
export interface Card {
  id: string; name: string; n: number; at: number; bytes: number; ok: boolean; errors: number; share: number | null; thumb: string | null; from: string | null;
  state: CardState; text: string; why: string | null; needApp: string | null; edited: boolean; sent: { rev: number; at: number; bytes: number } | null;
}
export interface Message { code: string; tone: 'warn' | 'muted'; text: string }
export interface DashList {
  car: string; cars: DashCar[]; needApp: string; max: { all: number; sent: number; versions: number; bytes: number };
  message: Message | null; trouble: string | null; leaving: number; items: Card[];
}
export interface DashOne extends Card { car: DashCar; needApp: string; max: DashList['max']; message: Message | null; trouble: string | null; doc: Doc; check: Verdict; versions: { rev: number; at: number; bytes: number }[] }

export type Saved =
  | { ok: true; id: string; car: string; n: number; at: number }
  | { ok: false; error: 'offline' | 'login' | 'newer' | 'gone' | 'full' | 'storage' | 'too_large' | 'bad_document' | 'bad_request' | 'csrf' | 'server'; text: string; n?: number };

/** One save. It never throws: no connection and an ended session are answers like the server's own refusals. */
export async function saveDash(id: string, base: number, car: string, doc: Doc): Promise<Saved> {
  const f = new FormData();
  f.set('id', id); f.set('base', String(base)); f.set('car', car);
  f.set('file', new Blob([JSON.stringify(doc)], { type: 'application/json' }), 'dash.json');
  let r: Response;
  try { r = await post('/dash/save', f); } catch (e) {
    return e instanceof HttpError && e.status === 401 ? { ok: false, error: 'login', text: '' } : { ok: false, error: 'offline', text: '' };
  }
  let j: { ok?: boolean; error?: string; text?: string; id?: string; car?: string; n?: number; at?: number } | null = null;
  try { j = await r.json(); } catch { /* a page of a proxy, not our answer */ }
  if (j && j.ok === true && typeof j.id === 'string' && typeof j.n === 'number') return { ok: true, id: j.id, car: j.car || '', n: j.n, at: j.at || Date.now() };
  // a proxy without its server behind it is no connection, too
  if (!j && r.status >= 500) return { ok: false, error: 'offline', text: '' };
  return { ok: false, error: ((j && j.error) || 'server') as 'server', text: (j && j.text) || 'Сервер не принял приборы. Обновите страницу.', n: j?.n };
}

/* ---------- the copies in this browser ---------- */

// One for a dashboard and a window: two windows with one dashboard must not write over each other's. Written at every change, gone as soon as the
// server has it. What is found later (a closed window, a login in between, no connection for a week) is offered back.
const PRE = 'cc_dash:';
export interface LocalCopy { v: 1; id: string; n: number; at: number; doc: Doc }
export interface Found { key: string; copy: LocalCopy }

let own = '';
/** This window's own mark; it lives through a reload. */
function tab(): string {
  if (own) return own;
  try { own = sessionStorage.getItem(PRE + 'tab') || ''; if (!own) { own = Math.random().toString(36).slice(2, 8); sessionStorage.setItem(PRE + 'tab', own); } } catch { own = 'one'; }
  return own;
}
const keyOf = (name: string) => PRE + 'copy:' + name + ':' + tab();
/** name: the dashboard's id, or «new-…» while the server has given it none. -> whether the browser took it. */
export function keepCopy(name: string, copy: Omit<LocalCopy, 'v' | 'at'>): boolean {
  try { localStorage.setItem(keyOf(name), JSON.stringify({ v: 1, at: Date.now(), ...copy })); return true; } catch { return false; }
}
export function dropCopy(name: string) { try { localStorage.removeItem(keyOf(name)); } catch { /* no storage: nothing was kept */ } }
export function dropKey(key: string) { try { localStorage.removeItem(key); } catch { /* the same */ } }
/** The copies kept here, the newest first; name: of one dashboard only. */
export function copies(name?: string): Found[] {
  const out: Found[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(PRE + 'copy:') || (name && !key.startsWith(PRE + 'copy:' + name + ':'))) continue;
      try { const c = JSON.parse(localStorage.getItem(key)!) as LocalCopy; if (c && c.v === 1 && c.doc && typeof c.doc === 'object' && Array.isArray(c.doc.elements)) out.push({ key, copy: c }); } catch { /* not ours */ }
    }
  } catch { /* no storage */ }
  return out.sort((a, b) => b.copy.at - a.copy.at);
}
/** Whether this window wrote it: another one may be open and saving this very moment. */
export const isMine = (key: string) => key.endsWith(':' + tab());
export const nameInKey = (key: string) => key.slice((PRE + 'copy:').length).split(':')[0]!;

/* ---------- the last save of an editor he left ---------- */

// «Назад» leaves at once and the save goes on behind it: the list asks here, or it would show the drawing of a moment ago and offer the copy as if
// nobody was saving it.
let leaving = 0;
const waiting = new Set<() => void>();
/** p: that save, null when there was nothing to save. */
export function left(p: Promise<unknown> | null) {
  if (!p) return;
  leaving++;
  const done = () => { leaving--; if (!leaving) waiting.forEach((fn) => fn()); };
  p.then(done, done);
}
export const saving = () => leaving > 0;
/** fn at the end of such a save. -> how to stop listening. */
export function onSaved(fn: () => void): () => void { waiting.add(fn); return () => { waiting.delete(fn); }; }

/** What was copied with «Копировать», for any dashboard of this browser. */
export const clip = {
  put(list: unknown[]) { try { localStorage.setItem(PRE + 'clip', JSON.stringify(list)); } catch { /* the page's own memory has it */ } this.mem = list; },
  mem: [] as unknown[],
  get(): unknown[] { try { const l = JSON.parse(localStorage.getItem(PRE + 'clip') || 'null'); return Array.isArray(l) ? l : this.mem; } catch { return this.mem; } },
};
