import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { Bmw, BmwCar, BmwNote } from '@/lib/types';
import { ago, dayMonth, hm, isNum, longDate, num, plural, WHEEL, WHEEL_WORDS } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Figure, Note, Section } from '@/components/common';
import { Code } from '@/components/viz';
import { Button } from '@/components/ui/button';
import { WHEELS } from './car-chart';
import { FaultList } from './car-faults';

// «По данным BMW» of «Состояние»: what BMW says of the car between the trips (server/lib/report_bmw.js). The sentences
// come ready from the server, the same on the old page; written here are only the labels of the figures and the buttons.

/** A button of the page (car.tsx): its form is posted, then the page is read again. */
type Act = (path: string, fields: Record<string, string>) => Promise<boolean>;

const DAY = 86400000;
const NONE = <span className="text-faint">—</span>;
const val = (v: number | null, dec = 0): ReactNode => (isNum(v) ? num(v, dec) : NONE);
const unit = (v: number | null, u: string) => (isNum(v) ? u : undefined);

/** How old BMW's word is: «12 мин назад», «5 ч назад», from a day on «3 дня назад» (a parked car is silent for days). */
function age(ms: number, now = Date.now()): string {
  const days = Math.floor(Math.max(0, now - ms) / DAY);
  return days < 1 ? ago(ms, now) : days + '\u00a0' + plural(days, 'день', 'дня', 'дней') + ' назад';
}

/** A number stays with its thousands and its unit when the line wraps: «9 000 км». */
const tight = (text: string) => text.replace(/(\d) (?=\d|км)/g, '$1\u00a0');

function Said({ note, className }: { note: BmwNote; className?: string }) {
  return (
    <Note tone={note.tone} title={note.title} className={cn('max-w-3xl min-w-0 break-words', className)}>
      {note.text}
    </Note>
  );
}

/** The code the owner confirms at BMW's site, and the way there. */
function CodeBox({ code, busy, cancel }: { code: NonNullable<Bmw['code']>; busy: boolean; cancel?: () => void }) {
  // the server lets through only an https address under bmwgroup.com; anything else gets no button here either
  const link = code.link && /^https:\/\//.test(code.link) ? code.link : null;
  return (
    <div className="border-primary min-w-0 sm:border-l-2 sm:pl-5">
      <div className="label !text-primary mb-3">Код · ещё {code.left_min} мин</div>
      {/* BMW's code brings its own hyphens: no gaps of ours then (one after every four would fall beside a hyphen) */}
      <Code code={code.code} group={code.code.includes('-') ? code.code.length : 4} className="gap-1 sm:gap-1.5" />
      {(link || cancel) && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {link && (
            <Button asChild className="h-11">
              <a href={link} target="_blank" rel="noreferrer noopener">
                Открыть сайт BMW <ExternalLink />
              </a>
            </Button>
          )}
          {cancel && (
            <Button variant="ghost" className="h-11" disabled={busy} onClick={cancel}>
              Отменить
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The car as BMW last heard of it. live: the server is in touch with BMW now; else the figures are grey as well. */
function CarNow({ c, live }: { c: BmwCar; live: boolean }) {
  const apart = isNum(c.nums_at) && isNum(c.at) && Math.abs(c.nums_at - c.at) > 3600000;
  return (
    <div>
      {/* the words say it; the mark only repeats them: green closed, amber not, none when it cannot be relied on */}
      <div className={cn('fig text-[34px] !leading-[1.05] sm:text-[40px]', c.tone === 'dim' && '!text-[var(--muted-foreground)]')}>
        {c.tone !== 'dim' && <span className={cn('mr-3 inline-block size-3 align-[0.18em]', c.tone === 'ok' ? 'bg-ok' : 'bg-warn')} aria-hidden />}
        {c.head}
      </div>
      {c.sub && <p className="text-muted-foreground mt-2.5 max-w-3xl text-sm">{c.sub}</p>}
      {c.old && <Said note={c.old} className="mt-5" />}
      <div className={cn('mt-8', !live && '[&_.fig]:!text-[var(--muted-foreground)]')}>
        <div className="grid grid-cols-2 gap-x-8 gap-y-8 md:grid-cols-4">
          {isNum(c.fuel_l) ? (
            <Figure label="В баке" unit="л">
              {num(c.fuel_l)}
            </Figure>
          ) : (
            <Figure label="В баке" unit={unit(c.fuel_pct, '%')}>
              {val(c.fuel_pct)}
            </Figure>
          )}
          <Figure label="Запас хода" unit={unit(c.range_km, 'км')}>
            {val(c.range_km)}
          </Figure>
          <Figure label="Пробег" unit={unit(c.odo_km, 'км')}>
            {val(c.odo_km)}
          </Figure>
          <Figure label="Бортовая сеть" unit={unit(c.volt, 'В')}>
            {val(c.volt, 1)}
          </Figure>
        </div>
        <h3 className="label mt-9 mb-4">Шины, бар</h3>
        <div className="grid grid-cols-2 gap-x-8 gap-y-6 md:grid-cols-4">
          {WHEELS.map((w) => (
            <Figure
              key={w}
              size="sm"
              label={
                <abbr title={WHEEL_WORDS[w]} className="text-white no-underline">
                  {WHEEL[w]}
                </abbr>
              }
              unit={'норма ' + num(c.tyres[w].target, 1)}
            >
              {val(c.tyres[w].bar, 1)}
            </Figure>
          ))}
        </div>
        <p className="text-faint mt-3 text-xs">Как показывает машина; норма задана в ней самой</p>
        <div className="mt-9 grid gap-x-8 gap-y-8 sm:grid-cols-2">
          <Figure label="Следующее ТО по BMW" size="sm" tone={c.service?.late ? 'warn' : undefined}>
            {c.service ? <span className="block !leading-[1.1] whitespace-normal">{tight(c.service.text)}</span> : NONE}
          </Figure>
          <Figure label="Сохранённых ошибок" size="sm" hint="Записи в памяти блоков машины, не обязательно неисправности">
            {val(c.faults)}
            {c.faults_part && isNum(c.faults) && <span className="text-muted-foreground ml-2 text-sm">прочитано не всё</span>}
          </Figure>
        </div>
      </div>
      {apart && (
        <p className="text-faint mt-6 text-xs">
          Числа: на {dayMonth(c.nums_at)} {hm(c.nums_at)}
        </p>
      )}
    </div>
  );
}

/**
 * The block: first on the page once BMW is being set up or in use (b.first), else its name and one quiet line at the
 * bottom, without a button (the old page: report_bmw.js html()). busy: a button of the page is on its way.
 */
export function BmwBlock({ b, busy, act }: { b: Bmw; busy: boolean; act: Act }) {
  const [ask, setAsk] = useState(false);
  const waiting = b.state === 'wait';
  // «Отключить BMW» asks first; a question left open goes away with the button (the state moved on meanwhile)
  const leave = b.first && b.can.disconnect && !waiting;
  useEffect(() => {
    if (!leave) setAsk(false);
  }, [leave]);
  if (!b.first) {
    if (!b.note) return null;
    return (
      <Section title="По данным BMW">
        <p className="text-muted-foreground max-w-3xl text-sm break-words">
          {b.note.title && b.note.title + (/[.!?…:]$/.test(b.note.title) ? ' ' : '. ')}
          {b.note.text}
        </p>
      </Section>
    );
  }
  const c = b.car;
  // only then the server gives the foot its lines: with a pulse that stopped or an access that is lost it gives none
  const live = b.state === 'on' && b.foot.length > 0;
  // «Отменить» while the code waits takes it back at once
  const cancel = b.can.disconnect && waiting ? () => act('/bmw/disconnect', {}) : undefined;
  return (
    <Section
      title="По данным BMW"
      sub={c && isNum(c.at) ? 'Данные на ' + longDate(c.at) + ' · ' + age(c.at) : undefined}
      actions={
        b.can.refresh ? (
          <Button variant="outline" className="h-11" disabled={busy} onClick={() => act('/bmw/refresh', {})}>
            <RefreshCw /> Обновить
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-8">
        {(b.note || b.code) && (
          <div className={cn('grid gap-x-10 gap-y-6', b.code && 'lg:grid-cols-[1fr_1.2fr]')}>
            {b.note && <Said note={b.note} className="self-start" />}
            {b.code && <CodeBox code={b.code} busy={busy} cancel={cancel} />}
          </div>
        )}
        {c && (
          <div>
            <CarNow c={c} live={live} />
            {c.faults_more && b.faults && <FaultList d={b.faults} />}
          </div>
        )}
        {b.foot.length > 0 && (
          <div className="text-muted-foreground max-w-3xl space-y-1.5 text-xs">
            {b.foot.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        )}
        {ask && leave ? (
          <div role="group" aria-label="Отключить BMW" className="border-destructive border-l-2 pl-3.5">
            <p className="text-sm">Отключить BMW? Сервер забудет вход. Чтобы вернуть, придётся подтверждать на сайте BMW заново.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="destructive"
                className="h-11"
                disabled={busy}
                onClick={() => {
                  setAsk(false);
                  return act('/bmw/disconnect', {});
                }}
              >
                Да, отключить
              </Button>
              <Button variant="ghost" className="h-11" autoFocus onClick={() => setAsk(false)}>
                Отмена
              </Button>
            </div>
          </div>
        ) : (
          (b.can.connect || leave || (cancel && !b.code)) && (
            <div className="flex flex-wrap justify-end gap-2">
              {b.can.connect && (
                <Button className="h-11" disabled={busy} onClick={() => act('/bmw/connect', {})}>
                  Подключить BMW
                </Button>
              )}
              {cancel && !b.code && (
                <Button variant="ghost" className="h-11" disabled={busy} onClick={cancel}>
                  Отменить
                </Button>
              )}
              {leave && (
                <Button variant="ghost" className="text-destructive hover:text-destructive h-11" disabled={busy} onClick={() => setAsk(true)}>
                  Отключить BMW
                </Button>
              )}
            </div>
          )
        )}
      </div>
    </Section>
  );
}
