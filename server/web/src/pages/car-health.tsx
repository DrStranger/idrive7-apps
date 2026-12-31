import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useData } from '@/lib/api';
import { countText, drafts, gluedTable, intervalRows, keepDraft } from '@/lib/car-set';
import type { CarCard, CarRow, CarTable } from '@/lib/types';
import { browserStore, useCarSave, type Saver, type Send } from '@/lib/use-car-save';
import { cn } from '@/lib/utils';
import { Counting, Empty, Failed, Loading, Note, PageHeader, Section } from '@/components/common';
import { SavedBar } from '@/components/saved';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { TextField } from '@/components/ui/field';
import { Ask, CardAsk, CardSection, IntervalList, leftOver } from './car-intervals';

const link = 'decoration-faint text-white underline underline-offset-4 hover:decoration-white';
/** The second half of the page: what car it is and the intervals. */
const setUrl = (car: string, row?: string) => urlOf('/car/health', car) + '&view=intervals' + (row ? '&row=' + encodeURIComponent(row) : '');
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
function Row({ r, car }: { r: CarRow; car: string | null }) {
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
                  {car !== null && r.interval?.by === 'owner' && r.next && <span className="text-primary mt-1 block text-xs">ваш срок</span>}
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
                  {car !== null && r.interval.can && (
                    <Link to={setUrl(car, r.id)} className={cn(link, 'mt-1 inline-flex min-h-8 items-center')}>
                      Поменять
                    </Link>
                  )}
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

/** A question that a paper or a work without a record left open: a tap sends its answer as the server wrote it; «Менял» asks when. */
function TableAsk({ a, car, today, save }: { a: CarTable['asks'][number]; car: string; today: string; save: Saver }) {
  const key = 'ask:' + a.id;
  const [kept] = useState(() => drafts(browserStore(), car)[key]);
  const [row, setRow] = useState<string | null>(kept?.row || null), [v, setV] = useState({ date: kept?.date || '', km: kept?.km || '' }), [err, setErr] = useState<{ date?: string; km?: string }>({});
  const { date, km } = v;
  const type = (x: Partial<typeof v>) => {
    save.drop(key);
    setErr({});
    setV({ ...v, ...x });
    keepDraft(browserStore(), car, key, { ...v, ...x, row: row! });
  };
  const close = () => {
    save.drop(key);
    keepDraft(browserStore(), car, key, null);
    setRow(null);
  };
  const d = save.doing[key], sends = d?.is === 'sending' || d?.is === 'offline';
  const undo: Send['undo'] = (r) => (r.mark ? () => void save.send({ key: 'undo', to: 'health/mark', body: { do: 'undo', of: r.mark }, text: 'Вернул как было' }) : null);
  const done = (e: FormEvent) => {
    e.preventDefault();
    const n = km.replace(/\D/g, ''), wrong = { date: !date ? 'Нужна дата, хотя бы примерная' : date > today ? 'Эта дата ещё не наступила' : undefined, km: km.trim() && (!n || n.length > 7) ? 'Пробег числом' : undefined };
    setErr(wrong);
    if (!wrong.date && !wrong.km) void save.send({ key, to: 'health/mark', body: { do: 'done', row, date, km: n ? Number(n) : null }, draft: key, undo });
  };
  const bad = (f: 'date' | 'km') => err[f] || (d?.is === 'wrong' && d.field === f ? d.text : null);
  return (
    <Ask text={a.text} wide={!!row} d={d?.is === 'wrong' && (d.field === 'date' || d.field === 'km') ? undefined : d} again={() => save.again(key)}>
      {row ? (
        <form onSubmit={done} noValidate className="w-full" aria-label="Когда меняли">
          <div className="grid grid-cols-2 gap-x-4">
            <TextField label="Когда меняли" type="date" max={today} autoFocus value={date} disabled={sends} error={bad('date')} onChange={(e) => type({ date: e.target.value })} />
            <TextField label="Пробег, если помните" unit="км" inputMode="numeric" value={km} disabled={sends} error={bad('km')} onChange={(e) => type({ km: e.target.value })} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" className="h-11 min-w-32" disabled={sends}>
              Сохранить
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={close}>
              Отмена
            </Button>
          </div>
        </form>
      ) : (
        a.options.map((o) => (
          <Button key={o.label} variant="outline" className="h-11" disabled={sends} onClick={() => (o.open === 'done' && o.row ? setRow(o.row) : void save.send({ key, to: 'health/mark', body: o.mark, undo }))}>
            {o.label}
          </Button>
        ))
      )}
    </Ask>
  );
}

/** What car the table is counted for, in one quiet line; the way to its card and the intervals. */
function CarLine({ car, card, rows, groups }: { car: string; card: CarCard; rows: CarRow[]; groups: CarTable['groups'] }) {
  // without its name some intervals may still be counted: by the engine and the gearbox
  const n = countText(intervalRows(rows, groups).timed), counted = rows.some((r) => r.interval?.by === 'car' || r.interval?.usual?.by === 'car');
  return (
    <Link to={setUrl(car)} className="hover:bg-accent focus-visible:ring-ring/50 -mt-3 mb-8 flex items-center gap-4 border-b py-4 outline-none transition-colors focus-visible:ring-[3px]">
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-tight font-bold break-words text-white">{card.title || (counted ? 'Машина не названа' : 'Какая это машина?')}</span>
        <span className="text-muted-foreground mt-1.5 block text-xs leading-relaxed">{card.title || counted ? card.facts.join(' · ') || 'Назовите её, и сроки станут точнее' : 'Укажите, и сроки посчитаются для неё'}</span>
        {n && <span className="text-muted-foreground block text-xs leading-relaxed">Сроки: {n}</span>}
        {leftOver(car) && <span className="text-warn mt-1 block text-xs">Есть несохранённое изменение</span>}
      </span>
      <span className="text-foreground flex shrink-0 items-center gap-1.5 text-sm">
        <span className="hidden sm:inline">Машина и сроки</span>
        <ChevronRight className="text-muted-foreground size-4" aria-hidden />
      </span>
    </Link>
  );
}

/** The car and its intervals, to change. */
function SetView({ car, card, data, save, row, open }: { car: string; card: CarCard; data: CarTable; save: Saver; row: string | null; open: boolean }) {
  const [edit, setEdit] = useState(open ? 1 : 0);
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!row) window.scrollTo(0, 0);
    head.current?.focus({ preventScroll: true });
  }, [row]);
  return (
    <>
      <div ref={head} tabIndex={-1} className="outline-none">
        <PageHeader
          back={
            <Link to={urlOf('/car/health', car)} className="text-muted-foreground hover:text-foreground -mt-2 mb-2 inline-flex h-11 items-center gap-1 text-sm">
              <ChevronLeft className="size-4" aria-hidden /> Техсостояние
            </Link>
          }
          title="Машина и сроки"
          sub="Как часто что менять. Любой срок можно поставить свой."
        />
      </div>
      <div className="mb-10 empty:hidden">
        <CardAsk card={card} save={save} edit={() => setEdit((n) => n + 1)} />
      </div>
      <CardSection key={edit} open={edit > 0} car={car} card={card} save={save} />
      <IntervalList car={car} table={data} save={save} row={row} />
      <p className="text-faint mt-12 max-w-2xl border-t pt-4 text-xs leading-relaxed">«Посчитано» значит: наш расчёт для вашей машины и вашей езды, строже обычного. «Обычно» значит: так советуют для обычных машин. Ни то ни другое не указание производителя.</p>
    </>
  );
}

export default function CarHealthPage() {
  const [sp] = useSearchParams();
  const go = useNavigate();
  const want = sp.get('car');
  const { data: got, error, loading, reload } = useData<CarTable>(urlOf('/ui/api/health', want));
  // the table that came with the answer to a change, until the page is read again
  const [fresh, setFresh] = useState<{ of: CarTable; table: CarTable } | null>(null);
  const raw = got && fresh?.of === got ? fresh.table : got, data = useMemo(() => raw && gluedTable(raw), [raw]);
  const save = useCarSave(data?.car ?? null, () => ({ mark: data!.rev, card: data!.card?.rev || 0 }), (t) => got && setFresh({ of: got, table: { ...t, cars: got.cars } }), () => reload(true));
  if (error && !data) return <Failed error={error} retry={() => reload()} />;
  if (!data) return <Loading />;
  // a receiver before 0.45.0 has no card: the page is to be read then, as it was
  const card = data.card || null, car = card ? data.car : null;
  if (card && car !== null && sp.get('view') === 'intervals')
    return (
      <div className={cn('transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
        <SetView key={car} car={car} card={card} data={data} save={save} row={sp.get('row')} open={sp.get('edit') === '1'} />
        <SavedBar save={save} />
      </div>
    );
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
      <Counting n={data.counting} className="mb-6 max-w-2xl" />
      {card && car !== null && <CarLine car={car} card={card} rows={data.rows} groups={data.groups} />}
      <div className="space-y-5 empty:hidden md:space-y-3">
        {card && car !== null && <CardAsk card={card} save={save} edit={() => void go(setUrl(car) + '&edit=1')} />}
        {data.asks.map((a) =>
          car === null ? (
            <Note key={a.id} title={a.text}>
              Ответить можно в приложении на телефоне.
            </Note>
          ) : (
            <TableAsk key={a.id} a={a} car={car} today={data.today} save={save} />
          ),
        )}
      </div>
      <div className="text-muted-foreground mt-6 space-y-1 text-sm empty:hidden">
        {data.bmw && <p>{data.bmw.text}</p>}
        {data.visit && <p>{data.visit.text}</p>}
      </div>
      {urgent.length > 0 && (
        <Section title="Пора и скоро">
          <ul className="-mt-2">
            {urgent.map((r) => (
              <Row key={r.id} r={r} car={car} />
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
                <Row key={r.id} r={r} car={car} />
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
              <Row key={r.id} r={r} car={car} />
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
        , вашим отметкам и данным BMW. «Обычно» значит: так советуют для обычных машин, это не указание BMW. {car === null ? 'Отметить сделанное или поменять срок можно в приложении на телефоне.' : 'Отметить сделанное можно в приложении на телефоне.'}
      </p>
      <SavedBar save={save} />
    </div>
  );
}
