import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { postForm, useData } from '@/lib/api';
import type { CarHealth, CarService, Tank, Wheel, WheelHealth } from '@/lib/types';
import { approx, dateTime, dayMonth, dayShort, hm, isNum, longDate, num, plural, WHEEL, WHEEL_WORDS } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Amount, Empty, Failed, Figure, Loading, Note, PageHeader, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cutsOf, LineKey, PressureChart, WHEELS } from './car-chart';
import { BmwBlock } from './car-bmw';

type State = { word: string; tone: 'ok' | 'warn' | 'dim'; low?: boolean };

/** The wheels were changed and have no trip yet. */
const isIdle = (t: CarHealth['tyres']) => t.changed.length > 0 && WHEELS.every((w) => t.wheels[w].since === null);

/** A wheel's state in words: the colour only repeats it. */
function stateOf(h: WheelHealth | undefined, idle?: boolean): State {
  if (!h || !isNum(h.now)) return { word: idle ? 'рано судить' : 'нет данных', tone: 'dim' };
  if (!isNum(h.base) || !isNum(h.loss)) return { word: 'рано судить', tone: 'dim' };
  if (h.level > 0) return h.loss >= 0.1 ? { word: 'теряет', tone: 'warn', low: true } : { word: 'проседала', tone: 'warn' };
  if (h.loss >= 0.1) return { word: 'чуть ниже', tone: 'dim' };
  if (h.loss <= -0.1) return { word: 'чуть выше', tone: 'dim' };
  return { word: 'держит', tone: 'ok' };
}

const trips = (n: number) => n + '\u00a0' + plural(n, 'поездка', 'поездки', 'поездок');
const needText = (n: number) => (n === 1 ? 'Нужна' : 'Нужно') + ' ещё ' + trips(n) + ', чтобы судить о давлении';
/** The change as the two figures on the screen give it: «2,44» to «2,44» is 0,00, whatever the third decimals say. */
const change = (now: number, base: number) => {
  const d = Math.round(Number(now.toFixed(2)) * 100) - Math.round(Number(base.toFixed(2)) * 100);
  return (d > 0 ? '+' : '') + num(d / 100, 2);
};

function WheelCell({ w, h, left, idle }: { w: Wheel; h: WheelHealth | undefined; left?: boolean; idle: boolean }) {
  const s = stateOf(h, idle);
  return (
    <div className={cn('flex min-w-0 flex-col', left ? 'items-end text-right' : 'items-start')}>
      <div className={cn('flex items-center gap-2', left && 'flex-row-reverse')}>
        <LineKey w={w} />
        <abbr title={WHEEL_WORDS[w]} className="label !text-[12px] !tracking-[0.1em] !text-white no-underline">
          {WHEEL[w]}
        </abbr>
      </div>
      <div className={cn('fig mt-3 text-[38px] whitespace-nowrap sm:text-[44px]', s.low && '!text-warn', !isNum(h?.now) && '!text-[var(--faint)]')}>
        {num(h?.now, 2)}
        {isNum(h?.now) && <span className="u">бар</span>}
      </div>
      <div className="text-muted-foreground mt-2 min-h-[2lh] text-xs leading-snug whitespace-nowrap">
        {h && isNum(h.now) && isNum(h.base) ? (
          <>
            {change(h.now, h.base)} бар
            <br />к обычным {num(h.base, 2)}
          </>
        ) : h && (isNum(h.now) || idle) && h.need > 0 ? (
          <>
            {h.need === 1 ? 'нужна ещё' : 'нужно ещё'}
            <br />
            {trips(h.need)}
          </>
        ) : null}
      </div>
      <span className={cn('tag mt-1.5', s.tone === 'ok' ? 'tag-ok' : s.tone === 'warn' ? 'tag-warn' : 'tag-dim')}>{s.word}</span>
      <div className="text-faint mt-2 text-xs">{isNum(h?.raw) ? 'на приборе ' + num(h.raw, 1) : '\u00a0'}</div>
    </div>
  );
}

/** The car from above, its nose up: hairlines, the wheels filled; a wheel that loses air is amber. */
function TopView({ wheels, idle }: { wheels: CarHealth['tyres']['wheels']; idle: boolean }) {
  const at: Record<Wheel, [number, number]> = { fl: [2, 38], fr: [84, 38], rl: [2, 164], rr: [84, 164] };
  return (
    <svg viewBox="0 0 100 240" className="h-auto w-full" aria-hidden>
      <g fill="none" stroke="var(--faint)" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M26 12 Q50 2 74 12 Q83 18 84 34 L85 78 L86 200 Q86 226 76 231 Q50 238 24 231 Q14 226 14 200 L15 78 L16 34 Q17 18 26 12 Z" />
        <path d="M23 84 Q50 70 77 84 L71 108 Q50 101 29 108 Z" />
        <path d="M29 108 L27 186 M71 108 L73 186" />
        <path d="M27 186 Q50 192 73 186 L78 212 Q50 221 22 212 Z" />
        <path d="M24 26 Q28 18 36 15 M76 26 Q72 18 64 15" />
      </g>
      {WHEELS.map((w) => {
        const s = stateOf(wheels[w], idle);
        const c = s.low ? 'var(--warn)' : s.word === 'нет данных' ? 'var(--background)' : 'var(--foreground)';
        return <rect key={w} x={at[w][0]} y={at[w][1]} width="14" height="36" rx="3" fill={c} stroke={s.low ? 'var(--warn)' : 'var(--muted-foreground)'} strokeWidth="1.2" />;
      })}
    </svg>
  );
}

/** What the pressure says as a whole: the server's verdict, or how much is still missing for one. */
function Verdict({ t }: { t: CarHealth['tyres'] }) {
  if (t.verdict)
    return (
      <Note tone="warn" title="Проверьте шины">
        {t.verdict}
      </Note>
    );
  if (!t.enough) return <Note>{needText(t.need)}</Note>;
  const by = (word: string) => WHEELS.filter((w) => stateOf(t.wheels[w]).word === word).map((w) => WHEEL[w]).join(', ');
  if (by('проседала')) return <Note>{by('проседала')}: давление проседало, сейчас почти обычное</Note>;
  if (by('чуть ниже')) return <Note>{by('чуть ниже')} чуть ниже обычного, слежу дальше</Note>;
  const judged = WHEELS.filter((w) => isNum(t.wheels[w].loss)).length;
  return <Note tone="ok">{judged === 4 ? 'Все четыре держат давление' : 'Держат давление: ' + WHEELS.filter((w) => isNum(t.wheels[w].loss)).map((w) => WHEEL[w]).join(', ')}</Note>;
}

function Numbers({ car, series }: { car: string; series: CarHealth['tyres']['series'] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const rows = [...series].reverse();
  const shown = all ? rows : rows.slice(0, 15);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button className="text-muted-foreground hover:text-foreground -ml-1 flex min-h-11 cursor-pointer items-center gap-2 px-1 text-[13px]">
          Числа по поездкам · {series.length} <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="label pl-0">Поездка</TableHead>
              {WHEELS.map((w) => (
                <TableHead key={w} className="label text-right">
                  {WHEEL[w]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.trip}>
                <TableCell className="py-0 pl-0 font-mono text-[12.5px]">
                  {r.tripThere ? (
                    <Link to={'/t/' + car + '/' + r.trip} className="decoration-faint inline-flex min-h-11 items-center underline underline-offset-4 hover:decoration-white">
                      {dateTime(r.t)}
                    </Link>
                  ) : (
                    <span className="inline-flex min-h-11 flex-col justify-center">
                      {dateTime(r.t)}
                      <span className="text-faint text-[11px]">удалена</span>
                    </span>
                  )}
                </TableCell>
                {WHEELS.map((w) => (
                  <TableCell key={w} className="fig text-right text-[18px]">
                    {num(r[w], 2)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length > shown.length && (
          <Button variant="ghost" className="mt-2 -ml-2 h-11" onClick={() => setAll(true)}>
            Показать все {rows.length}
          </Button>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** What the page can do: a button's form is posted, then the page is read again. */
type Act = (path: string, fields: Record<string, string>) => Promise<boolean>;

/** «Сменил колёса», opened: since when. */
function SwapForm({ car, t, busy, act, close }: { car: string; t: CarHealth['tyres']; busy: boolean; act: Act; close: () => void }) {
  const [before, setBefore] = useState('');
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <form
      id="swap-form"
      className="mb-6 max-w-md border p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act('/car/wheels', { car, before })) close();
      }}
    >
      <label className="flex flex-col gap-2">
        <span className="label">Когда</span>
        <select
          ref={first}
          className="border-input bg-background focus-visible:border-primary h-11 w-full min-w-0 rounded-sm border px-2 text-base text-white outline-none disabled:opacity-40"
          value={before}
          disabled={busy}
          onChange={(e) => setBefore(e.target.value)}
        >
          <option value="">Сейчас, после последней поездки</option>
          {t.before.map((x) => (
            <option key={x.trip} value={x.trip}>
              Перед поездкой {dayMonth(x.t)} {hm(x.t)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground mt-3 text-sm">
        Обычное давление каждой шины посчитаю заново, на это уйдёт 3 поездки. Если поездки на новых колёсах ещё не загрузились, отметку можно поправить позже: выберите «Перед поездкой», когда они появятся.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" className="h-11" disabled={busy}>
          Готово
        </Button>
        <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={close}>
          Отмена
        </Button>
      </div>
    </form>
  );
}

/** The tyres' part with its button; the change marked last can be taken back for a week. */
function TyresSection({ car, t, sub, busy, act, canSwap, children }: { car: string; t: CarHealth['tyres']; sub?: string; busy: boolean; act: Act; canSwap: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const s = t.swap;
  return (
    <Section
      title="Шины"
      sub={sub}
      actions={
        canSwap ? (
          <Button variant="outline" className="h-11" aria-expanded={open} aria-controls="swap-form" onClick={() => setOpen(!open)}>
            Сменил колёса
          </Button>
        ) : undefined
      }
    >
      {open && canSwap && <SwapForm car={car} t={t} busy={busy} act={act} close={() => setOpen(false)} />}
      {s && s.undo && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Note>
            Колёса сменены {dayMonth(s.at)}
            {t.seen && !t.enough && ': считаю заново'}
          </Note>
          <Button variant="ghost" className="h-11 px-3" disabled={busy} onClick={() => act('/car/wheels-undo', { car, set: String(s.set) })}>
            Отменить
          </Button>
        </div>
      )}
      {children}
    </Section>
  );
}

function Tyres({ car, t, busy, act }: { car: string; t: CarHealth['tyres']; busy: boolean; act: Act }) {
  const idle = isIdle(t);
  if (!t.seen) {
    // these wheels send nothing (a set without sensors); the way back is there when another set did
    return (
      <TyresSection car={car} t={t} busy={busy} act={act} canSwap={t.changed.length > 0}>
        <p className="text-sm text-white">Машина не передаёт давление или температуру шин: судить не по чему.</p>
      </TyresSection>
    );
  }
  if (!t.series.length) {
    return (
      <Section title="Шины">
        <p className="text-sm text-white">{needText(t.need)}</p>
        <p className="text-muted-foreground mt-1.5 max-w-lg text-sm">Считаются поездки хотя бы с минутой хода быстрее 20 км/ч.</p>
      </Section>
    );
  }
  return (
    <TyresSection car={car} t={t} busy={busy} act={act} canSwap sub="Давление приведено к 20 °C, чтобы мороз и нагрев не мешали сравнивать">
      <Verdict t={t} />
      <div className="mt-8 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
        <div className="mx-auto grid w-full max-w-md self-start grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)] sm:gap-x-6">
          <div className="flex flex-col justify-between gap-8 py-2">
            <WheelCell w="fl" h={t.wheels.fl} idle={idle} left />
            <WheelCell w="rl" h={t.wheels.rl} idle={idle} left />
          </div>
          <div className="flex items-center">
            <TopView wheels={t.wheels} idle={idle} />
          </div>
          <div className="flex flex-col justify-between gap-8 py-2">
            <WheelCell w="fr" h={t.wheels.fr} idle={idle} />
            <WheelCell w="rr" h={t.wheels.rr} idle={idle} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h3 className="label">По поездкам, бар</h3>
            {t.series.length > 1 && (
              <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {WHEELS.map((w) => (
                  <span key={w} className="inline-flex items-center gap-1.5">
                    <LineKey w={w} />
                    {WHEEL[w]}
                  </span>
                ))}
                {cutsOf(t.series, t.changed).length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="bg-muted-foreground h-3 w-px" aria-hidden />
                    смена колёс
                  </span>
                )}
              </div>
            )}
          </div>
          {t.series.length > 1 ? <PressureChart series={t.series} changed={t.changed} /> : <p className="text-muted-foreground py-6 text-sm">График начнётся со второй поездки.</p>}
          <Numbers car={car} series={t.series} />
        </div>
      </div>
    </TyresSection>
  );
}

const NONE = <span className="text-faint">—</span>;
const about = (v: number | null | undefined) => (isNum(v) ? '≈' + num(v) : NONE);

/** The current tank's hint: how far it went, or what its number still waits for. */
function currentHint({ current: c, seen }: CarHealth['fuel']): ReactNode {
  if (!seen) return 'Уровень топлива неизвестен: расход не посчитать';
  if (!c) return 'Расход посчитаю после 50\u00a0км';
  const went = isNum(c.km) ? num(c.km) + ' км' + (isNum(c.litres) && c.litres > 0 ? ', ≈' + num(c.litres) + ' л' : '') + (isNum(c.since) ? ' с ' + longDate(c.since).split(',')[0] : '') : null;
  if (isNum(c.l100)) return went;
  if (c.gap) return 'Заправка прошла без записи: расход этого бака не посчитать';
  if (!isNum(c.km)) return 'Пробег неизвестен: расход не посчитать';
  return (
    <>
      <div className="text-foreground">{c.km < 50 ? 'Расход посчитаю после 50\u00a0км' : 'Расход посчитаю, когда уйдёт 6\u00a0л'}</div>
      {c.km >= 1 && <div className="mt-1">Пока {went}</div>}
    </>
  );
}

function Tanks({ tanks }: { tanks: Tank[] }) {
  const max = Math.max(1, ...tanks.map((t) => t.l100 ?? 0));
  return (
    <ol>
      {tanks.map((t, i) => (
        <li key={i} className="border-hair grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-4 border-b py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
          <span className="fig text-[24px] whitespace-nowrap">
            {about(t.l100)}
            {isNum(t.l100) && <span className="u">л/100 км</span>}
          </span>
          <div className="min-w-0">
            <div className="bg-border h-[3px]">{isNum(t.l100) && <div className="bg-foreground h-full" style={{ width: (t.l100 / max) * 100 + '%' }} />}</div>
            <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs sm:gap-x-5">
              <span className="whitespace-nowrap">
                {dayShort(t.from)} – {dayShort(t.to)}
              </span>
              <span className="whitespace-nowrap">{isNum(t.km) ? num(t.km) + ' км' : 'пробег неизвестен'}</span>
              <span className="whitespace-nowrap">{isNum(t.litres) && !t.gap ? (t.more ? 'от ' : '≈') + num(t.litres) + ' л' : 'литры неизвестны'}</span>
              {t.cost && <span className="whitespace-nowrap">{t.cost.text}</span>}
              {t.gap && <span>одна заправка прошла без записи</span>}
              {!t.gap && !isNum(t.l100) && isNum(t.km) && isNum(t.litres) && <span>{t.km < 100 ? 'меньше 100 км: расход не посчитать' : 'расход не посчитать'}</span>}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Fuel({ f }: { f: CarHealth['fuel'] }) {
  const when = isNum(f.at) ? longDate(f.at) : null;
  return (
    <Section title="Топливо" sub={when ? 'Уровень и запас — на конец последней поездки, ' + when : undefined}>
      <div className="grid grid-cols-2 gap-x-8 gap-y-8 md:grid-cols-3">
        <Figure label="В баке" unit={isNum(f.level_l) ? 'л' : undefined} size="lg" hint={isNum(f.level_l) ? undefined : 'Уровень неизвестен'}>
          {about(f.level_l)}
        </Figure>
        <Figure label="Запас хода" unit={isNum(f.range_km) ? 'км' : undefined} size="lg" hint={isNum(f.range_km) ? undefined : 'Запас неизвестен'}>
          {isNum(f.range_km) ? num(f.range_km) : NONE}
        </Figure>
        <Figure label="Этот бак, пока" unit={isNum(f.current?.l100) ? 'л/100 км' : undefined} size="lg" className="col-span-2 md:col-span-1" hint={currentHint(f)}>
          {about(f.current?.l100)}
        </Figure>
      </div>
      {f.seen && (
        <>
          <h3 className="label mt-10 mb-1">Прошлые баки</h3>
          {f.tanks.length ? <Tanks tanks={f.tanks} /> : <p className="text-muted-foreground mt-3 text-sm">Пока нет: первый появится после заправки.</p>}
        </>
      )}
    </Section>
  );
}

const NO_DATE = 'дата не видна';

/** The day and the mileage of a work, small under its name; that the paper has no date is said once: here, or in ago when nothing else is known. */
const placeOf = (dateText: string | null, ago: string, odo: string | null) => [dateText ?? (ago === NO_DATE ? null : NO_DATE), odo].filter(Boolean).join(', ');

/** How far it is to the next one, or that it is overdue: by the kilometres or by the date (the old page: report_pages.js dueHtml). */
function leftOf({ left, leftDays: d }: { left: string | null; leftDays: number | null }): { late: boolean; text: string } {
  const days = (n: number) => n + ' ' + plural(n, 'день', 'дня', 'дней');
  if (left && /^[−-]/.test(left)) return { late: true, text: 'Пора: пройдено лишних ' + left.slice(1).trim() };
  if (d !== null && d < 0) return { late: true, text: 'Пора: срок прошёл ' + days(-d) + ' назад' };
  const rest = [left, d ? days(d) : null].filter(Boolean).join(' и ');
  return { late: false, text: [rest && 'Осталось ' + rest, d === 0 && 'Срок сегодня'].filter(Boolean).join('. ') };
}

/** What was done to the car and how long ago, by the papers he sent to the bot. */
function Service({ s: { oil, last } }: { s: CarService }) {
  const due = oil && leftOf(oil);
  return (
    <Section
      title="Обслуживание"
      sub={
        <>
          По чекам и заказ-нарядам со страницы{' '}
          <Link to="/papers" className="text-muted-foreground hover:text-foreground underline underline-offset-4">
            «Документы»
          </Link>
        </>
      }
    >
      {oil && (
        <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
          <div className="min-w-0">
            <div className="label mb-3">Масло в двигателе</div>
            <div className="fig text-[28px] !leading-[1.05] sm:text-[32px]">{oil.ago}</div>
            <div className="text-muted-foreground mt-2 text-xs first-letter:uppercase">
              {oil.dateText && 'Замена '}
              {placeOf(oil.dateText, oil.ago, oil.odo && approx(oil.odo, oil.est))}
            </div>
          </div>
          {oil.next && (
            <Figure label="Следующая замена" tone={due?.late ? 'warn' : undefined} hint={due?.text}>
              {/* a mileage and a date do not fit one line of a phone or a tablet: as large as the figure beside it, and it may wrap */}
              <span className="block text-[28px] !leading-[1.05] whitespace-normal sm:text-[32px]">
                <Amount text={oil.next} />
              </span>
            </Figure>
          )}
        </div>
      )}
      {last.length > 0 && (
        <ul className={oil ? 'border-hair mt-8 border-t' : ''}>
          {last.map((x) => {
            const far = leftOf(x);
            return (
              <li key={x.label} className="border-hair flex flex-wrap items-baseline justify-between gap-x-4 border-b py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block text-white first-letter:uppercase">{x.label}</span>
                  <span className="text-faint mt-1 block text-xs first-letter:uppercase empty:hidden">{placeOf(x.dateText, x.ago, x.odo)}</span>
                </span>
                <span className="text-muted-foreground max-w-[55%] shrink-0 text-right">{x.ago}</span>
                {x.next && (
                  <span className="text-faint mt-1 basis-full text-xs">
                    Следующее ТО: {x.next}
                    {far.text && '. '}
                    <span className={far.late ? 'text-warn' : undefined}>{far.text}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** The codes of a button (?m=) that went through: their message is good news, any other says why the button did not work. */
const DONE = ['undo', 'bmw_connect', 'bmw_disconnect', 'bmw_cancel', 'bmw_refresh', 'bmw_fresh'];

export default function CarPage() {
  const [sp, setSp] = useSearchParams();
  const want = sp.get('car'),
    m = sp.get('m');
  const q = new URLSearchParams({ ...(want ? { car: want } : {}), ...(m ? { m } : {}) }).toString();
  // BMW's block changes without a button: the page reads itself again every 2 s while something is on its way there
  // (a button's work, the code, the first values), once a minute while BMW is connected, else never
  const [every, setEvery] = useState<number | undefined>(undefined);
  const { data, error, loading, reload } = useData<CarHealth>('/ui/api/car' + (q ? '?' + q : ''), every);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const onWay = !!data?.bmw?.busy;
  const pace = onWay ? 2000 : data?.bmw?.state === 'on' ? 60000 : undefined;
  useEffect(() => setEvery(pace), [pace]);
  // what a BMW button answered stands while its work is on the way; once that is over the block itself says how it ended
  const wasOnWay = useRef(false);
  useEffect(() => {
    if (wasOnWay.current && !onWay && m !== null && m.startsWith('bmw_')) setSp(want ? { car: want } : {}, { replace: true });
    wasOnWay.current = onWay;
  }, [data]);

  /** One of the page's buttons: the old page's form, then the message its answer names and the page read again. */
  const act: Act = async (path, fields) => {
    setBusy(true);
    setFail(null);
    try {
      const code = await postForm(path, fields);
      setSp({ ...(want ? { car: want } : {}), ...(code ? { m: code } : {}) }, { replace: true });
      reload(true);
      return code === 'wheels' || code === 'undo';
    } catch {
      setFail('Не получилось: сервер не принял запрос. Обновите страницу и попробуйте ещё раз.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (error && !data) return <Failed error={error} retry={() => reload()} />;
  if (!data) return <Loading />;
  return (
    <div className={cn('transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <PageHeader
        kicker="Машина"
        title="Состояние"
        sub="Давление в шинах и расход топлива"
        actions={
          data.cars.length > 1
            ? data.cars.map((c) => (
                <Button key={c} asChild variant="outline" className={cn('h-11', c === data.car ? 'border-primary hover:border-primary text-white' : 'text-muted-foreground')}>
                  <Link to={'/car?car=' + encodeURIComponent(c)} replace aria-current={c === data.car ? 'true' : undefined}>
                    {c}
                  </Link>
                </Button>
              ))
            : undefined
        }
      />
      <div className="space-y-2.5 empty:hidden">
        {/* a change that went through has its own line at the tyres */}
        {data.message && m !== 'wheels' && <Note tone={m !== null && DONE.includes(m) ? 'ok' : 'warn'}>{data.message}</Note>}
        {fail && <Note tone="warn">{fail}</Note>}
      </div>
      {/* BMW's word of the car: first once it is set up, whatever the trips say; else one quiet line at the very bottom */}
      {data.bmw?.first && <BmwBlock b={data.bmw} busy={busy} act={act} />}
      {data.car && data.counting > 0 ? (
        <Note className={data.bmw?.first ? 'mt-12' : undefined}>Сервер считает старые поездки: осталось {data.counting}</Note>
      ) : data.car ? (
        <>
          <Tyres key={data.car} car={data.car} t={data.tyres} busy={busy} act={act} />
          <Fuel f={data.fuel} />
        </>
      ) : (
        <Empty title="Поездок пока нет">Давление и расход появятся после первых поездок.</Empty>
      )}
      {data.service && <Service s={data.service} />}
      {data.bmw && !data.bmw.first && <BmwBlock b={data.bmw} busy={busy} act={act} />}
    </div>
  );
}
