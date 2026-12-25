// The editor's one state: the drawing with its undo, what is chosen, what the checker says, the picture to draw, and the saving. The page's parts
// (canvas, layers, inspector, colours) read it and change the drawing by change(), or live() and settle() while a pointer is down.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import dash from 'car:dash';
import { holdLogin } from '@/lib/api';
import { clip, dropCopy, keepCopy, left, saveDash } from './api';
import { PLATE, clone, editFits, fileOf, insert, onlySpeed, openFile, remove, same, toggle, visible, type Doc, type Draft, type Element } from './edit/doc';
import { load, pictureOf, said } from './edit/fix';
import * as H from './edit/history';
import { moveBy } from './edit/geometry';
import { Saver, type SaveState } from './edit/saver';
import { picture } from './player';

export interface Opened {
  /** '' while the server has none. */
  id: string;
  n: number;
  car: string;
  file: Doc;
  /** Changes this browser still had: put on top of the file, as a step that can be undone. */
  copy?: Doc | null;
  /** The copy's name while there is no id. */
  name: string;
  /** The server's is newer than what the copy was made from: he is asked at once. */
  newer?: boolean;
}
export interface SaveInfo { state: SaveState; text: string; id: string; n: number; kept: boolean }

const thumbKey = (d: Doc) => { const { name, rev, id, thumb, edit, ...rest } = d; void name; void rev; void id; void thumb; void edit; return JSON.stringify(rest); };

/** onPlace(id, name): where the drawing is to be found from now on: the server's id, or while there is none the name of this browser's copy. */
export function useEditor(at: Opened, onPlace: (id: string, name: string) => void) {
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const hist = useRef<H.Hist<Draft>>(null as never);
  if (!hist.current) {
    hist.current = H.start(openFile(at.file));
    if (at.copy) hist.current = H.set(hist.current, openFile(at.copy));
  }
  const [sel, setSel] = useState<string[]>([]), [note, setNote] = useState<{ text: string; n: number } | null>(null);
  const [save, setSave] = useState<SaveInfo>({ state: at.copy ? 'dirty' : 'saved', text: '', id: at.id, n: at.n, kept: true });
  const io = useRef({ onPlace, alive: true, place: at.id });
  io.current.onPlace = onPlace;

  // little pictures by what they show: undoing back to a drawing does not make another one, and the file stays the same file
  const thumbs = useRef(new Map<string, string | null>());
  const firstThumb = useRef(false);
  if (!firstThumb.current) { firstThumb.current = true; if (typeof at.file.thumb === 'string') thumbs.current.set(thumbKey(visible(openFile(at.file))), at.file.thumb); }
  const now = () => hist.current.now;

  async function withThumb(): Promise<Doc> {
    const d = now(), doc = visible(d), k = thumbKey(doc);
    if (!thumbs.current.has(k) && dash.check(doc).ok) {
      let t: string | null = null;
      try {
        const layout = dash.compile(doc).layout, map = doc.elements.some((e) => e.type === 'map' || e.type === 'rim');
        const o = { width: dash.THUMB[0], type: 'image/png' as const };
        t = await picture({ layout }, { ...o, map });
        if (t.length > dash.LIMITS.thumb! && map) t = await picture({ layout }, o);
        if (t.length > dash.LIMITS.thumb!) t = null;
      } catch { t = null; }                          // a browser without WebGL: the car's list shows the name alone
      if (thumbs.current.size > 40) thumbs.current.clear();
      thumbs.current.set(k, t);
    }
    const thumb = thumbs.current.get(k) || null, file = fileOf(d, thumb);
    return thumb && JSON.stringify(file).length * 1.1 > dash.LIMITS.bytes! ? fileOf(d) : file;
  }

  const [saver] = useState(() => new Saver({
    save: (id, base, car, doc) => saveDash(id, base, car, doc),
    file: withThumb,
    draft: () => fileOf(now()),
    keep: keepCopy,
    drop: dropCopy,
    tell: ({ name, ...s }) => {
      const I = io.current, place = s.id || name;
      if (!I.alive) return;
      setSave(s);
      // a new drawing is found again after F5 or the login page, which come back to this address: by its copy, as soon as there is one
      if (place !== I.place && (s.id || s.kept)) { I.place = place; I.onPlace(s.id, name); }
    },
    timer: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
  }, { id: at.id, n: at.n, car: at.car, name: at.name }));

  useEffect(() => {
    io.current.alive = true;
    saver.open();
    if (at.copy) saver.changed();
    if (at.newer) { saver.state = 'newer'; saver.changed(); }
    // the page is not thrown to the login page in the middle of drawing: the next save says «войдите снова», and the copy is here
    holdLogin(() => {});
    const wake = () => saver.wake(), away = (e: BeforeUnloadEvent) => { if (saver.pending && !saver.kept) e.preventDefault(); }, hide = () => { if (saver.pending) void saver.flush(); };
    window.addEventListener('online', wake); window.addEventListener('focus', wake);
    window.addEventListener('beforeunload', away); window.addEventListener('pagehide', hide);
    return () => {
      io.current.alive = false;
      holdLogin(null);
      window.removeEventListener('online', wake); window.removeEventListener('focus', wake);
      window.removeEventListener('beforeunload', away); window.removeEventListener('pagehide', hide);
      left(saver.close());
    };
    // one editor, one dashboard: the page makes another for another one
  }, []);

  function put(h: H.Hist<Draft>, step: boolean) {
    const was = hist.current;
    hist.current = h;
    if (step && (was.base ?? was.now) !== h.now) saver.changed();
    redraw();
  }
  const say = (text: string) => setNote((o) => ({ text, n: (o?.n || 0) + 1 }));
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  const draft = hist.current.now, doc = draft.doc;
  const verdict = useMemo(() => dash.check(visible(draft)), [draft]);
  const troubles = useMemo(() => said(doc, verdict), [doc, verdict]);
  const alive = sel.filter((id) => id === PLATE || doc.elements.some((e) => e.id === id));
  const shown = alive.filter((id) => doc.elements.some((e) => e.id === id && e.when)).join(' ');
  // the same drawing is the same object, else the picture would be drawn again at every click
  const last = useRef<{ key: string; layout: object } | null>(null);
  const layout = useMemo(() => {
    const l = pictureOf(draft, verdict, shown ? shown.split(' ') : []);
    if (!l) return last.current ? last.current.layout : dash.compile(dash.blank()).layout;
    const key = JSON.stringify(l);
    if (last.current?.key !== key) last.current = { key, layout: l };
    return last.current!.layout;
  }, [draft, verdict, shown]);

  const change = (next: Draft | ((d: Draft) => Draft), tag = '') => put(H.set(hist.current, typeof next === 'function' ? next(now()) : next, tag, Date.now()), true);

  return {
    draft, doc, verdict, troubles, layout, save, saver, note, say,
    load: load(doc, verdict.cost),
    sel: alive,
    one: alive.length === 1 && alive[0] !== PLATE ? doc.elements.find((e) => e.id === alive[0]) || null : null,
    select: (ids: string[]) => setSel(ids),
    now, change,
    live: (d: Draft) => put(H.live(hist.current, d), false),
    settle: () => put(H.settle(hist.current), true),
    cancel: () => put(H.drop(hist.current), false),
    undo: () => put(H.undo(hist.current), true),
    redo: () => put(H.redo(hist.current), true),
    canUndo: hist.current.past.length > 0 || hist.current.base !== null,
    canRedo: hist.current.next.length > 0,

    /** The server's own version put in place of ours: «Взять её», or an older one from the list. taken: it is what the server has. */
    replace(file: Doc, taken?: number) {
      const d = openFile(file);
      if (same(d, now())) { if (taken !== undefined) saver.taken(taken); return; }
      if (taken === undefined) { change(d); return; }
      if (typeof file.thumb === 'string') thumbs.current.set(thumbKey(visible(d)), file.thumb);
      put(H.set(hist.current, d), false);
      saver.taken(taken);
    },
    del(ids: string[] = alive) {
      const d = remove(now(), ids.filter((id) => id !== PLATE));
      if (ids.includes(PLATE)) say('Предупреждение убрать нельзя: оно всегда поверх приборов.');
      else if (ids.some((id) => onlySpeed(now(), id))) say('Скорость удалить нельзя: без неё приборы не показываются.');
      if (d.doc.elements.length !== doc.elements.length) { change(d); setSel([]); }
    },
    copy(ids: string[] = alive) { const l = now().doc.elements.filter((e) => ids.includes(e.id)); if (l.length) { clip.put(clone(l)); say(l.length === 1 ? 'Скопировано' : 'Скопировано: ' + l.length); } return l.length > 0; },
    paste(list: Element[] = clip.get() as Element[]) {
      const r = insert(now(), list);
      if (!r.ids.length) { if (list.length) say(list.some((e) => e && (e.type === 'map' || e.type === 'rim')) ? 'Карта может быть только одна.' : 'Вставить нечего.'); return; }
      change(r.draft); setSel(r.ids);
    },
    hide(id: string) {
      const d = now();
      if (!d.off.includes(id) && onlySpeed(d, id)) { say('Скорость спрятать нельзя: без неё приборы не показываются.'); return; }
      const n = { ...d, off: toggle(d.off, id) };
      if (!editFits(n)) { say('Спрятанного слишком много: удалите лишнее.'); return; }
      change(n);
    },
    lock(id: string) { const n = { ...now(), lock: toggle(now().lock, id) }; if (editFits(n)) change(n); },
    nudge(dx: number, dy: number) { const ids = alive.filter((id) => !now().lock.includes(id)); if (ids.length) change((d) => moveBy(d, ids, dx, dy), 'nudge ' + ids.join()); },
  };
}
export type Editor = ReturnType<typeof useEditor>;
