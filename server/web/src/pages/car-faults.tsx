import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Fault, Faults } from '@/lib/types';
import { dayMonth, isNum, longDate, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

// The list behind «Сохранённых ошибок» (server/lib/faults.js), folded: by control unit in the server's order, what is gone below. The words
// are those of the old page (server/lib/bmw_text.js LABEL.faults*).

const CARE = { show: 'показать мастеру', soon: 'не откладывать' } as const;
const SURE = { known: 'по описанию BMW-сообщества', likely: 'похоже на это, точно не подтверждено' } as const;
const NONE = 'Расшифровки нет', WAIT = 'Ищу, что это значит';

const sureOf = (x: Fault) => (x.sure === null ? NONE : SURE[x.sure] + (x.by === 'claude' ? ', нашёл Claude' : ''));
/** The server lets through only https addresses; anything else gets no link here either. */
const linksOf = (x: Fault) => x.src.filter((u) => /^https:\/\/[^/]/.test(u));
const hostOf = (u: string) => u.replace(/^https:\/\/(www\.)?/, '').replace(/\/.*$/, '');

/** BMW cut the list off: what is not here is not known, and that is not «nothing». */
const cutOf = (d: Faults) =>
  d.whole ? null : 'BMW прислал не все коды' + (isNum(d.n) && d.items.length < d.n ? ': ' + d.items.length + ' из ' + d.n : '') + '. Что в остальных, неизвестно.';
const backOf = (x: Fault) => (isNum(x.back) ? 'вернулась ' + dayMonth(x.back) + (x.backs > 1 ? ' (уже ' + x.backs + '-й раз)' : '') : null);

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
      ...l.map((x) => '  ' + x.code + ': ' + (x.title ? x.title + ' (' + sureOf(x) + ')' : NONE.toLowerCase()) + (backOf(x) ? '; ' + backOf(x) : '')),
    ]);
  return ['Память ошибок по данным BMW на ' + longDate(d.at), ...(cutOf(d) ? [cutOf(d)] : []), ...rows(d.items), ...(d.gone.length ? ['Больше не сообщает:', ...rows(d.gone)] : [])].join('\n');
}

/** busy: the server is looking for what nobody has explained yet */
function Row({ x, busy }: { x: Fault; busy: boolean }) {
  const links = linksOf(x), wait = busy && x.wait;
  return (
    <li className="min-w-0 border-t py-3 first:border-t-0">
      <p className={cn('text-sm', !x.title && 'text-muted-foreground')}>
        {x.title ?? (wait ? WAIT : (x.text ?? NONE))}
        {x.care && <span className={cn('ml-2 text-xs', x.care === 'soon' && 'text-warn')}>· {CARE[x.care]}</span>}
        {x.fresh && <span className="text-primary ml-2 text-xs">· новая</span>}
      </p>
      {x.title && x.text && <p className="text-muted-foreground mt-1 text-sm">{x.text}</p>}
      <p className="text-faint mt-1.5 text-xs">
        <span className="font-mono">{x.code}</span>{!wait && ' · ' + sureOf(x)}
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

function Units({ list, busy = false }: { list: Fault[]; busy?: boolean }) {
  return byUnit(list).map((l) => (
    <div key={l[0].unit} className="mt-5 min-w-0 break-words">
      <h4 className="text-[13px]">
        {l[0].unit_name}
        {l[0].unit_short && <span className="text-faint ml-2 text-xs">{l[0].unit_short}</span>}
      </h4>
      <ul className="mt-1">
        {l.map((x) => (
          <Row key={x.id} x={x} busy={busy} />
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
  const n = d.items.length, soon = d.items.filter((x) => x.care === 'soon').length, cut = cutOf(d);
  const copy = () => navigator.clipboard.writeText(plain(d)).then(() => setCopied(true), () => setCopied(false));
  return (
    <div className="mt-6 max-w-3xl">
      <Fold
        title={
          <span>
            Что за ошибки · {n} {plural(n, 'запись', 'записи', 'записей')}
            {soon > 0 && <span className="text-warn"> · не откладывать: {soon}</span>}
          </span>
        }
      >
        <p className="text-muted-foreground text-sm">
          {isNum(d.at) && 'Данные на ' + longDate(d.at) + '. '}Запись в памяти ещё не поломка: блоки помнят и старое, например разряженный аккумулятор или рывок связи.
        </p>
        {cut && <p className="mt-3 text-sm">{cut}</p>}
        <Units list={d.items} busy={d.busy} />
        {(d.busy || d.why) && <p className="text-muted-foreground mt-4 text-sm">{d.busy ? 'Ищу расшифровку новых кодов…' : d.why}</p>}
        {d.gone.length > 0 && (
          <div className="mt-4">
            <Fold title={'Больше не сообщает · ' + d.gone.length}>
              <Units list={d.gone} />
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
