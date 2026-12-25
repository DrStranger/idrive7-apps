import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { useData } from '@/lib/api';
import type { CarRow, CarTable } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Empty, Failed, Loading, Note, PageHeader, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

const link = 'decoration-faint text-white underline underline-offset-4 hover:decoration-white';
/** A page of the car that is looked at. */
export const urlOf = (path: string, car: string | null) => path + (car ? '?car=' + encodeURIComponent(car) : '');

/** «Состояние» and «Техсостояние»: two pages of one car. due: how many works are due by the table, for the page that has not read it. */
export function CarTabs({ car, at, due }: { car: string | null; at: 'car' | 'health'; due?: number }) {
  const tab = (to: string, on: boolean, label: string, n?: number) => (
    <Link to={urlOf(to, car)} aria-current={on ? 'page' : undefined} className={cn('-mb-px flex h-11 items-center gap-2 border-b-2 text-sm transition-colors', on ? 'border-primary text-white' : 'text-muted-foreground hover:text-foreground border-transparent')}>
      {label}
      {n ? <span className="tag tag-warn">{n}</span> : null}
    </Link>
  );
  return (
    <nav aria-label="Машина" className="mb-8 flex gap-6 border-b">
      {tab('/car', at === 'car', 'Шины и топливо')}
      {tab('/car/health', at === 'health', 'Техсостояние', due)}
    </nav>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-faint">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** Our default interval is only what is usual: it is never drawn as a warning, whatever it says. */
const warns = (r: CarRow) => r.state === 'due' && r.next?.by !== 'usual';
/** ... and says so: «обычно до 19.12.2028». */
const termOf = (r: CarRow, next: NonNullable<CarRow['next']>) => (next.by !== 'usual' ? '' : r.state === 'due' ? 'по обычному сроку ' : 'обычно ') + next.text;

const told = (r: CarRow) => r.notes.length + r.history.length > 0;

function History({ list }: { list: CarRow['history'] }) {
  return (
    <ul className="border-hair border-t">
      {list.map((h, i) => (
        <li key={i} className="border-hair flex items-baseline justify-between gap-x-4 border-b py-2.5 text-sm">
          <span className="min-w-0 break-words">
            <span className="text-white">{h.dateText}</span>
            {h.kmText && <span className="text-muted-foreground"> · {h.kmText}</span>}
            {h.kind !== 'done' && <span className="tag tag-dim ml-2.5">{h.kindText}</span>}
            <span className="text-faint mt-0.5 block text-xs empty:hidden">{[h.set, h.part, h.seller, h.src === 'owner' && !h.papers.length ? 'ваша отметка' : null].filter(Boolean).join(' · ')}</span>
          </span>
          {h.sumText && <span className="shrink-0 whitespace-nowrap">{h.sumText}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A work: when it was done last and when the next one is; the rest on a tap. */
function Row({ r }: { r: CarRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-hair border-b">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button className="hover:bg-accent flex w-full cursor-pointer items-start gap-3 py-3.5 text-left transition-colors sm:gap-5">
            <span className="min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-x-6">
              <span className="block">
                <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                  <span className="text-[15px] leading-tight text-white">{r.name}</span>
                  {/* no word for a state without one: it was done once, and no term is known */}
                  {r.state !== 'ok' && r.state !== 'none' && r.stateText && <span className={cn('tag', warns(r) ? 'tag-warn' : 'tag-dim')}>{r.stateText}</span>}
                </span>
                {r.last && (
                  <span className="text-faint mt-1.5 block text-xs">
                    {r.last.text}
                    {r.last.agoText && (
                      <span className="block sm:inline">
                        <span className="hidden sm:inline"> · </span>
                        {r.last.agoText}
                      </span>
                    )}
                  </span>
                )}
              </span>
              {(r.next || r.notes.length > 0) && (
                <span className="mt-2 block text-sm sm:mt-0">
                  {r.next && <span className={cn('block', warns(r) ? 'text-warn' : 'text-foreground')}>{termOf(r, r.next)}</span>}
                  {r.notes[0] && <span className="text-muted-foreground mt-1 block text-xs leading-snug">{r.notes[0]}</span>}
                </span>
              )}
            </span>
            <ChevronDown className={cn('text-faint mt-1 size-4 shrink-0 transition-transform', open && 'rotate-180')} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-6 pt-2 pb-7">
            <dl className="space-y-2 text-sm">
              {r.next && <Fact label="Откуда срок">{r.next.byText}</Fact>}
              {r.next?.aboutText && <Fact label="По пробегу">{r.next.aboutText}</Fact>}
              {r.also && <Fact label="Ещё">{r.also}</Fact>}
              {r.facts.map((f, i) => (
                <Fact key={i} label={f.label}>
                  {f.text}
                </Fact>
              ))}
              {r.interval?.text && (
                <Fact label="Интервал">
                  {r.interval.text}
                  {r.interval.why && <span className="text-faint mt-0.5 block text-xs">{r.interval.why}</span>}
                </Fact>
              )}
              {r.notes.slice(1).map((n, i) => (
                <Fact key={i} label="Важно">
                  {n}
                </Fact>
              ))}
              {r.mute && <Fact label="Напоминания">выключены</Fact>}
            </dl>
            {r.history.length > 0 && <History list={r.history} />}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

export default function CarHealthPage() {
  const [sp] = useSearchParams();
  const want = sp.get('car');
  const { data, error, loading, reload } = useData<CarTable>(urlOf('/ui/api/health', want));
  if (error && !data) return <Failed error={error} retry={() => reload()} />;
  if (!data) return <Loading />;
  const urgent = data.rows.filter((r) => r.state === 'due' || r.state === 'soon');
  const known = data.rows.filter((r) => !urgent.includes(r) && r.state !== 'none');
  const none = data.rows.filter((r) => r.state === 'none');
  return (
    <div className={cn('transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <PageHeader
        kicker="Машина"
        title="Техсостояние"
        sub={data.head}
        actions={
          data.cars.length > 1
            ? data.cars.map((c) => (
                <Button key={c} asChild variant="outline" className={cn('h-11', c === data.car ? 'border-primary hover:border-primary text-white' : 'text-muted-foreground')}>
                  <Link to={urlOf('/car/health', c)} replace aria-current={c === data.car ? 'true' : undefined}>
                    {c}
                  </Link>
                </Button>
              ))
            : undefined
        }
      />
      <CarTabs car={data.car} at="health" />
      <div className="space-y-2.5 empty:hidden">
        {data.asks.map((a) => (
          <Note key={a.id} title={a.text}>
            Ответить можно в приложении на телефоне.
          </Note>
        ))}
      </div>
      <div className="text-muted-foreground mt-6 space-y-1 text-sm empty:hidden">
        {data.bmw && <p>{data.bmw.text}</p>}
        {data.visit && <p>{data.visit.text}</p>}
      </div>
      {urgent.length > 0 && (
        <Section title="Пора и скоро">
          <ul className="-mt-2">
            {urgent.map((r) => (
              <Row key={r.id} r={r} />
            ))}
          </ul>
        </Section>
      )}
      {data.groups.map((g) => {
        const rows = known.filter((r) => r.group === g.id);
        return rows.length ? (
          <Section key={g.id} title={g.name}>
            <ul className="-mt-2">
              {rows.map((r) => (
                <Row key={r.id} r={r} />
              ))}
            </ul>
          </Section>
        ) : null;
      })}
      {urgent.length + known.length === 0 && <Empty title="Пока пусто">Пришлите боту фото чека или заказ-наряда, и сделанное появится здесь. Отметить самому можно в приложении на телефоне.</Empty>}
      {none.length > 0 && (
        <Section title={'Нет данных · ' + none.length}>
          {/* one that a paper says something of (a part was only bought) is a row, the rest are names */}
          <ul className="mb-5 -mt-2 empty:hidden">
            {none.filter(told).map((r) => (
              <Row key={r.id} r={r} />
            ))}
          </ul>
          <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed empty:hidden">
            {none
              .filter((r) => !told(r))
              .map((r) => r.name)
              .join(', ')}
          </p>
        </Section>
      )}
      <p className="text-faint mt-12 max-w-2xl border-t pt-4 text-xs leading-relaxed">
        По вашим{' '}
        <Link to="/papers" className={link}>
          документам
        </Link>
        , вашим отметкам и данным BMW. «Обычно» значит: так советуют для обычных машин, это не указание BMW. Отметить сделанное или поменять срок можно в приложении на телефоне.
      </p>
    </div>
  );
}
