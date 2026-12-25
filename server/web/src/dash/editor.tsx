// The editor of one dashboard: the bar with its name and «Отправить в машину», what can be added and the layers on the left, the live picture in the
// middle with the drive, the colours and the check under it, the settings of what is chosen on the right. On a narrow window (a phone) there
// is no drawing: the picture, the colours, the words, and the same bar.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import fonts from 'car:fonts';
import { ArrowLeft, CloudOff, Copy, Ellipsis, History, Redo2, Scale, Send, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getJson, holdLogin, postForm, postTo, toLogin } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Card, DashOne } from './api';
import { DeleteDialog, NoCarDialog, SentDialog, VersionsDialog } from './dialogs';
import { nameOf, partsOf, patch, setDoc, textOfParts } from './edit/doc';
import { whatNow } from './edit/fix';
import { fixed } from './edit/geometry';
import { Stage } from './stage';
import { Canvas } from './ui/canvas';
import { Colors } from './ui/colors';
import { Tool, useWide } from './ui/fields';
import { Inspector } from './ui/inspector';
import { AddPanel, Layers } from './ui/side';
import { SHOW_MS, Transport, useCarState, type View } from './ui/transport';
import { Troubles, VerdictPanel } from './ui/verdict';
import { useEditor, type Editor, type Opened } from './use-editor';
import './dash.css';

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const over = () => !!document.querySelector('[role=dialog],[role=menu]');
const nextName = (name: string) => { const m = /^(.*\S)\s+(\d{1,2})$/.exec(name); return m ? m[1]!.slice(0, 21) + ' ' + (Number(m[2]) + 1) : name.slice(0, 22).trim() + ' 2'; };
const newId = () => 'new-' + Math.random().toString(36).slice(2, 10);

/** info: what the server says of it, null while it has none. */
export function DashEditor({ at, info: first }: { at: Opened; info: DashOne | null }) {
  const go = useNavigate(), wide = useWide(1024);
  const [info, setInfo] = useState(first), [busy, setBusy] = useState(false), [ask, setAsk] = useState<'' | 'sent' | 'same' | 'nocar' | 'delete' | 'versions'>('');
  const [view, setView] = useState<View>(() => ({ playing: !window.matchMedia('(prefers-reduced-motion: reduce)').matches, time: 24000, map: true, warning: false, camera: false, night: false, lamps: false, mode: '', media: true, cold: false, full: false, run: false }));
  // the page keeps its place: only the address becomes the dashboard's own, or its copy's while the server has none
  const ed = useEditor(at, (id, name) => window.history.replaceState(window.history.state, '', id ? '/dash/' + id : '/dash/new?c=' + encodeURIComponent(name) + (at.car ? '&car=' + encodeURIComponent(at.car) : '')));
  const { save } = ed, palette = useRef(ed.doc.palette).current;
  const look = (v: Partial<View>) => setView((o) => ({ ...o, ...v }));

  // what the car has: after each save, and by itself while something is on its way
  const id = save.id, waits = info && ['sent', 'old', 'update'].includes(info.state);
  const refresh = () => { if (id) getJson<DashOne>('/ui/api/dash/' + id).then(setInfo, () => {}); };
  useEffect(() => { if (id && info?.n !== save.n) refresh(); }, [id, save.n]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, waits ? 15000 : 60000); return () => clearInterval(t); }, [id, waits]);

  async function send() {
    if (!ed.verdict.ok) {
      const t = ed.troubles.find((x) => x.bad)!;
      if (t.element) ed.select([t.element]);
      ed.say('Сначала исправьте то, что отмечено красным.');
      document.querySelector('.de-verdict')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    setBusy(true);
    try {
      if (!ed.saver.id) ed.saver.changed();                            // an untouched template: sending it makes it his
      if (!(await ed.saver.flush())) { ed.say(STATE[ed.saver.state]?.[1] || 'Пока не сохранено. Попробуйте ещё раз.'); return; }
      const m = await postForm('/dash/send', { id: ed.saver.id, n: String(ed.saver.n) });
      const now = await getJson<DashOne>('/ui/api/dash/' + ed.saver.id + '?m=' + encodeURIComponent(m || ''));
      setInfo(now);
      if (m === 'sent' || m === 'same') setAsk(m); else if (m === 'e_nocar') setAsk('nocar'); else ed.say(now.message?.text || 'Не получилось отправить. Попробуйте ещё раз.');
    } catch { ed.say('Нет связи с сервером. Приборы сохранены, отправьте чуть позже.'); } finally { setBusy(false); }
  }
  async function copy() {
    setBusy(true);
    try {
      if (!(await ed.saver.flush())) { ed.say(STATE[ed.saver.state]?.[1] || 'Пока не сохранено.'); return; }
      const r = await postTo('/dash/copy', new URLSearchParams({ id: ed.saver.id }));
      if (r.m === 'copied') go(r.path + '?m=copied'); else { const d = await getJson<DashOne>('/ui/api/dash/' + ed.saver.id + '?m=' + (r.m || '')); ed.say(d.message?.text || 'Не получилось.'); }
    } catch { ed.say('Нет связи с сервером. Попробуйте чуть позже.'); } finally { setBusy(false); }
  }
  async function del() {
    setAsk('');
    if (!ed.saver.id) { ed.saver.taken(0); go('/dash'); return; }
    try {
      const m = await postForm('/dash/delete', { id: ed.saver.id });
      if (m === 'deleted') { ed.saver.taken(ed.saver.n); go('/dash?m=deleted'); } else ed.say('Не получилось удалить. Попробуйте ещё раз.');
    } catch { ed.say('Нет связи с сервером. Попробуйте чуть позже.'); }
  }
  async function leave() { if (ed.saver.pending) await Promise.race([ed.saver.flush(), new Promise((r) => setTimeout(r, 1500))]); go('/dash'); }

  // keys by their place, not their letter: ⌘Z is ⌘Z on the Russian layout too
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.defaultPrevented || over()) return;                        // Esc that closed a list closes only the list
    const mod = e.metaKey || e.ctrlKey, t = e.target;
    if (mod && e.code === 'KeyS') { e.preventDefault(); void ed.saver.flush().then((ok) => ok && ed.say('Сохранено. Это происходит само.')); return; }
    if (typing(t) && !(t instanceof HTMLInputElement && t.type === 'range' && mod)) return;
    if (mod) {
      const run: Record<string, () => void> = { KeyZ: () => (e.shiftKey ? ed.redo() : ed.undo()), KeyY: ed.redo };
      if (wide) Object.assign(run, {
        KeyC: () => ed.copy(), KeyX: () => { if (ed.copy()) ed.del(); }, KeyV: () => ed.paste(), KeyD: () => ed.paste(ed.doc.elements.filter((x) => ed.sel.includes(x.id))),
        KeyA: () => ed.select(ed.doc.elements.filter((x) => !fixed(x) && !ed.draft.off.includes(x.id) && !ed.draft.lock.includes(x.id)).map((x) => x.id)),
      });
      // copying words chosen on the page stays the browser's
      if (e.code === 'KeyC' && String(window.getSelection())) return;
      if (run[e.code]) { e.preventDefault(); run[e.code]!(); }
      return;
    }
    if (e.code === 'Space' && !(t instanceof HTMLElement && t.closest('button,a,[role=slider]'))) { e.preventDefault(); look({ playing: !view.playing }); return; }
    if (!wide) return;
    if (e.key === 'Escape') { ed.cancel(); ed.select([]); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (ed.sel.length) { e.preventDefault(); ed.del(); } return; }
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (by && ed.sel.length && !(t instanceof HTMLElement && t.closest('[role=radiogroup],[role=slider],[role=group]:not(.de-room)'))) { e.preventDefault(); const k = e.altKey ? 1 : 10; ed.nudge(by[0] * k, by[1] * k); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);

  const dialogs = (
    <>
      {info && <SentDialog open={ask === 'sent' || ask === 'same'} again={ask === 'same'} onOpenChange={() => setAsk('')} name={ed.doc.name} car={info.car} needApp={info.needApp} />}
      <NoCarDialog open={ask === 'nocar'} onOpenChange={() => setAsk('')} />
      <DeleteDialog open={ask === 'delete'} onOpenChange={() => setAsk('')} name={ed.doc.name} inCar={!!info?.sent} onYes={del} />
      {id && <VersionsDialog open={ask === 'versions'} onOpenChange={() => setAsk('')} id={id} onTake={(d, rev) => { ed.replace(d); ed.say('Версия ' + rev + ' снова в редакторе. Не то? Отмените.'); }} />}
    </>
  );
  const bar = (
    <header className="de-bar">
      <button type="button" className="de-back" aria-label="Ко всем приборам" title="Ко всем приборам" onClick={leave}><ArrowLeft className="size-4" /></button>
      <Name ed={ed} />
      <SaveWord ed={ed} />
      <span className="de-gap-x" />
      <Tool name="Отменить" keys="⌘Z" disabled={!ed.canUndo} onClick={ed.undo}><Undo2 /></Tool>
      <Tool name="Вернуть" keys="⇧⌘Z" disabled={!ed.canRedo} onClick={ed.redo}><Redo2 /></Tool>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" className="de-tool" aria-label="Ещё" title="Ещё"><Ellipsis /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!id || busy} onSelect={copy}><Copy /> Сделать копию</DropdownMenuItem>
          <DropdownMenuItem disabled={!info?.sent} onSelect={() => setAsk('versions')}><History /> Отправленные раньше</DropdownMenuItem>
          <DropdownMenuItem asChild><a href={fonts.notice} target="_blank" rel="noreferrer"><Scale /> Шрифты и лицензии</a></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setAsk('delete')}><Trash2 /> Удалить</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {wide && info && <CarWord info={info} changed={ed.saver.pending} brief />}
      <Button size="sm" disabled={busy || save.state === 'newer'} onClick={send}><Send /> Отправить в машину</Button>
    </header>
  );

  if (!wide) return <Narrow ed={ed} bar={bar} info={info} view={view} look={look} first={palette}>{dialogs}</Narrow>;
  return (
    <div className="de">
      <h1 className="sr-only">Редактор приборов «{ed.doc.name}»</h1>
      {bar}
      <Trouble ed={ed} />
      <Refusal info={info} />
      <div className="de-body">
        <aside className="de-left"><AddPanel ed={ed} /><Layers ed={ed} /></aside>
        <Middle ed={ed} view={view} look={look} first={palette} />
        <aside className="de-right" aria-label="Настройки"><Inspector ed={ed} /></aside>
      </div>
      <p className={cn('de-note', ed.note && 'de-note-on')} role="status">{ed.note?.text}</p>
      {dialogs}
    </div>
  );
}

const ZOOMS = [1, 1.5, 2, 3];
function Middle({ ed, view, look, first }: { ed: Editor; view: View; look: (v: Partial<View>) => void; first: Record<string, string> }) {
  const [zoom, setZoom] = useState(1), i = ZOOMS.indexOf(zoom);
  return (
    <main className="de-mid">
      <Canvas ed={ed} view={view} zoom={zoom} marks onTime={(time) => look({ time: Math.min(SHOW_MS, time) })} />
      <Transport view={view} set={look} doc={ed.doc}>
        <div className="de-zoom">
          <Tool name="Мельче" disabled={i <= 0} onClick={() => setZoom(ZOOMS[i - 1]!)}><ZoomOut /></Tool>
          <button type="button" title="Вписать в окно" onClick={() => setZoom(1)}>{zoom * 100} %</button>
          <Tool name="Крупнее" disabled={i >= ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[i + 1]!)}><ZoomIn /></Tool>
        </div>
      </Transport>
      <div className="de-under">
        <Colors ed={ed} first={first} />
        <div>
          <VerdictPanel ed={ed} />
          <p className="de-fine de-shown">Картинка живая: её рисует тот же код, что и в машине. Чего на ней нет: настоящей карты, ламп и сообщений BMW, яркости экрана.</p>
        </div>
      </div>
    </main>
  );
}

function Name({ ed }: { ed: Editor }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input className="de-title" aria-label="Название приборов" maxLength={24} value={text ?? ed.doc.name} onFocus={() => setText(ed.doc.name)} onChange={(e) => { setText(e.target.value); const n = e.target.value.trim(); if (n) ed.change((d) => setDoc(d, { name: n }), 'name'); }}
      onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} />
  );
}

/** [the word in the bar, the sentence]. */
const STATE: Partial<Record<string, [string, string]>> = {
  saved: ['Сохранено', ''], dirty: ['Сохраняю…', ''], saving: ['Сохраняю…', ''],
  offline: ['Нет связи', 'Нет связи с сервером. Всё нарисованное лежит в этом браузере и сохранится само, когда связь вернётся.'],
  login: ['Нужно войти', 'Вход на сайт закончился. Всё нарисованное лежит в этом браузере: войдите, и оно сохранится.'],
  newer: ['Не сохранено', 'Эти приборы сохранили в другом окне уже после того, как вы открыли их здесь.'],
  gone: ['Удалены', 'Эти приборы удалили в другом окне. То, что нарисовано здесь, можно сохранить копией.'],
  bad: ['Не сохранено', ''],
};
function SaveWord({ ed }: { ed: Editor }) {
  const { save } = ed, w = !save.id && save.state === 'saved' ? 'Ещё не сохранено' : STATE[save.state]![0], bad = !['saved', 'dirty', 'saving'].includes(save.state);
  return <span className={cn('de-saved', bad && 'de-saved-bad')} role="status" title={!save.id && save.state === 'saved' ? 'Сохранится само, как только вы что-нибудь измените или отправите' : undefined}>{bad && <CloudOff className="size-3.5" />}{w}</span>;
}

/** What stands between him and a saved drawing, with the ways out. */
function Trouble({ ed }: { ed: Editor }) {
  const { save, saver } = ed, [busy, setBusy] = useState(false);
  if (['saved', 'dirty', 'saving'].includes(save.state)) return null;
  const run = (f: () => Promise<unknown>) => () => { setBusy(true); f().catch(() => ed.say('Не получилось. Попробуйте ещё раз.')).finally(() => setBusy(false)); };
  const asCopy = run(async () => {
    // two of one name side by side would not be told apart
    if (save.state === 'newer') ed.change((d) => setDoc(d, { name: nextName(d.doc.name) }));
    if (!(await saver.asCopy(newId()))) ed.say(saver.text);
  });
  const take = run(async () => { const d = await getJson<DashOne>('/ui/api/dash/' + saver.id); ed.replace(d.doc, d.n); });
  return (
    <div className="de-trouble" role="alert">
      <span>{save.state === 'bad' ? save.text : STATE[save.state]![1]}{!save.kept && ' Браузер не дал сохранить копию: не закрывайте это окно.'}</span>
      {save.state === 'newer' && <><Button size="xs" variant="outline" disabled={busy} onClick={take}>Взять ту версию</Button><Button size="xs" disabled={busy} onClick={asCopy}>Сохранить мою копией</Button></>}
      {save.state === 'gone' && <Button size="xs" disabled={busy} onClick={asCopy}>Сохранить копией</Button>}
      {save.state === 'login' && <Button size="xs" onClick={() => { holdLogin(null); toLogin(true); }}>Войти</Button>}
      {save.state === 'offline' && <Button size="xs" variant="outline" onClick={() => saver.wake()}>Проверить сейчас</Button>}
    </div>
  );
}

/** The car took them and gave them up: why, and what to do about it. */
function Refusal({ info }: { info: DashOne | null }) {
  if (!info || info.state !== 'refused') return null;
  return <p className="de-trouble de-refused" role="status"><span>{info.text}. {whatNow(info.why)}</span></p>;
}

const DOT: Record<Card['state'], string> = { nocar: '', draft: '', update: 'warn', sent: 'wait', car: 'ok', on: 'ok', old: 'wait', refused: 'bad' };
/** brief: the reason of a refusal stands in the line under the bar (Refusal). */
export function CarWord({ info, changed, brief }: { info: Card; changed?: boolean; brief?: boolean }) {
  const [head, tail] = (brief && info.state === 'refused' ? 'Машина отказалась' : info.text).split(' · ');
  return (
    <span className="dash-state" title={tail}>
      <i className={'dash-dot dash-dot-' + (DOT[info.state] || 'none')} />{head}{info.sent && (info.edited || changed) ? <em> · правки не отправлены</em> : null}
    </span>
  );
}

/* ---------- a phone ---------- */

function Narrow({ ed, bar, info, view, look, first, children }: { ed: Editor; bar: React.ReactNode; info: DashOne | null; view: View; look: (v: Partial<View>) => void; first: Record<string, string>; children: React.ReactNode }) {
  // a field once here stays, though he has emptied it to write anew
  const was = useRef(new Set<string>()).current;
  const words = ed.doc.elements.flatMap((e) => (e.type !== 'text' ? [] : partsOf(String(e.text ?? '')).flatMap((p, i, all) => {
    const key = e.id + ' ' + i;
    if (!('text' in p) || !(was.has(key) || /[\p{L}\d]/u.test(p.text))) return [];
    was.add(key);
    return [{ key, e, said: p.text, of: all.length, write: (v: string) => textOfParts(all.map((q, j) => (j === i ? { text: v.replace(/[{}]/g, '') || ' ' } : q))) }];
  })));
  return (
    <div className="de-narrow">
      {bar}
      <Trouble ed={ed} />
      <Refusal info={info} />
      <div className="de-pinned">
        <Stage layout={ed.layout} playing={view.playing} time={view.time} map={view.map} warning={view.warning ? 'amber' : ''} camera={view.camera} night={view.night} state={useCarState(view)} lamps={view.lamps} onTime={(time) => look({ time })} />
      </div>
      <Transport view={view} set={look} doc={ed.doc} />
      {info && <p className="de-narrow-state"><CarWord info={info} changed={ed.saver.pending} brief /></p>}
      {ed.troubles.some((t) => t.bad) && <section><h2 className="de-h">Надо исправить</h2><Troubles ed={ed} list={ed.troubles.filter((t) => t.bad)} /></section>}
      <Colors ed={ed} first={first} />
      {words.length > 0 && (
        <section>
          <h2 className="de-h">Надписи</h2>
          {words.map((w) => (
            <label key={w.key} className="de-said">
              {w.of > 1 && <span>{nameOf(w.e)}</span>}
              <input className="de-line" aria-label="Надпись" value={w.said === ' ' ? '' : w.said} maxLength={60} onChange={(v) => ed.change((d) => patch(d, w.e.id, { text: w.write(v.target.value) }), w.key + ' words')} />
            </label>
          ))}
        </section>
      )}
      <p className="de-fine">Двигать и добавлять приборы удобно мышью: откройте эту страницу на компьютере. Здесь можно посмотреть, поменять цвета и надписи, отправить в машину.</p>
      <p className={cn('de-note', ed.note && 'de-note-on')} role="status">{ed.note?.text}</p>
      {children}
    </div>
  );
}
