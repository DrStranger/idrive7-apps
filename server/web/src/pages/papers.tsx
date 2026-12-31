import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown, FileText, Trash2 } from 'lucide-react';
import { postForm, useData } from '@/lib/api';
import type { Paper, Papers, PapersState, Tg } from '@/lib/types';
import { approx, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Amount, Empty, Failed, Loading, Note, PageHeader, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
/** The kinds whose names are too long for a tag on a phone. */
const SHORT: Record<string, string> = { insurance: 'Страховка', road: 'Дорога' };
const TYPE_RU: Record<string, string> = { work: 'работа', part: 'деталь', fluid: 'жидкость' };
const link = 'decoration-faint text-white underline underline-offset-4 hover:decoration-white';

/** The state of the reading in words, after a colon. */
export const readingText = (s: PapersState) => (s.why?.replace(/\.$/, '') || (s.on ? 'читаю фото, которые вы пришлёте боту' : 'чтение выключено')) + (s.month ? '. За месяц ' + s.month : '');

/** The year and the month a paper stands under: its own date, else the day it was sent. year 0: neither is known. */
function placeOf(p: Paper): { year: number; month: number } {
  const m = /\d\d\.(\d\d)\.(\d{4})/.exec(p.dateText ?? p.sentText);
  return m && MONTHS[+m[1] - 1] ? { year: +m[2], month: +m[1] } : { year: 0, month: 0 };
}

const yearText = (y: number) => (y ? String(y) : 'Без даты');

/** The papers of a year by month, in the server's order (newest first). */
function byMonth(papers: Paper[], year: number) {
  const out = new Map<number, Paper[]>();
  papers.forEach((p) => {
    const at = placeOf(p);
    if (at.year === year) out.set(at.month, [...(out.get(at.month) || []), p]);
  });
  return [...out].sort((a, b) => b[0] - a[0]);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-faint">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function Items({ items }: { items: Paper['items'] }) {
  return (
    <ul className="border-hair border-t">
      {items.map((x, i) => (
        <li key={i} className="border-hair flex items-baseline justify-between gap-x-4 border-b py-2.5 text-sm">
          <span className="min-w-0 break-words">
            <span className="text-white">{x.name}</span>
            {x.qty && <span className="text-muted-foreground whitespace-nowrap"> × {x.qty}</span>}
            <span className="text-faint mt-0.5 block text-xs empty:hidden">{[TYPE_RU[x.type], x.orig].filter(Boolean).join(' · ')}</span>
          </span>
          {x.sum && <span className="shrink-0 whitespace-nowrap">{x.sum}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The photos as he sent them: a tap opens the file itself in a new tab; a PDF is downloaded. */
function Pages({ pages }: { pages: Paper['pages'] }) {
  return (
    <div className="flex flex-wrap items-start gap-2.5">
      {pages.map((x, i) =>
        x.pdf ? (
          <Button key={x.href} asChild variant="outline" className="h-11">
            <a href={x.href}>
              <FileText /> PDF{pages.length > 1 ? ' ' + (i + 1) : ''}
            </a>
          </Button>
        ) : (
          <a key={x.href} href={x.href} target="_blank" rel="noreferrer noopener" className="hover:border-muted-foreground bg-secondary block h-40 w-[7.5rem] overflow-hidden border transition-colors">
            <img src={x.href} loading="lazy" decoding="async" alt={'Фото документа, страница ' + (i + 1)} className="text-faint size-full object-cover object-top text-xs" />
          </a>
        ),
      )}
    </div>
  );
}

/** «Удалить» asks once more in its place (say: with these words); a paper that is gone leaves the list with this button. */
function Delete({ id, say, done }: { id: string; say: string; done: (code: string | null) => void }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);

  async function send() {
    setBusy(true);
    setFail(false);
    try {
      const code = await postForm('/papers/delete', { id });
      setFail(code !== 'deleted');
      done(code);
    } catch {
      setFail(true);
    } finally {
      setBusy(false);
    }
  }

  if (!ask) {
    return (
      <Button variant="ghost" className="text-destructive hover:text-destructive -ml-3 h-11" onClick={() => setAsk(true)}>
        <Trash2 /> Удалить
      </Button>
    );
  }
  return (
    <div role="group" aria-label="Удалить документ" className="border-destructive border-l-2 pl-3.5">
      <p className="text-sm">{say} Вернуть будет нельзя.</p>
      {fail && (
        <p role="alert" className="text-warn mt-1.5 text-sm">
          Не получилось удалить. Обновите страницу и попробуйте ещё раз.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="destructive" className="h-11" disabled={busy} onClick={send}>
          Удалить
        </Button>
        <Button variant="ghost" className="h-11" disabled={busy} autoFocus onClick={() => setAsk(false)}>
          Отмена
        </Button>
      </div>
    </div>
  );
}

function PaperRow({ p, many, shared, done }: { p: Paper; many: boolean; shared: boolean; done: (code: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const said = p.src === 'say';
  const name = p.seller || p.title || p.label;
  const more = p.fuel ? p.fuel.text : p.title !== name ? p.title : null;
  return (
    <li className="border-hair border-b">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button className="hover:bg-accent flex w-full cursor-pointer items-start gap-3 py-3.5 text-left transition-colors sm:gap-5">
            <span className="fig w-11 shrink-0 pt-0.5 text-[21px]">{p.dateText ? p.dateText.slice(0, 5) : '—'}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] leading-tight text-white">{name}</span>
              <span className="text-faint mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
                <span className="tag tag-dim">{SHORT[p.kind] ?? p.label}</span>
                {p.warn.length > 0 && <span className="tag tag-warn">проверьте</span>}
                {p.fuel?.waiting && <span className="tag">ждёт заправку</span>}
                {more && <span>{more}</span>}
                {many && p.car && <span>{p.car}</span>}
              </span>
            </span>
            {p.total && (
              <span className="fig shrink-0 pt-0.5 text-[21px] whitespace-nowrap">
                <Amount text={p.total} />
              </span>
            )}
            <ChevronDown className={cn('text-faint mt-1 size-4 shrink-0 transition-transform', open && 'rotate-180')} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-6 pt-2 pb-7 sm:pl-16">
            {p.warn.length > 0 && (
              <Note tone="warn">
                {p.warn.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </Note>
            )}
            <dl className="space-y-2 text-sm">
              {p.seller && <Fact label="Продавец">{p.seller}</Fact>}
              {p.title && <Fact label={said ? 'Запись' : 'Документ'}>{p.title}</Fact>}
              <Fact label="Дата">{p.dateText ? p.dateText + (p.time ? ' ' + p.time : '') : said ? 'не названа' : 'на бумаге не видно'}</Fact>
              {p.fuel && (
                <>
                  <Fact label="Топливо">{p.fuel.text}</Fact>
                  <Fact label="Заправка">{p.fuel.refuel ?? (p.fuel.waiting ? 'ещё не пришла с машины, привяжу сам' : 'такой в журнале нет')}</Fact>
                </>
              )}
              {p.odo && <Fact label="Пробег">{approx(p.odo, p.odoEst) + (p.odoEst ? ', по поездкам' : '')}</Fact>}
              {p.services.length > 0 && <Fact label="Сделано">{p.services.join(', ')}</Fact>}
              {p.next && <Fact label="Следующее ТО">{p.next}</Fact>}
              {p.until && <Fact label="Действует до">{p.until}</Fact>}
              {p.note && <Fact label={said ? 'Заметка' : 'Вы написали'}>{p.note}</Fact>}
              <Fact label={said ? 'Сказано' : 'Прислан'}>{p.sentText}</Fact>
            </dl>
            {p.items.length > 0 && <Items items={p.items} />}
            {p.pages.length > 0 && <Pages pages={p.pages} />}
            <Delete
              id={p.id}
              say={
                (said ? 'Удалить эту запись?' : 'Удалить этот документ?') +
                (p.fuel?.refuel ? ' Его цена у заправки тоже пропадёт.' : '') +
                (shared ? ' Фото останется: на нём есть ещё один документ.' : '')
              }
              done={done}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** What the year cost, a line per kind; a sum per currency. */
function Totals({ rows }: { rows: Papers['totals'][number]['rows'] }) {
  return (
    <ul className="max-w-2xl">
      {rows.map((r) => (
        <li key={r.kind} className="border-hair flex items-baseline justify-between gap-x-4 border-b py-3">
          <span className="min-w-0 text-[15px]">
            {r.label}
            <span className="text-faint ml-2.5 text-xs whitespace-nowrap">
              {r.n} {plural(r.n, 'документ', 'документа', 'документов')}
            </span>
          </span>
          <span className="flex flex-wrap justify-end gap-x-5 gap-y-2">
            {r.sums.map((s) => (
              <span key={s} className="fig text-[24px] whitespace-nowrap">
                <Amount text={s} />
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** How to switch the reading on, step by step; bind: the bot has no chat yet. */
function Setup({ bind }: { bind: boolean }) {
  const steps: ReactNode[] = [
    'Откройте platform.claude.com, на странице Billing пополните баланс (от 5 $) и при желании задайте лимит расходов.',
    'Создайте ключ API (API keys → Create key). Scope — одно рабочее пространство, не Organization.',
    'В файле .env на сервере допишите строку RECV_CLAUDE_KEY=…',
    'Перезапустите: docker compose up -d',
    'Пришлите боту в Telegram фото чека или заказ-наряда.',
  ];
  if (bind)
    steps.unshift(
      <>
        Привяжите бота на странице{' '}
        <Link to="/tg" className={link}>
          Telegram
        </Link>
        .
      </>,
    );
  return (
    <Section title="Как включить" className="mt-8">
      <ol className="space-y-4">
        {steps.map((t, i) => (
          <li key={i} className="flex gap-4 text-sm">
            <span className="fig text-primary w-5 shrink-0 text-[22px]">{i + 1}</span>
            <span className="text-muted-foreground min-w-0 pt-0.5 break-words">{t}</span>
          </li>
        ))}
      </ol>
      <p className="text-faint mt-6 text-xs">Подробно — README сервера, «Чеки по фото: ключ Claude по шагам».</p>
    </Section>
  );
}

export default function PapersPage() {
  const [sp, setSp] = useSearchParams();
  const m = sp.get('m');
  const { data, error, reload } = useData<Papers>('/ui/api/papers' + (m ? '?m=' + encodeURIComponent(m) : ''), 30000);
  const none = !!data && !data.papers.length;
  // the bot's own state matters only while there is nothing here yet: is it bound?
  const tg = useData<Tg>(none ? '/ui/api/tg' : null).data;
  const [want, setWant] = useState<number | null>(null);
  if (error && !data) return <Failed error={error} retry={() => reload()} />;
  if (!data) return <Loading />;
  const { state, papers, totals } = data;
  const bind = !!tg && !(tg.on && tg.bound);
  const years = [...new Set(papers.map((p) => placeOf(p).year))].sort((a, b) => b - a);
  const year = want !== null && years.includes(want) ? want : years[0];
  const rows = totals.find((t) => t.year === year)?.rows ?? [];
  const many = new Set(papers.map((p) => p.car)).size > 1;
  // two papers on one photo: it goes with the last of them
  const shared = (p: Paper) => papers.some((q) => q !== p && q.pages.some((x) => p.pages.some((y) => y.href === x.href)));
  const done = (code: string | null) => {
    setSp(code ? { m: code } : {}, { replace: true });
    reload(true);
  };
  return (
    <>
      <PageHeader kicker="Машина" title="Документы" sub="Чеки, заказ-наряды и другие бумаги с ваших фото" />
      <div className="space-y-2.5 empty:hidden">
        {data.message && <Note tone={m === 'deleted' ? 'ok' : 'warn'}>{data.message}</Note>}
        <Note tone={state.on && state.why ? 'warn' : 'info'}>
          <span className="block first-letter:uppercase">{readingText(state)}</span>
          {!state.on && !none && state.why?.includes('RECV_CLAUDE_KEY') && <span className="mt-0.5 block">Чтобы читать новые, задайте RECV_CLAUDE_KEY в файле .env на сервере и перезапустите: docker compose up -d</span>}
          {state.why?.includes('Telegram') && (
            <span className="mt-0.5 block">
              Подробности на странице{' '}
              <Link to="/tg" className={link}>
                Telegram
              </Link>
              .
            </span>
          )}
        </Note>
      </div>
      {none ? (
        state.on ? (
          <div className="mt-8">
            <Empty title="Документов пока нет">
              Пришлите боту в Telegram фото чека или заказ-наряда, можно PDF. Бот прочитает дату, сумму, работы и пробег, а цену топлива сам запишет к заправке.
              {bind && (
                <>
                  {' '}
                  Сначала привяжите бота на странице{' '}
                  <Link to="/tg" className={link}>
                    Telegram
                  </Link>
                  .
                </>
              )}
            </Empty>
          </div>
        ) : (
          <Setup bind={bind} />
        )
      ) : (
        <>
          <Section
            title={year ? 'Итого за ' + year + ' год' : yearText(year)}
            className="mt-8"
            actions={
              years.length > 1 ? (
                <Tabs value={String(year)} onValueChange={(v) => setWant(Number(v))} className="max-w-full overflow-x-auto">
                  <TabsList className="!h-11">
                    {years.map((y) => (
                      <TabsTrigger key={y} value={String(y)} className="min-w-14">
                        {yearText(y)}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              ) : undefined
            }
          >
            <Totals rows={rows} />
          </Section>
          {byMonth(papers, year).map(([month, list]) => (
            <Section key={year + '-' + month} title={month ? MONTHS[month - 1] : 'Дата неизвестна'} className="mt-10">
              <ul className="-mt-2">
                {list.map((p) => (
                  <PaperRow key={p.id} p={p} many={many} shared={shared(p)} done={done} />
                ))}
              </ul>
            </Section>
          ))}
        </>
      )}
      {data.unread && (
        <Section title="Не прочитано" className="mt-10">
          <p className="text-faint text-sm">Фото из приложения, которые прочитать не вышло. Они лежат здесь, пока вы их не удалите.</p>
          <ul>
            {data.unread.map((x) => (
              <li key={x.id} className="border-hair space-y-4 border-b py-5">
                <p className="text-sm">
                  {x.sentText}: {x.why}
                </p>
                {x.note && <p className="text-faint text-sm">Вы написали: {x.note}</p>}
                <Pages pages={x.pages} />
                <Delete id={x.id} say="Удалить эти фото?" done={done} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
