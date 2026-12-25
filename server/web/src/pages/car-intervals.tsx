import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import type { CardValues, CarCard, CarRow, CarTable } from '@/lib/types';
import {
  FIELDS, KM_WRONG, MONTHS, TOGETHER, WHOSE, changes, countText, differs, drafts, fieldOf, intervalRows, inverse, isTerm, keepDraft, kmText, monthsText, offers, readKm, sourceText, termText, typed, untouched, valueText,
  type Field, type Term,
} from '@/lib/car-set';
import { browserStore, type Doing, type Saver, type Send } from '@/lib/use-car-save';
import { cn } from '@/lib/utils';
import { Section } from '@/components/common';
import { Trouble, useSlow } from '@/components/saved';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { SelectField, TextField } from '@/components/ui/field';

const busy = (d: Doing | undefined) => d?.is === 'sending' || d?.is === 'offline';
const YEAR = new Date().getFullYear();

/* ---------------- the car ---------------- */

type Form = Partial<Record<Field, string>>;
const EMPTY: CardValues = { make: null, model: null, series: null, engine: null, year: null, power: null, turbo: null, gear: null, awd: null, kw: null };
const formOf = (own: CardValues): Form => Object.fromEntries(FIELDS.map((f) => [f.field, typed(own[f.field], f.field)]));

/** A change of the card, and what takes it back. */
export function cardChange(save: Saver, card: CarCard, set: Partial<CardValues>, o: { draft?: string; key?: string } = {}): Send {
  const back = inverse({ ...EMPTY, ...card.own }, set);
  return { key: o.key || 'card', to: 'car/card', body: { set }, draft: o.draft, undo: () => () => void save.send({ key: 'undo', to: 'car/card', body: { set: back }, text: 'Вернул как было' }) };
}

/** A value. Whose it is stands under his own: the rest is said once for all. */
function Value({ label, value, who }: { label: string; value: string | null; who: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="label mb-2 !tracking-[0.12em]">{label}</dt>
      <dd>
        <span className={cn('block text-[15px] leading-tight break-words', value ? 'text-white' : 'text-faint')}>{value || 'не знаю'}</span>
        {who && <span className={cn('mt-1 block text-xs', who === 'указали вы' ? 'text-primary' : 'text-muted-foreground')}>{who}</span>}
      </dd>
    </div>
  );
}

export function CardSection({ car, card, save, open }: { car: string; card: CarCard; save: Saver; open: boolean }) {
  const own = { ...EMPTY, ...card.own };
  const [kept] = useState(() => {
    const k = drafts(browserStore(), car).card, c = k && changes(own, k, YEAR);
    return c && Object.keys({ ...c.set, ...c.wrong }).length ? k : null;
  });
  const [form, setForm] = useState<Form | null>(kept || open ? { ...formOf(own), ...kept } : null);
  const [wrong, setWrong] = useState<Form>({});
  const box = useRef<HTMLFormElement>(null), edit = useRef<HTMLButtonElement>(null);
  const d = save.doing.card, sends = busy(d), slow = useSlow(d?.is === 'sending');
  const any = FIELDS.some((f) => own[f.field] !== null), known = FIELDS.some((f) => card.values[f.field] !== null);
  // the name is the make and the model; the other eight stand under it
  const named = (own.make !== null || own.model !== null) && FIELDS.some((f) => card.from[f.field] && card.from[f.field] !== 'owner'), others = FIELDS.filter((f) => f.field !== 'make' && f.field !== 'model');

  const shown = !!form;
  useEffect(() => {
    if (shown) box.current?.focus({ preventScroll: true });
  }, [shown]);

  const put = (f: Field, v: string) => {
    if (!form) return;
    const next = { ...form, [f]: v };
    setForm(next);
    setWrong((w) => ({ ...w, [f]: undefined }));
    if (d) save.drop('card');
    keepDraft(browserStore(), car, 'card', Object.keys(changes(own, next, YEAR).set).length || Object.keys(changes(own, next, YEAR).wrong).length ? (next as Record<string, string>) : null);
  };
  const close = () => {
    save.drop('card');
    keepDraft(browserStore(), car, 'card', null);
    setForm(null);
    setWrong({});
    requestAnimationFrame(() => edit.current?.focus());
  };
  const clear = () => {
    const none = Object.fromEntries(FIELDS.map((f) => [f.field, '']));
    setForm(none);
    setWrong({});
    if (d) save.drop('card');
    keepDraft(browserStore(), car, 'card', none);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || sends) return;
    const c = changes(own, form, YEAR);
    setWrong(c.wrong);
    if (Object.keys(c.wrong).length) return requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
    if (!Object.keys(c.set).length) return close();
    if (await save.send(cardChange(save, card, c.set, { draft: 'card' }))) close();
  };
  const said = (f: Field) => wrong[f] || (d?.is === 'wrong' && d.field === f ? d.text : null);

  return (
    <section aria-label="Машина">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[22px] leading-tight font-bold break-words text-white">{card.title || 'Машина пока неизвестна'}</h2>
          <p className="mt-1.5 text-sm">
            {card.byText && <span className="text-muted-foreground">{card.byText}</span>}
            {named && <span className="text-primary">{card.byText ? ' · ' : ''}название указали вы</span>}
            {!card.title && !card.byText && <span className="text-muted-foreground">Укажите, что знаете: сроки посчитаются точнее. Пока они такие, как обычно советуют.</span>}
          </p>
        </div>
        {!form && (
          <Button ref={edit} variant="outline" className="h-11 sm:h-9" onClick={() => setForm(formOf(own))}>
            {known ? 'Изменить' : 'Указать'}
          </Button>
        )}
      </div>
      {!form ? known && (
        <dl className="mt-6 grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-4 xl:grid-cols-8">
          {others.map((f) => (
            <Value key={f.field} label={f.label} value={valueText(f, card.values[f.field])} who={sourceText(card, f.field)} />
          ))}
        </dl>
      ) : (
        <form ref={box} onSubmit={submit} noValidate className="mt-6 outline-none" aria-label="Что за машина" tabIndex={-1}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
            {FIELDS.map((f) => {
              const mine = own[f.field] !== null, now = mine ? null : valueText(f, card.values[f.field]);
              const one = { label: f.label, error: said(f.field), value: form[f.field] ?? '', disabled: sends };
              const none = now || (mine ? 'автоматически' : 'не знаю');
              if (f.kind === 'pick' || f.kind === 'year')
                return (
                  <SelectField key={f.field} {...one} dim={!one.value} onChange={(e) => put(f.field, e.target.value)}>
                    <option value="">{none}</option>
                    {f.kind === 'year' ? years(form.year).filter((y) => y !== now).map((y) => <option key={y}>{y}</option>) : f.options!.filter((o) => (o.short || o.label) !== now).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                  </SelectField>
                );
              return (
                <TextField key={f.field} {...one} maxLength={60} inputMode={f.kind === 'kw' ? 'numeric' : undefined} unit={f.kind === 'kw' ? 'л. с.' : undefined} placeholder={(f.kind === 'kw' && !mine && card.values.kw !== null ? typed(card.values.kw, 'kw') : now) || (mine ? 'автоматически' : 'не знаю')} onChange={(e) => put(f.field, e.target.value)} />
              );
            })}
          </div>
          <p className="text-muted-foreground mt-5 text-xs">Серым показано то, что сервер определил сам. Неверно? Укажите своё. Сотрёте своё, вернётся автоматическое.</p>
          <div className="mt-5 empty:hidden">{!(d?.is === 'wrong' && fieldOf(d.field)) && <Trouble d={d} again={() => save.again('card')} />}</div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button type="submit" className="h-11 min-w-32" disabled={sends}>
              {slow ? 'Сохраняю…' : 'Сохранить'}
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={close}>
              Отмена
            </Button>
            {any && (
              <Button type="button" variant="ghost" className="text-muted-foreground h-11 sm:ml-auto" disabled={sends} onClick={clear}>
                Вернуть автоматические
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
const years = (own: string | undefined) => {
  const l = Array.from({ length: YEAR + 1 - 1980 + 1 }, (_, i) => String(YEAR + 1 - i));
  return own && !l.includes(own) ? l.concat([own]) : l;
};

/** The one value that would change the intervals most: a tap answers. «Не знаю»: it is not asked again. */
export function CardAsk({ card, save, edit }: { card: CarCard; save: Saver; edit: () => void }) {
  const d = save.doing.ask, sends = busy(d);
  if (!card.ask || !card.askField) return null;
  return (
    <Ask text={card.ask} hint="От этого зависят сроки." d={d} again={() => save.again('ask')}>
      {card.askOptions.map((o) => (
        <Button key={o.label} variant="outline" className="h-11" disabled={sends} onClick={() => void save.send(cardChange(save, card, o.set, { key: 'ask' }))}>
          {o.label}
        </Button>
      ))}
      {!card.askOptions.length && (
        <Button variant="outline" className="h-11" onClick={edit}>
          Указать
        </Button>
      )}
      <Button variant="ghost" className="text-muted-foreground h-11" disabled={sends} onClick={() => void save.send({ key: 'ask', to: 'car/card', body: { skip: card.askField } })}>
        Не знаю
      </Button>
    </Ask>
  );
}

/** A question with its answers. */
export function Ask({ text, hint, d, again, wide, children }: { text: string; hint?: string; /** a form stands there */ wide?: boolean; d: Doing | undefined; again: () => void; children: ReactNode }) {
  return (
    <div role="group" aria-label={text} className="border-primary border-l-2 py-1.5 pl-3.5">
      <div className={cn('gap-x-8 md:flex md:justify-between', !wide && 'md:items-center')}>
        <div className="min-w-0">
          <p className="text-sm font-bold text-white">{text}</p>
          {hint && <p className="text-muted-foreground mt-0.5 text-sm">{hint}</p>}
        </div>
        <div className={cn('mt-3 flex flex-wrap gap-2 md:mt-0', wide ? 'md:w-full md:max-w-md' : 'md:shrink-0')}>{children}</div>
      </div>
      <div className="mt-3 empty:hidden">
        <Trouble d={d} again={again} typed={false} />
      </div>
    </div>
  );
}

/* ---------------- the intervals ---------------- */

const NONE: Term = { km: null, months: null };
const kmField = (km: number | null) => (km === null ? '' : kmText(km).replace(/\D+$/, ''));

/** A distance and a time, whichever comes first. The parent keeps what is typed. */
function TermForm({ v, set, near, own, d, again, changed, onSave, onBack, backText, onClose, submitText = 'Сохранить', autoFocus }: {
  v: { km: string; months: string };
  /** same: the same number in better letters, no change of his */
  set: (v: { km: string; months: string }, same?: boolean) => void;
  near: (number | null | undefined)[];
  /** several works that differ in it: left alone, each keeps its own */
  own?: { km: boolean; months: boolean };
  d: Doing | undefined;
  again: () => void;
  changed?: string;
  onSave: (t: Term, keep: 'km' | 'months' | null) => void;
  onBack?: () => void;
  backText?: string;
  onClose: () => void;
  submitText?: string;
  autoFocus?: boolean;
}) {
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null), group = useId();
  const sends = busy(d), slow = useSlow(d?.is === 'sending'), km = readKm(v.km), months = v.months && v.months !== 'none' ? Number(v.months) : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sends) return;
    const say = km === undefined ? KM_WRONG : km === null && months === null ? 'Укажите пробег или время' : null;
    setErr(say);
    if (say) return box.current?.querySelector('input')?.focus();
    onSave({ km: km!, months }, km === null && own?.km ? 'km' : months === null && own?.months && v.months !== 'none' ? 'months' : null);
  };
  const change = (x: Partial<typeof v>) => {
    setErr(null);
    set({ ...v, ...x });
  };
  const server = d?.is === 'wrong' ? d : null, opts = months && !MONTHS.includes(months) ? MONTHS.concat([months]).sort((a, b) => a - b) : MONTHS;
  return (
    <form ref={box} onSubmit={submit} noValidate>
      <div className="grid grid-cols-2 gap-x-4">
        <TextField label="Пробег" unit="км" inputMode="numeric" value={v.km} disabled={sends} autoFocus={autoFocus} error={err || (server?.field === 'km' ? server.text : null)} placeholder={own?.km ? 'как было' : 'нет'} onChange={(e) => change({ km: e.target.value })} onBlur={() => typeof km === 'number' && set({ ...v, km: kmField(km) }, true)} />
        <SelectField label="Или время, что раньше" value={v.months} disabled={sends} error={server?.field === 'months' ? server.text : null} onChange={(e) => change({ months: e.target.value })}>
          <option value="">{own?.months ? 'как было' : 'не считать'}</option>
          {own?.months && <option value="none">не считать</option>}
          {opts.map((m) => (
            <option key={m} value={m}>
              {monthsText(m)}
            </option>
          ))}
        </SelectField>
      </div>
      <div role="group" aria-labelledby={group} className="mt-3 flex flex-wrap gap-1.5">
        <span id={group} className="sr-only">
          Пробег из списка
        </span>
        {offers(near).map((n) => (
          <button key={n} type="button" aria-pressed={km === n} disabled={sends} onClick={() => change({ km: kmField(n) })} className={cn('focus-visible:ring-ring/50 h-9 cursor-pointer rounded-sm border px-3 text-sm whitespace-nowrap tabular-nums outline-none transition-colors focus-visible:ring-[3px] disabled:opacity-50', km === n ? 'border-primary text-white' : 'border-input text-muted-foreground hover:text-foreground hover:border-muted-foreground')}>
            {kmField(n)}
          </button>
        ))}
      </div>
      <div className="mt-4 empty:hidden">{!(server && (server.field === 'km' || server.field === 'months')) && <Trouble d={d} again={again} changed={changed} />}</div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" className="h-11 min-w-32" disabled={sends}>
          {slow ? 'Сохраняю…' : submitText}
        </Button>
        {onBack && (
          <Button type="button" variant="outline" className="h-11" disabled={sends} onClick={onBack}>
            {backText}
          </Button>
        )}
        <Button type="button" variant="ghost" className="h-11" onClick={onClose}>
          Отмена
        </Button>
      </div>
    </form>
  );
}

const by = (r: CarRow) => r.interval?.by || null;
const formTerm = (t: Term) => ({ km: kmField(t.km), months: t.months === null ? '' : String(t.months) });
/** What stands when his own is put away. */
const calc = (r: CarRow): Term | null => (isTerm(r.interval?.usual) ? r.interval!.usual! : null);
const calcWord = (r: CarRow) => (r.interval?.usual?.by === 'car' ? 'расчёт' : 'обычно');
/** Why this number, short enough for the list. */
function whyOf(r: CarRow): string {
  const i = r.interval!, c = calc(r);
  if (i.by === 'owner') return c ? calcWord(r) + ' ' + termText(c) : '';
  if (i.by === 'car') return (i.parts?.length ? i.parts.join(', ') : i.why) || '';
  return '';
}

/** Whose number and how much: his own are white with a blue word, all others grey. */
function Line({ r }: { r: CarRow }) {
  const i = r.interval!, own = i.by === 'owner', why = whyOf(r);
  return (
    <span className="flex min-w-0 flex-1 items-start gap-x-4">
      <span className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:items-baseline md:gap-x-6">
        <span className="block text-[15px] leading-tight text-white">{r.name}</span>
        <span className="mt-1.5 block text-xs leading-snug md:mt-0">
          {i.by && <span className={own ? 'tag !border-primary bg-primary mr-2 !text-white' : 'text-muted-foreground'}>{WHOSE[i.by]}</span>}
          {why && <span className="text-muted-foreground">{(i.by === 'car' ? ': ' : '') + why}</span>}
        </span>
      </span>
      <span className={cn('shrink-0 text-right md:w-28', own ? 'text-white' : 'text-muted-foreground')}>
        {isTerm(i) ? (
          <>
            <span className="fig block text-[22px] !leading-none !text-inherit">{i.km !== null ? kmText(i.km) : (i.months === 12 ? '1\u00a0' : '') + monthsText(i.months!)}</span>
            {i.km !== null && i.months !== null && <span className="mt-1.5 block text-xs">или {monthsText(i.months)}</span>}
          </>
        ) : (
          <span className="text-faint text-sm">нет срока</span>
        )}
      </span>
    </span>
  );
}

/** A row: its number, whose it is and why; opened it is changed right there. */
function IntervalRow({ r, car, save, first }: { r: CarRow; car: string; save: Saver; first: boolean }) {
  const key = 'row:' + r.id, i = r.interval!, start = formTerm(i);
  const [v, setV] = useState(() => {
    // (what is on the server by now needs no form)
    const k = drafts(browserStore(), car)[key];
    return k && (k.km !== start.km || k.months !== start.months) ? { km: k.km || '', months: k.months || '' } : null;
  });
  const [open, setOpen] = useState<boolean>(first || v !== null);
  const top = useRef<HTMLButtonElement>(null), here = useRef<HTMLLIElement>(null);
  const d = save.doing[key], form = v || start, c = calc(r);
  useEffect(() => {
    if (first) here.current?.scrollIntoView({ block: 'center' });
  }, [first]);

  const type = (x: { km: string; months: string }, same?: boolean) => {
    setV(x);
    // (a field that goes grey while the change is on its way loses the focus: that must not stop it)
    if (same) return;
    if (d) save.drop(key);
    keepDraft(browserStore(), car, key, x.km === start.km && x.months === start.months ? null : x);
  };
  const close = () => {
    save.drop(key);
    keepDraft(browserStore(), car, key, null);
    setV(null);
    setOpen(false);
    top.current?.focus();
  };
  const put = async (t: Term) => {
    if (untouched([r], t)) return close();
    if (await save.send(intervalChange(save, key, [r.id], t, key))) close();
  };
  return (
    <li ref={here} className="border-hair border-b">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button ref={top} className="hover:bg-accent focus-visible:ring-ring/50 flex w-full scroll-my-28 cursor-pointer items-start gap-3 py-4 text-left outline-none transition-colors focus-visible:ring-[3px] sm:gap-5">
            <Line r={r} />
            <ChevronDown className={cn('text-faint mt-0.5 size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="grid gap-x-12 gap-y-6 pt-2 pb-8 md:grid-cols-2" onKeyDown={(e) => e.key === 'Escape' && close()}>
            <div className="text-muted-foreground max-w-xl space-y-2.5 text-sm leading-relaxed">
              <Why r={r} c={c} />
            </div>
            <TermForm
              v={form}
              set={type}
              near={[i.km, c?.km]}
              d={d}
              again={() => save.again(key)}
              changed={'Теперь здесь ' + (isTerm(i) ? termText(i) : 'нет срока') + '. Чтобы поставить ваш, сохраните ещё раз.'}
              onSave={put}
              onBack={i.by === 'owner' ? () => put(NONE) : undefined}
              backText={i.usual?.by === 'car' ? 'Вернуть расчёт' : c ? 'Вернуть обычный' : 'Убрать срок'}
              onClose={close}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

function Why({ r, c }: { r: CarRow; c: Term | null }) {
  const i = r.interval!, own = i.by === 'owner', car = own ? i.usual?.by === 'car' : i.by === 'car';
  return (
    <>
      {own && <p className="text-white">Этот срок поставили вы.</p>}
      {car && (
        <div>
          <p className={own ? '' : 'text-white'}>{own && c ? 'По расчёту для вашей машины было бы ' + termText(c) + '.' : 'Посчитали для вашей машины.'}</p>
          {i.parts && i.parts.length > 0 && (
            <ul className="mt-1.5 space-y-0.5" aria-label="Почему">
              {i.parts.map((p) => (
                <li key={p} className="relative pl-3.5 before:absolute before:left-0 before:content-['·']">
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!car && c && own && <p>Обычно советуют {termText(c)}.</p>}
      {!car && i.by === 'usual' && <p className="text-white">Обычный срок, без учёта вашей машины.</p>}
      {i.why && !(car && i.parts?.length) && <p>{i.why}{/[.!?]$/.test(i.why) ? '' : '.'}</p>}
      {!isTerm(i) && !i.why && <p>Меняют по состоянию. Можно поставить свой срок.</p>}
      {(r.next || r.notes[0]) && (
        <p className="border-hair border-t pt-2.5">
          {r.next && <span className={cn('block first-letter:uppercase', r.state === 'due' && r.next.by !== 'usual' ? 'text-warn' : 'text-foreground')}>{r.next.text}</span>}
          {!r.next && <span className="text-foreground block">{r.notes[0]}</span>}
          {r.fromNew && <span className="block text-xs">Записей о замене нет, считаем с завода</span>}
          {r.also && <span className="block text-xs">{r.also}</span>}
        </p>
      )}
    </>
  );
}

/** His interval for some rows; null and null: his own is put away. */
function intervalChange(save: Saver, key: string, rows: string[], t: Term, draft?: string, keep: 'km' | 'months' | null = null): Send {
  return {
    key, to: 'health/mark', body: { do: 'interval', ...(rows.length > 1 ? { rows } : { row: rows[0] }), km: t.km, months: t.months, ...(keep ? { keep } : {}) }, draft,
    undo: (a) => (a.mark ? () => void save.send({ key: 'undo', to: 'health/mark', body: { do: 'undo', of: a.mark }, text: 'Вернул как было' }) : null),
  };
}

function Tick({ on, set, disabled, label, children, className }: { on: boolean | 'some'; set: (on: boolean) => void; disabled?: boolean; label?: string; children?: ReactNode; className?: string }) {
  const el = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (el.current) el.current.indeterminate = on === 'some';
  }, [on]);
  return (
    <label className={cn('flex items-start gap-4', disabled ? 'opacity-45' : 'cursor-pointer', className)}>
      <input ref={el} type="checkbox" aria-label={label} checked={on === true} disabled={disabled} onChange={(e) => set(e.target.checked)} className="accent-primary focus-visible:outline-ring mt-px size-5 shrink-0 scroll-my-28 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2" />
      {children}
    </label>
  );
}

export function IntervalList({ car, table, save, row }: { car: string; table: CarTable; save: Saver; row: string | null }) {
  const { timed, free } = useMemo(() => intervalRows(table.rows, table.groups), [table]);
  const kept = useMemo(() => drafts(browserStore(), car).many, [car]);
  const [picked, setPicked] = useState<string[] | null>(kept?.rows ? kept.rows.split(',').filter((id) => timed.concat(free).some((r) => r.id === id)) : null);
  const [asks, setAsks] = useState(!!kept?.rows);
  const [v, setV] = useState({ km: kept?.km || '', months: kept?.months || '' });
  const [more, setMore] = useState(() => free.some((r) => r.id === row || !!drafts(browserStore(), car)['row:' + r.id]));
  const choose = useRef<HTMLButtonElement>(null);
  const all = timed.concat(free), sel = picked || [], rows = sel.map((id) => all.find((r) => r.id === id)).filter((r): r is CarRow => !!r), his = rows.filter((r) => by(r) === 'owner');
  const d = save.doing.many, full = sel.length >= TOGETHER;
  const names = all.filter((r) => sel.includes(r.id)).map((r, i) => (i ? r.name[0]!.toLowerCase() + r.name.slice(1) : r.name)).join(', ');

  const flip = (ids: string[], on: boolean) => setPicked((p) => (on ? (p || []).concat(ids.filter((x) => !(p || []).includes(x))).slice(0, TOGETHER) : (p || []).filter((x) => !ids.includes(x))));
  const type = (x: { km: string; months: string }, same?: boolean) => {
    setV(x);
    if (same) return;
    if (d) save.drop('many');
    keepDraft(browserStore(), car, 'many', { ...x, rows: sel.join(',') });
  };
  const shut = () => {
    save.drop('many');
    keepDraft(browserStore(), car, 'many', null);
    setAsks(false);
  };
  const end = () => {
    shut();
    setPicked(null);
    requestAnimationFrame(() => choose.current?.focus());
  };
  const begin = () => {
    if (picked) return end();
    // (its bar comes where the last «Записал» stands)
    save.hush();
    setPicked([]);
  };
  const put = async (t: Term, ids: string[], keep: 'km' | 'months' | null = null) => {
    if (!keep && isTerm(t) && untouched(rows, t)) return end();
    if (await save.send(intervalChange(save, 'many', ids, t, 'many', keep))) end();
  };
  const ask = () => {
    // what they all have already is a good beginning
    const f = rows[0]!.interval!, d = differs(rows);
    setV(formTerm({ km: d.km ? null : f.km, months: d.months ? null : f.months }));
    setAsks(true);
  };

  const row1 = (r: CarRow) =>
    picked ? (
      <li key={r.id} className="border-hair border-b">
        <Tick on={sel.includes(r.id)} disabled={full && !sel.includes(r.id)} set={(on) => flip([r.id], on)} className="hover:bg-accent py-4 transition-colors">
          <Line r={r} />
        </Tick>
      </li>
    ) : (
      <IntervalRow key={r.id} r={r} car={car} save={save} first={r.id === row} />
    );
  return (
    <>
      <Section
        title="Интервалы"
        sub={<span className="text-muted-foreground text-[13px]">{countText(timed)}</span>}
        actions={
          <Button ref={choose} variant="outline" className="h-11 sm:h-9" aria-pressed={!!picked} onClick={begin}>
            {picked ? 'Отменить выбор' : 'Выбрать несколько'}
          </Button>
        }
      >
        {table.groups.map((g) => {
          const list = timed.filter((r) => r.group === g.id), ids = list.map((r) => r.id), n = ids.filter((x) => sel.includes(x)).length;
          return list.length ? (
            <div key={g.id} className="mb-9">
              <div className="flex items-center gap-4 border-b pb-2.5">
                <h3 className="text-muted-foreground text-[13px]">
                  {picked && list.length > 1 ? (
                    <Tick label={g.name + ': все'} on={n === ids.length ? true : n ? 'some' : false} disabled={full && !n} set={(on) => flip(ids, on)}>
                      {g.name}
                    </Tick>
                  ) : (
                    g.name
                  )}
                </h3>
              </div>
              <ul>{list.map(row1)}</ul>
            </div>
          ) : null;
        })}
        {free.length > 0 && (
          <Collapsible open={more} onOpenChange={setMore}>
            <CollapsibleTrigger asChild>
              <button className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border-b text-left text-[13px] outline-none focus-visible:ring-[3px]">
                Меняют по состоянию, без срока · {free.length}
                <ChevronDown className={cn('text-faint size-4 shrink-0 transition-transform', more && 'rotate-180')} aria-hidden />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul>{free.map(row1)}</ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </Section>

      {picked && (
        <>
          <div className="h-24" aria-hidden />
          {createPortal(
          <div role="region" aria-label="Выбранное" className="bg-popover pb-safe fixed inset-x-0 bottom-0 z-40 border-t lg:left-56">
            <div className="mx-auto flex min-h-[4.25rem] max-w-[1180px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 lg:px-12">
              <span role="status" className={cn('mr-auto text-sm text-white', his.length > 0 && 'w-full sm:w-auto')}>
                {sel.length ? 'Выбрано: ' + sel.length : 'Отметьте, что менять вместе'}
                {full && <span className="text-muted-foreground block text-xs">больше {TOGETHER} сразу нельзя</span>}
              </span>
              {his.length > 0 && (
                <Button variant="outline" className="h-11" disabled={busy(d)} onClick={() => put(NONE, his.map((r) => r.id))}>
                  Вернуть расчёт
                </Button>
              )}
              <Button className="h-11" disabled={!sel.length || busy(d)} onClick={ask}>
                Задать срок
              </Button>
              {!asks && d && d.is !== 'sending' && (
                <div className="w-full">
                  <Trouble d={d} again={() => save.again('many')} typed={false} />
                </div>
              )}
            </div>
          </div>,
            document.body,
          )}
        </>
      )}
      <Dialog open={asks && rows.length > 0} onOpenChange={(on) => !on && shut()}>
        <DialogContent title={rows.length > 1 ? 'Один срок на всё' : 'Свой срок'}>
          <p className="text-muted-foreground mb-5">
            {names}
            {(differs(rows).km || differs(rows).months) && <span className="mt-1.5 block text-xs">«Как было»: у каждой работы останется её прежнее число.</span>}
          </p>
          <TermForm v={v} set={type} near={rows.map((r) => r.interval!.km)} own={differs(rows)} d={d} again={() => save.again('many')} onSave={(t, keep) => put(t, sel, keep)} onClose={shut} autoFocus />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Something typed here that the server has not got yet. */
export const leftOver = (car: string) => Object.keys(drafts(browserStore(), car)).some((k) => !k.startsWith('ask:'));
