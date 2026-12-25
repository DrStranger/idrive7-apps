// The left column: what can be added, and the layers from the top one down.
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowRightLeft, Boxes, ChevronDown, CircleGauge, CornerUpRight, Eye, EyeOff, Grip, Lock, LockOpen, Map as MapIcon, Music, Orbit, Route, Square, Thermometer, TriangleAlert, Type, Wind, Gauge } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ADD, add, type Way } from '../edit/catalog';
import { PLATE, layerName, onlySpeed, reorder } from '../edit/doc';
import { sayWhen } from '../edit/when';
import type { Editor } from '../use-editor';

const ICON: Record<string, typeof Type> = {
  speed: CircleGauge, rpm: Gauge, gear: ArrowRightLeft, temp: Thermometer, boost: Wind, gball: Orbit, map: MapIcon, trip: Route, media: Music, turn: CornerUpRight, text: Type, shape: Square, icon: Boxes,
};

export function AddPanel({ ed }: { ed: Editor }) {
  const put = (w: Way) => { const r = add(ed.now(), w); if ('why' in r) ed.say(r.why); else { ed.change(r.draft); ed.select(r.ids); } };
  return (
    <section aria-label="Добавить">
      <h2 className="de-h">Добавить</h2>
      <div className="de-add">
        {ADD.map((a) => {
          const I = ICON[a.id] || Type, face = <><I className="size-4" strokeWidth={1.6} /><span>{a.name}</span></>;
          if (a.ways.length === 1) return <button key={a.id} type="button" onClick={() => put(a.ways[0]!)}>{face}</button>;
          return (
            <DropdownMenu key={a.id}>
              <DropdownMenuTrigger asChild><button type="button">{face}<ChevronDown className="de-more size-3" /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">{a.ways.map((w) => <DropdownMenuItem key={w.name} onSelect={() => put(w)}>{w.name}</DropdownMenuItem>)}</DropdownMenuContent>
            </DropdownMenu>
          );
        })}
      </div>
    </section>
  );
}

export function Layers({ ed }: { ed: Editor }) {
  const list = [...ed.doc.elements].reverse(), [drag, setDrag] = useState<string | null>(null), [at, setAt] = useState<number | null>(null);
  // chosen on the picture: its row comes into sight
  const ul = useRef<HTMLUListElement>(null), first = ed.sel[0];
  useEffect(() => { if (first) ul.current?.querySelector('.de-on')?.scrollIntoView({ block: 'nearest' }); }, [first]);
  const wrong = new Map<string, boolean>();
  ed.troubles.forEach((t) => { if (t.element) wrong.set(t.element, wrong.get(t.element) || t.bad); });
  const pick = (id: string, many: boolean) => ed.select(many ? (ed.sel.includes(id) ? ed.sel.filter((x) => x !== id) : [...ed.sel, id]) : [id]);
  // `at`: the gap above the row of that number, from the top of the list
  const over = (e: DragEvent, i: number) => { if (!drag) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setAt(e.clientY < r.top + r.height / 2 ? i : i + 1); };
  const drop = () => {
    if (drag && at !== null) {
      const ids = ed.sel.includes(drag) ? ed.sel.filter((x) => x !== PLATE) : [drag];
      // counted from the bottom among those that stay, as the file has them
      ed.change(reorder(ed.now(), ids, list.slice(at).filter((e) => !ids.includes(e.id)).length));
    }
    setDrag(null); setAt(null);
  };
  return (
    <section aria-label="Слои" className="de-layers">
      <h2 className="de-h">Слои <span>{list.length}</span></h2>
      <ul ref={ul} onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={drop}>
        <li className={cn('de-layer', ed.sel.includes(PLATE) && 'de-on')}>
          <TriangleAlert className="size-3.5 text-warn" strokeWidth={1.8} />
          <button type="button" className="de-layer-name" aria-pressed={ed.sel.includes(PLATE)} onClick={() => ed.select([PLATE])}>Предупреждение</button>
          {wrong.has(PLATE) ? <i className={cn('de-dot', wrong.get(PLATE) && 'de-dot-bad')} title="Есть замечание" /> : null}
          <span className="de-always" title="Предупреждения машины всегда поверх приборов, убрать их нельзя">всегда сверху</span>
        </li>
        {list.map((e, i) => {
          const off = ed.draft.off.includes(e.id), lock = ed.draft.lock.includes(e.id), name = layerName(ed.doc, e.id), on = ed.sel.includes(e.id);
          return (
            <li key={e.id} className={cn('de-layer', on && 'de-on', off && 'de-off', drag === e.id && 'de-dragged', at === i && 'de-gap', at === i + 1 && i === list.length - 1 && 'de-gap-end')} draggable
              onDragStart={(v) => { v.dataTransfer.effectAllowed = 'move'; v.dataTransfer.setData('text/plain', name); setDrag(e.id); }} onDragEnd={() => { setDrag(null); setAt(null); }} onDragOver={(v) => over(v, i)}>
              <Grip className="de-grip size-3.5" strokeWidth={1.4} />
              <button type="button" className="de-layer-name" aria-pressed={on} title={e.when ? name + ' · ' + sayWhen(e.when) : name} onClick={(v) => pick(e.id, v.shiftKey || v.metaKey || v.ctrlKey)}
                onKeyDown={(v) => { if (v.altKey && (v.key === 'ArrowUp' || v.key === 'ArrowDown')) { v.preventDefault(); ed.change((d) => reorder(d, [e.id], v.key === 'ArrowUp' ? 'up' : 'down')); } }}>
                {name}
              </button>
              {e.when && <span className="de-if" title={sayWhen(e.when)}>иногда</span>}
              {wrong.has(e.id) ? <i className={cn('de-dot', wrong.get(e.id) && 'de-dot-bad')} title={wrong.get(e.id) ? 'Есть ошибка' : 'Есть замечание'} /> : null}
              <button type="button" className={cn('de-eye', lock && 'de-kept')} aria-pressed={lock} aria-label={(lock ? 'Снять замок: ' : 'Запереть: ') + name} title={lock ? 'Снять замок' : 'Запереть, чтобы не сдвинуть случайно'} onClick={() => ed.lock(e.id)}>{lock ? <Lock /> : <LockOpen />}</button>
              <button type="button" className={cn('de-eye', off && 'de-kept')} aria-pressed={off} disabled={!off && onlySpeed(ed.draft, e.id)} aria-label={(off ? 'Показать: ' : 'Спрятать: ') + name} title={off ? 'Показать' : 'Спрятать: в машину не попадёт'} onClick={() => ed.hide(e.id)}>{off ? <EyeOff /> : <Eye />}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
