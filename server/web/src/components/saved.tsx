import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, TriangleAlert, X } from 'lucide-react';
import type { Doing, Saver } from '@/lib/use-car-save';
import { glue } from '@/lib/car-set';
import { Note } from '@/components/common';
import { Button } from '@/components/ui/button';

/**
 * What was saved, and the way back. It stays until the next change or the cross: «Отменить» must not run away. In the body: the page's own
 * entrance (.rise) would otherwise be what it is fixed to.
 */
export function SavedBar({ save }: { save: Saver }) {
  const { told, hush, drop, again } = save, back = save.doing.undo;
  // (an undo has no form of its own: what stands in its way is said here)
  const bad = !back || back.is === 'sending' ? null : back.is === 'offline' ? 'Нет связи. Отменю, когда вернётся. Не закрывайте страницу.' : back.is === 'changed' ? 'Отменить не вышло: это уже поменяли в другом месте.' : 'Отменить не вышло: сервер не принял. Обновите страницу.';
  const text = bad || (told && glue(told.text)), act = bad ? (back!.is === 'offline' ? { label: 'Повторить', run: () => again('undo') } : null) : told?.undo ? { label: 'Отменить', run: told.undo } : null;
  return createPortal(
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 lg:bottom-6 lg:pl-60">
      {text && (
        <div key={told?.n || 'undo'} className="rise bg-popover border-input pointer-events-auto flex max-w-xl min-w-0 items-center gap-1 rounded-md border py-1 pr-1 pl-4 shadow-[0_12px_40px_#000a]">
          {bad ? <TriangleAlert className="text-warn mr-2 size-4 shrink-0" aria-hidden /> : <Check className="text-ok mr-2 size-4 shrink-0" aria-hidden />}
          <span className="min-w-0 py-2 text-sm leading-snug break-words text-white">{text}</span>
          {act && (
            <Button variant="ghost" className="text-primary hover:text-primary ml-2 h-11 px-3" onClick={act.run}>
              {act.label}
            </Button>
          )}
          <Button variant="ghost" className="text-muted-foreground size-11" aria-label="Закрыть" onClick={() => (bad ? drop('undo') : hush())}>
            <X />
          </Button>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** What stands in the way of a change, under its form. typed: something was typed that must not be lost. */
export function Trouble({ d, again, typed = true, changed }: { d: Doing | undefined; again: () => void; typed?: boolean; changed?: string }) {
  if (!d || d.is === 'sending') return null;
  if (d.is === 'offline')
    return (
      <Note tone="warn" title="Нет связи с сервером">
        <span className="block">{typed ? 'Введённое сохранено в этом браузере. Пока эта страница открыта, отправлю само, как только связь вернётся.' : 'Отправлю, как только связь вернётся. Не закрывайте страницу.'}</span>
        <Button variant="outline" size="sm" className="text-foreground mt-2.5 h-11 sm:h-9" onClick={again}>
          Попробовать сейчас
        </Button>
      </Note>
    );
  if (d.is === 'changed') return <Note tone="warn" title="Это уже поменяли в другом месте">{changed || 'Проверьте, что получилось, и сохраните ещё раз, если нужно.'}</Note>;
  if (d.is === 'wrong') return <Note tone="warn">{d.text}</Note>;
  return (
    <Note tone="warn" title="Сервер не принял изменение">
      Обновите страницу и попробуйте ещё раз.{typed && ' Введённое останется здесь.'}
    </Note>
  );
}

/** «Сохраняю…» only when it takes a while: most answers come at once, and a word that flashes by is noise. */
export function useSlow(on: boolean, ms = 400): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!on) return;
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return slow;
}
