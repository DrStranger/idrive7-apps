import { useCallback, useEffect, useRef, useState } from 'react';
import { post } from './api';
import { deliver, keepDraft, newId, type Answer, type Store, type Wire } from './car-set';
import type { CarTable } from './types';

const store = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
export const browserStore = store;

const wire: Wire = async (path, body) => {
  const r = await post(path, body);
  return { status: r.status, json: await r.json().catch(() => null) };
};

/** How a change is doing. offline: there was no answer, the same is sent again by itself. */
export type Doing = { is: 'sending' | 'offline' } | { is: 'changed' } | { is: 'wrong'; field: string | null; text: string } | { is: 'refused' };
export type Told = { n: number; text: string; undo: (() => void) | null };
export type Send = { key: string; to: 'health/mark' | 'car/card'; body: Record<string, unknown>; /** gone when it is saved */ draft?: string; undo?: (a: Extract<Answer, { is: 'ok' }>) => (() => void) | null; text?: string };
export type Saver = ReturnType<typeof useCarSave>;

/**
 * The owner's changes of a car, each by its key (a row, the card, a question). One that got no answer goes on by itself, with the same id; the page
 * has it as «offline» meanwhile. onTable: the whole new table of an answer. lost: a change was given up without its answer, so the table may be another one now.
 */
export function useCarSave(car: string | null, rev: () => { mark: number; card: number }, onTable: (t: CarTable) => void, lost: () => void) {
  const [doing, setDoing] = useState<Record<string, Doing | undefined>>({});
  const [told, setTold] = useState<Told | null>(null);
  const jobs = useRef(new Map<string, { stop: AbortController; now: () => void }>());
  const live = useRef({ rev, onTable, lost });
  live.current = { rev, onTable, lost };
  const set = (key: string, d: Doing | undefined) => setDoing((all) => ({ ...all, [key]: d }));

  // another car, or the page is left: nothing is sent any more, what was typed is kept
  useEffect(() => {
    const all = jobs.current;
    return () => {
      all.forEach((j) => j.stop.abort());
      all.clear();
      setDoing({});
      setTold(null);
    };
  }, [car]);

  const send = useCallback(
    async (s: Send): Promise<boolean> => {
      if (car === null || jobs.current.has(s.key)) return false;
      const stop = new AbortController();
      let now = () => {};
      const wait = (ms: number, sig: AbortSignal) =>
        new Promise<void>((res) => {
          const end = () => {
            clearTimeout(t);
            window.removeEventListener('online', end);
            sig.removeEventListener('abort', end);
            res();
          };
          const t = setTimeout(end, ms);
          window.addEventListener('online', end);
          sig.addEventListener('abort', end);
          now = end;
        });
      jobs.current.set(s.key, { stop, now: () => now() });
      set(s.key, { is: 'sending' });
      setTold(null);
      const a = await deliver('/ui/api/' + s.to + '?car=' + encodeURIComponent(car), { id: newId(), rev: s.to === 'car/card' ? live.current.rev().card : live.current.rev().mark, ...s.body }, { wire, wait, waiting: () => set(s.key, { is: 'offline' }) }, stop.signal);
      if (!a) return false;
      jobs.current.delete(s.key);
      if ('health' in a && a.health) live.current.onTable(a.health);
      if (a.is === 'ok') {
        if (s.draft) keepDraft(store(), car, s.draft, null);
        set(s.key, undefined);
        setTold({ n: Date.now(), text: s.text || a.said || 'Сохранено', undo: s.undo?.(a) || null });
        return true;
      }
      // (login: the page is on its way there; what was typed waits here for him)
      set(s.key, a.is === 'changed' ? { is: 'changed' } : a.is === 'value' ? { is: 'wrong', field: a.field, text: a.text } : a.is === 'refused' ? { is: 'refused' } : undefined);
      return false;
    },
    [car],
  );
  /** He gave it up, or goes on typing. */
  const drop = useCallback((key: string) => {
    const j = jobs.current.get(key);
    j?.stop.abort();
    jobs.current.delete(key);
    set(key, undefined);
    if (j) live.current.lost();
  }, []);
  const again = useCallback((key: string) => jobs.current.get(key)?.now(), []);
  const hush = useCallback(() => setTold(null), []);
  return { doing, told, send, drop, again, hush };
}
