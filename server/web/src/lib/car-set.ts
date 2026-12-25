// What the owner changes on «Техсостояние»: the intervals and the card of the car (server/HEALTH.md). No React and no page here: the words of a
// term, what is sent, how an answer is understood, and what this browser keeps until the server has it. tools/car_set_check.js.
import type { CarCard, CardValues, CarInterval, CarRow, CarTable } from './types';

/* ---------------- words ---------------- */

const NB = '\u00a0';
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
export const kmText = (km: number) => thousands(km) + NB + 'км';

function plural(n: number, one: string, few: string, many: string) {
  const a = n % 100, b = n % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
}
/** 12 «год», 24 «2 года», 18 «1,5 года», 6 «полгода», 7 «7 мес.» */
export function monthsText(m: number): string {
  if (m === 6) return 'полгода';
  if (m === 12) return 'год';
  if (m === 18) return '1,5' + NB + 'года';
  return m % 12 ? m + NB + 'мес.' : m / 12 + NB + plural(m / 12, 'год', 'года', 'лет');
}
export type Term = { km: number | null; months: number | null };
export const isTerm = (t: Term | null | undefined): boolean => !!t && (t.km !== null || t.months !== null);
export const sameTerm = (a: Term, b: Term) => a.km === b.km && a.months === b.months;
/** «4 000 км или год» */
export const termText = (t: Term) => [t.km !== null ? kmText(t.km) : null, t.months !== null ? monthsText(t.months) : null].filter(Boolean).join(' или ');

/** The server's own words with spaces that do not break: «4 000 км», «306 л. с.» stay in one piece at the end of a line. */
export const glue = (s: string) => s.replace(/(\d) (?=\d{3}(?!\d))/g, '$1' + NB).replace(/(\d) (?=(км|мес|год|года|лет|кВт|л\. ?с|дн|день|дня|дней)(?![а-яё]))/g, '$1' + NB).replace(/л\. с\./g, 'л.' + NB + 'с.');
const glued = <T,>(v: T): T => (typeof v === 'string' ? (glue(v) as T) : Array.isArray(v) ? (v.map(glued) as T) : v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, glued(x)])) as T) : v);
/** ... of a whole table; what is sent back to the server is left as it came. */
export const gluedTable = (t: CarTable): CarTable => ({ ...t, head: glued(t.head), rows: glued(t.rows), asks: t.asks.map((a) => ({ ...a, text: glued(a.text) })), card: t.card && { ...t.card, facts: glued(t.card.facts) } });

/** Whose number it is, in a word or two. */
export const WHOSE: Record<'owner' | 'car' | 'usual', string> = { owner: 'ваш', car: 'посчитано', usual: 'обычно' };

/** «7 ваших, 5 посчитано, 4 обычных» */
export function countText(rows: { interval: CarInterval | null }[]): string {
  const n = (by: string) => rows.filter((r) => r.interval?.by === by).length, own = n('owner'), car = n('car'), usual = n('usual');
  return [own && own + ' ' + plural(own, 'ваш', 'ваших', 'ваших'), car && car + ' посчитано', usual && usual + ' ' + plural(usual, 'обычный', 'обычных', 'обычных')].filter(Boolean).join(', ');
}

/** The rows that can have an interval: with a number, and those without one (worn out, not timed). */
export function intervalRows(rows: CarRow[], groups: { id: string }[]) {
  const at = (r: CarRow) => groups.findIndex((g) => g.id === r.group), can = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.interval?.can && at(r) >= 0);
  // by group; inside of one the names in order, not by what is due: a row stays in its place when its number changes
  const list = can.sort((a, b) => at(a.r) - at(b.r) || ORDER.indexOf(a.r.id) - ORDER.indexOf(b.r.id) || a.i - b.i).map((x) => x.r);
  return { timed: list.filter((r) => isTerm(r.interval)), free: list.filter((r) => !isTerm(r.interval)) };
}
const ORDER = ['oil', 'air_filter', 'spark_plugs', 'coolant', 'belt', 'fuel_filter', 'aux_belt', 'gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil', 'brake_fluid', 'pads_front', 'pads_rear', 'discs_front', 'discs_rear', 'cabin_filter', 'wipers', 'aircon'];

/* ---------------- what is typed ---------------- */

export const KM: [number, number] = [500, 300000];
export const TOGETHER = 8;
/** The kilometres as typed: «4 000», «4к», «4 тыс.» -> 4000; '' -> null; what is no number, or out of bounds -> undefined. */
export function readKm(text: string): number | null | undefined {
  const s = text.replace(/[\s\u00a0\u2009\u202f]/g, '').replace(/км\.?$/i, '').toLowerCase();
  if (!s) return null;
  const m = /^(\d{1,3}(?:[.,]\d{1,3})?|\d{1,7})(к|k|т|тыс\.?)?$/.exec(s);
  if (!m) return undefined;
  // «4.000» and «4,000» are four thousand, «4,5к» four and a half
  const n = m[2] ? Number(m[1]!.replace(',', '.')) * 1000 : Number(/^\d{1,3}[.,]\d{3}$/.test(m[1]!) ? m[1]!.replace(/[.,]/, '') : m[1]!.replace(',', '.'));
  return Number.isInteger(n) && n >= KM[0] && n <= KM[1] ? n : undefined;
}
export const KM_WRONG = 'От 500 до 300' + NB + '000' + NB + 'км';

/** The numbers offered at a tap: near those of the rows, both kinds when they are far apart; none for what goes by time alone. */
export function offers(near: (number | null | undefined)[]): number[] {
  const n = near.filter((x): x is number => typeof x === 'number'), low = Math.min(...n);
  if (!n.length) return [];
  if (low < 30000 && Math.max(...n) >= 30000) return [4000, 10000, 40000, 60000];
  return low <= 9000 ? [4000, 5000, 7000, 10000] : low < 30000 ? [7000, 10000, 15000, 20000] : [30000, 40000, 60000, 80000];
}
export const MONTHS = [6, 12, 18, 24, 36, 48, 60, 72, 96, 120];

/* ---------------- the card ---------------- */

export type Field = keyof CardValues;
export type Shown = { field: Field; label: string; kind: 'text' | 'year' | 'kw' | 'pick'; options?: { v: string; label: string; short?: string }[] };
const YES = [{ v: 'true', label: 'Есть' }, { v: 'false', label: 'Нет' }];
/** In the order of the page. */
export const FIELDS: Shown[] = [
  { field: 'make', label: 'Марка', kind: 'text' },
  { field: 'model', label: 'Модель', kind: 'text' },
  { field: 'series', label: 'Кузов', kind: 'text' },
  { field: 'year', label: 'Год', kind: 'year' },
  { field: 'engine', label: 'Мотор', kind: 'text' },
  { field: 'power', label: 'Топливо', kind: 'pick', options: [{ v: 'petrol', label: 'Бензин' }, { v: 'diesel', label: 'Дизель' }, { v: 'hybrid', label: 'Гибрид' }, { v: 'electric', label: 'Электро' }] },
  { field: 'turbo', label: 'Турбина', kind: 'pick', options: YES },
  { field: 'kw', label: 'Мощность', kind: 'kw' },
  { field: 'gear', label: 'Коробка', kind: 'pick', options: [{ v: 'auto', label: 'Автомат' }, { v: 'dct', label: 'Робот' }, { v: 'cvt', label: 'Вариатор' }, { v: 'manual', label: 'Механика' }, { v: 'none', label: 'Без коробки (электро)', short: 'Без коробки' }] },
  { field: 'awd', label: 'Привод', kind: 'pick', options: [{ v: 'true', label: 'Полный' }, { v: 'false', label: 'На одну ось' }] },
];
export const fieldOf = (f: string | null | undefined) => FIELDS.find((x) => x.field === f) || null;
/** The server counts in kilowatts, he in horses. */
export const hp = (kw: number) => Math.round(kw * 1.35962);
const HP: [number, number] = [14, 2039];

/** A value in words; null: not known. */
export function valueText(f: Shown, v: CardValues[Field]): string | null {
  if (v === null || v === undefined) return null;
  if (f.kind === 'kw') return hp(Number(v)) + NB + 'л.' + NB + 'с.';
  const o = f.options?.find((x) => x.v === String(v));
  return o ? o.short || o.label : String(v);
}
/** The form's text of a value ('' when it is not said), and back. undefined: it cannot be that. */
export const typed = (v: CardValues[Field] | undefined, f?: Field) => (v === null || v === undefined ? '' : f === 'kw' ? String(hp(Number(v))) : String(v));
export function valueOf(f: Shown, text: string, year: number): CardValues[Field] | undefined {
  const s = text.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (f.kind === 'pick') return f.options!.some((o) => o.v === s) ? ((s === 'true' ? true : s === 'false' ? false : s) as CardValues[Field]) : undefined;
  if (f.kind === 'text') return s.length <= 40 ? s : undefined;
  const n = /^\d+$/.test(s) ? Number(s) : NaN, [lo, hi] = f.kind === 'year' ? [1950, year + 1] : HP;
  return n >= lo && n <= hi ? (f.kind === 'kw' ? Math.round(n / 1.35962) : n) : undefined;
}
export const wrongText = (f: Shown, year: number) => (f.kind === 'text' ? 'Не длиннее 40 знаков' : f.kind === 'year' ? 'От 1950 до ' + (year + 1) : f.kind === 'kw' ? 'От 14 до 2039 л. с.' : 'Выберите из списка');

/** Whose a value is, where that is not said for the whole card already. */
export function sourceText(card: CarCard, f: Field): string | null {
  if (card.own[f] !== null && card.own[f] !== undefined) return 'указали вы';
  const from = card.from?.[f];
  if (!from || card.values[f] === null || FIELDS.every((x) => !card.from[x.field] || card.from[x.field] === from)) return null;
  return from === 'owner' ? 'из ваших слов' : from === 'papers' ? 'из документов' : null;
}

/** «Сохранить» with nothing changed: a counted interval must not become his own by that. */
export const untouched = (rows: { interval: CarInterval | null }[], t: Term) => rows.length > 0 && rows.every((r) => !!r.interval && sameTerm(r.interval, t));
/** Which of the two differs between these works, so that a field left alone keeps each work's own; null: neither, or the same in all. */
export const differs = (rows: { interval: CarInterval | null }[]) => {
  const n = (k: 'km' | 'months') => new Set(rows.map((r) => r.interval?.[k] ?? null)).size > 1;
  return { km: n('km'), months: n('months') };
};

/** Only what differs from what he said before. */
export function changes(own: CardValues, form: Partial<Record<Field, string>>, year: number): { set: Partial<CardValues>; wrong: Partial<Record<Field, string>> } {
  const set: Record<string, unknown> = {}, wrong: Partial<Record<Field, string>> = {};
  FIELDS.forEach((f) => {
    const t = form[f.field];
    if (t === undefined) return;
    const v = valueOf(f, t, year);
    if (v === undefined) wrong[f.field] = wrongText(f, year);
    else if (v !== own[f.field]) set[f.field] = v;
  });
  return { set: set as Partial<CardValues>, wrong };
}
/** What takes a change of the card back. */
export const inverse = (own: CardValues, set: Partial<CardValues>): Partial<CardValues> => Object.fromEntries(Object.keys(set).map((k) => [k, own[k as Field] ?? null]));

/* ---------------- sending ---------------- */

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export type Answer =
  | { is: 'ok'; said: string | null; mark: string | null; health: CarTable | null }
  | { is: 'changed'; health: CarTable | null }
  | { is: 'value'; field: string | null; text: string }
  | { is: 'refused' }
  /** no answer, or none now: the same is sent again. after: seconds the server asked for */
  | { is: 'later'; after: number | null }
  | { is: 'login' };

const tableOf = (v: unknown): CarTable | null => (v && typeof v === 'object' && Array.isArray((v as CarTable).rows) ? (v as CarTable) : null);
/** What an answer means. json: null when it was no JSON (a proxy's own page). */
export function readAnswer(status: number, json: unknown): Answer {
  const j = (json && typeof json === 'object' ? json : {}) as { ok?: unknown; error?: unknown; said?: unknown; mark?: unknown; health?: unknown; field?: unknown; text?: unknown; after?: unknown };
  if ((status === 200 || status === 201) && j.ok === true) return { is: 'ok', said: typeof j.said === 'string' && j.said ? j.said : null, mark: status === 201 && typeof j.mark === 'string' ? j.mark : null, health: tableOf(j.health) };
  if (status === 401) return { is: 'login' };
  if (status === 409) return { is: 'changed', health: tableOf(j.health) };
  if (status === 422) return { is: 'value', field: typeof j.field === 'string' ? j.field : null, text: typeof j.text === 'string' && j.text ? j.text : 'Сервер не принял это значение' };
  if (status === 429 || status >= 500 || status === 200 || status === 201) return { is: 'later', after: typeof j.after === 'number' && j.after > 0 ? Math.min(j.after, 600) : null };
  return { is: 'refused' };
}

export type Wire = (path: string, body: string) => Promise<{ status: number; json: unknown }>;
export type Tools = { wire: Wire; wait: (ms: number, stop: AbortSignal) => Promise<void>; waiting?: (n: number) => void };
/**
 * One change, sent until it is answered: always the same id, so that a change whose answer was lost is not made twice. wait: until the pause is over
 * or the connection is back. waiting: told each time there was no answer. null: stopped by him.
 */
export async function deliver(path: string, body: Record<string, unknown>, t: Tools, stop: AbortSignal): Promise<Exclude<Answer, { is: 'later' }> | null> {
  const text = JSON.stringify(body);
  for (let n = 1; !stop.aborted; n++) {
    let a: Answer;
    try {
      const r = await t.wire(path, text);
      a = readAnswer(r.status, r.json);
    } catch (e) {
      a = (e as { status?: number } | null)?.status === 401 ? { is: 'login' } : { is: 'later', after: null };
    }
    if (stop.aborted) return null;
    if (a.is !== 'later') return a;
    t.waiting?.(n);
    await t.wait(Math.max((a.after || 0) * 1000, Math.min(30000, 2000 * 2 ** (n - 1))), stop);
  }
  return null;
}

/* ---------------- what is typed and not on the server yet ---------------- */

// In this browser's own store, a car and a form each: it outlives a reload, a login in between and a closed window. Gone when the server has it.
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Draft = Record<string, string>;
type Kept = Record<string, { at: number; v: Draft }>;
const DAYS = 7 * 86400000;
const nameOf = (car: string) => 'cc_car:' + car;
function kept(store: Store | null, car: string, now: number): Kept {
  try {
    const all = JSON.parse(store?.getItem(nameOf(car)) || 'null') as Kept | null, out: Kept = {};
    for (const [k, d] of Object.entries(all && typeof all === 'object' && !Array.isArray(all) ? all : {})) {
      if (d && typeof d.at === 'number' && now - d.at < DAYS && d.v && typeof d.v === 'object') out[k] = { at: d.at, v: Object.fromEntries(Object.entries(d.v).filter((e) => typeof e[1] === 'string' && e[1].length < 200)) };
    }
    return out;
  } catch {
    return {};
  }
}
export const drafts = (store: Store | null, car: string, now = Date.now()): Record<string, Draft> => Object.fromEntries(Object.entries(kept(store, car, now)).map(([k, d]) => [k, d.v]));
/** v null: it is on the server, or he gave it up. */
export function keepDraft(store: Store | null, car: string, key: string, v: Draft | null, now = Date.now()): void {
  try {
    const all = kept(store, car, now);
    if (v) all[key] = { at: now, v };
    else delete all[key];
    if (Object.keys(all).length) store?.setItem(nameOf(car), JSON.stringify(all));
    else store?.removeItem(nameOf(car));
  } catch {
    /* no store: the page's own memory has it while it is open */
  }
}
