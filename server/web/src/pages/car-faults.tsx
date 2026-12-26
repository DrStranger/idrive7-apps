import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Fault, Faults } from '@/lib/types';
import { dayMonth, isNum, longDate, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

// The list behind «Сохранённых ошибок» (server/lib/faults.js), folded: by control unit in the server's order, what is gone below. The words
// are those of the old page (server/lib/bmw_text.js LABEL.faults*). BMW's list and what the car read itself are one list here; where BMW is not
// connected it stands alone (car.tsx).

const CARE = { show: 'показать мастеру', soon: 'не откладывать' } as const;
const SURE = { known: 'по описанию BMW-сообщества', likely: 'похоже на это, точно не подтверждено' } as const;
const NONE = 'Расшифровки нет', WAIT = 'Ищу, что это значит';

const sureOf = (x: Fault) => (x.sure === null ? NONE : x.by === 'bmw' ? 'по описанию BMW' : SURE[x.sure] + (x.by === 'claude' ? ', нашёл Claude' : ''));
/** The server lets through only https addresses; anything else gets no link here either. */
const linksOf = (x: Fault) => x.src.filter((u) => /^https:\/\/[^/]/.test(u));
const hostOf = (u: string) => u.replace(/^https:\/\/(www\.)?/, '').replace(/\/.*$/, '');

/** BMW cut the list off: what is not here is not known, and that is not «nothing». */
const cutOf = (d: Faults) =>
  d.whole ? null : 'BMW прислал не все коды' + (isNum(d.n) && d.items.length < d.n ? ': ' + d.items.length + ' из ' + d.n : '') + '. Что в остальных, неизвестно.';
const awayOf = (d: Faults) => (isNum(d.car_at) ? 'Уже не в памяти' : 'Больше не сообщает');
const backOf = (x: Fault) => (isNum(x.back) ? 'вернулась ' + dayMonth(x.back) + (x.backs > 1 ? ' (уже ' + x.backs + '-й раз)' : '') : null);

/** The car's own reading is the newer one, or the only one. */
const ownOf = (d: Faults) => isNum(d.car_at) && (!isNum(d.at) || d.car_at >= d.at);
/** Whose the list is and of when, the newer first; BMW's only while it is newer or some entry stands on it alone. */
function sourcesOf(d: Faults, date: (ms: number) => string): string {
  if (!isNum(d.car_at)) return isNum(d.at) ? 'Данные на ' + date(d.at) : '';
  const car = 'Прочитано в машине ' + date(d.car_at), bmw = isNum(d.at) && (!ownOf(d) || d.items.some((x) => x.from === 'bmw')) ? 'По данным BMW, ' + date(d.at) : null;
  return (ownOf(d) ? [car, bmw] : [bmw, car]).filter(Boolean).join('. ');
}
/** Not on what the car says «now» of an entry: that is a mark in its line. */
const toldOf = (d: Faults, x: Fault) =>
  !isNum(d.car_at) || isNum(x.last) || x.now === true ? null : x.now === false ? 'сейчас нет' : x.from !== 'bmw' && isNum(x.seen_car) ? 'видели в машине ' + dayMonth(x.seen_car) : 'только по данным BMW';
function wipedOf(d: Faults): string | null {
  const c = d.cleared;
  if (!c) return null;
  const what = c.n ? c.n + ' ' + plural(c.n, 'запись', 'записи', 'записей') : c.units + ' ' + plural(c.units, 'блок', 'блока', 'блоков');
  const back = !c.n || !isNum(c.back) ? '' : c.back === 0 ? ', ничего не вернулось' : ', ' + plural(c.back, 'вернулась', 'вернулось', 'вернулось') + ' ' + c.back;
  return 'Сброшено ' + longDate(c.at) + ': ' + what + back + '.';
}
/** How many control units did not say what they remember: with one of them it is never «нет». */
const silentOf = (d: Faults) => (d.car_units ? d.car_units.refused + d.car_units.silent : 0);
/** The airbags, the brakes, the steering among them: named in the closed line already (the first of the names are theirs). */
function muteOf(d: Faults): string {
  const names = (d.car_units?.names ?? []).slice(0, d.car_units?.grave?.length ?? 0);
  return names.length ? plural(names.length, 'не ответил', 'не ответили', 'не ответили') + ': ' + names.join(', ') : '';
}
function deafOf(d: Faults): string | null {
  const n = silentOf(d);
  if (n <= 0) return null;
  const names = (d.car_units?.names ?? []).slice(0, 4), who = names.length ? ': ' + names.join(', ') + (n > names.length ? ' и ещё ' + (n - names.length) : '') : ' ' + n + ' ' + plural(n, 'блок', 'блока', 'блоков');
  return plural(n, 'Не ответил', 'Не ответили', 'Не ответили') + who + '. Что в ' + (n === 1 ? 'нём' : 'них') + ', неизвестно.';
}

/** By control unit, in the order the server gives. */
function byUnit(list: Fault[]): Fault[][] {
  const units = new Map<number, Fault[]>();
  list.forEach((x) => units.set(x.unit, [...(units.get(x.unit) ?? []), x]));
  return [...units.values()];
}

/** As text for a mechanic: no VIN, nothing of the owner. */
function plain(d: Faults): string {
  const rows = (list: Fault[]) =>
    byUnit(list).flatMap((l) => [
      l[0].unit_name + (l[0].unit_short ? ' (' + l[0].unit_short + ')' : ''),
      ...l.map((x) => '  ' + x.code + ': ' + [x.title ? x.title + ' (' + sureOf(x) + ')' : NONE.toLowerCase(), x.now === true && !isNum(x.last) ? 'есть сейчас' : toldOf(d, x), backOf(x)].filter(Boolean).join('; ')),
    ]);
  const head = isNum(d.car_at) ? ['Память ошибок', sourcesOf(d, longDate)] : ['Память ошибок по данным BMW на ' + longDate(d.at)];
  return [...head, wipedOf(d), cutOf(d), silentOf(d) > 0 ? 'Прочитано не всё.' : null, deafOf(d), ...rows(d.items), ...(d.gone.length ? [awayOf(d) + ':', ...rows(d.gone)] : [])].filter((s) => s !== null).join('\n');
}

/** busy: the server is looking for what nobody has explained yet */
function Row({ d, x, busy }: { d: Faults; x: Fault; busy: boolean }) {
  const links = linksOf(x), wait = busy && x.wait;
  return (
    <li className="min-w-0 border-t py-3 first:border-t-0">
      <p className={cn('text-sm', !x.title && 'text-muted-foreground')}>
        {x.title ?? (wait ? WAIT : (x.text ?? NONE))}
        {x.now === true && !isNum(x.last) && <span className="text-foreground ml-2 text-xs">· есть сейчас</span>}
        {x.care && <span className={cn('ml-2 text-xs', x.care === 'soon' && 'text-warn')}>· {CARE[x.care]}</span>}
        {x.fresh && <span className="text-primary ml-2 text-xs">· новая</span>}
      </p>
      {x.title && x.text && <p className="text-muted-foreground mt-1 text-sm">{x.text}</p>}
      <p className="text-faint mt-1.5 text-xs">
        <span className="font-mono">{x.code}</span>
        {toldOf(d, x) && ' · ' + toldOf(d, x)}
        {!wait && ' · ' + sureOf(x)}
        {backOf(x) && ' · ' + backOf(x)} · впервые увидели {dayMonth(x.first)}
        {isNum(x.last) && ' · последний раз ' + dayMonth(x.last)}
        {links.map((u) => (
          <span key={u}>
            {' · '}
            <a href={u} target="_blank" rel="noreferrer noopener" className="hover:text-foreground underline underline-offset-2">
              {hostOf(u)}
            </a>
          </span>
        ))}
      </p>
    </li>
  );
}

function Units({ d, list, busy = false }: { d: Faults; list: Fault[]; busy?: boolean }) {
  return byUnit(list).map((l) => (
    <div key={l[0].unit} className="mt-5 min-w-0 break-words">
      <h4 className="text-[13px]">
        {l[0].unit_name}
        {l[0].unit_short && <span className="text-faint ml-2 text-xs">{l[0].unit_short}</span>}
      </h4>
      <ul className="mt-1">
        {l.map((x) => (
          <Row key={x.id} d={d} x={x} busy={busy} />
        ))}
      </ul>
    </div>
  ));
}

function Fold({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button className="text-muted-foreground hover:text-foreground -ml-1 flex min-h-11 cursor-pointer items-center gap-2 px-1 text-[13px]">
          {title} <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function FaultList({ d }: { d: Faults }) {
  const [copied, setCopied] = useState(false);
  const n = d.items.length, soon = d.items.filter((x) => x.care === 'soon').length, cut = cutOf(d), part = silentOf(d) > 0, mute = muteOf(d);
  const copy = () => navigator.clipboard.writeText(plain(d)).then(() => setCopied(true), () => setCopied(false));
  return (
    <div className="mt-6 max-w-3xl">
      <Fold
        title={
          <span>
            {n > 0 ? 'Что за ошибки · ' + n + ' ' + plural(n, 'запись', 'записи', 'записей') : part ? 'Память ошибок: прочитано не всё' : 'Память ошибок: записей нет'}
            {soon > 0 && <span className="text-warn"> · не откладывать: {soon}</span>}
            {part && n > 0 && ' · прочитано не всё'}
            {mute && <span className="text-warn"> · {mute}</span>}
          </span>
        }
      >
        <p className="text-muted-foreground text-sm">
          {sourcesOf(d, longDate) && sourcesOf(d, longDate) + '. '}
          {n > 0 && 'Запись в памяти ещё не поломка: блоки помнят и старое, например разряженный аккумулятор или рывок связи.'}
          {d.items.some((x) => x.now === true) && ' «Есть сейчас» значит, что блок видел неисправность, когда память читали. Остальное блоки только помнят.'}
        </p>
        {[wipedOf(d), cut, deafOf(d), n > 0 || !isNum(d.car_at) ? null : part ? 'Блоки, которые ответили, ошибок не помнят.' : d.whole ? 'Ошибок в памяти нет.' : null].map((s) => s && <p key={s} className="mt-3 text-sm">{s}</p>)}
        <Units d={d} list={d.items} busy={d.busy} />
        {(d.busy || d.why) && <p className="text-muted-foreground mt-4 text-sm">{d.busy ? 'Ищу расшифровку новых кодов…' : d.why}</p>}
        {d.gone.length > 0 && (
          <div className="mt-4">
            <Fold title={awayOf(d) + ' · ' + d.gone.length}>
              <Units d={d} list={d.gone} />
            </Fold>
          </div>
        )}
        <Button variant="outline" className="mt-5 h-11" onClick={copy}>
          {copied ? 'Скопировано' : 'Скопировать список'}
        </Button>
      </Fold>
    </div>
  );
}
