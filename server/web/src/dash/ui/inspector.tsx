// The right column: what is chosen and all of its settings, made from shared/dash's ELEMENTS alone. A new key there appears here by itself.
import { useMemo, type ReactNode } from 'react';
import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowDown, ArrowUp, Copy, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import dash, { type Element, type Font, type Key, type Zone } from 'car:dash';
import { Button } from '@/components/ui/button';
import { FIELD, PLATE, W, layerName, onlySpeed, partsOf, patch, placeOf, reorder, setDoc, setPlate, shapeOf, sourceName, textOfParts, val, type Part } from '../edit/doc';
import { align, moveBy, type Align } from '../edit/geometry';
import { eventWords, readWhen, sayWhen, writeWhen, type When } from '../edit/when';
import type { Editor } from '../use-editor';
import { ColorField } from './color';
import { NumField, Pick, Row, Seg, Slide, Switch, Tool, keyName, type Opt } from './fields';
import { Troubles } from './verdict';

const same = <T,>(list: T[]): T | undefined => (list.every((x) => JSON.stringify(x) === JSON.stringify(list[0])) ? list[0] : undefined);

export function Inspector({ ed, short }: { ed: Editor; short?: boolean }) {
  const { sel, doc } = ed;
  if (!sel.length) return <Nothing ed={ed} />;
  if (sel.includes(PLATE)) return sel.length === 1 ? <Plate ed={ed} /> : <Many ed={ed} ids={sel.filter((x) => x !== PLATE)} />;
  if (sel.length > 1) return <Many ed={ed} ids={sel} />;
  const e = doc.elements.find((x) => x.id === sel[0]);
  return e ? <One key={e.id} ed={ed} e={e} short={short} /> : null;
}

function Nothing({ ed }: { ed: Editor }) {
  return (
    <div className="de-empty">
      <p>Нажмите на прибор на картинке или в списке слоёв, и здесь появятся его настройки.</p>
      <ul>
        <li><b>Перетащить</b> — двигает, <kbd>Alt</kbd> без привязки</li>
        <li><b>Углы рамки</b> — меняют размер</li>
        <li><kbd>Shift</kbd> и нажать — выбрать несколько</li>
        <li><kbd>←</kbd> <kbd>↑</kbd> <kbd>→</kbd> <kbd>↓</kbd> — на 10 точек, с <kbd>Alt</kbd> на одну</li>
        <li><kbd>{keyName('⌘Z')}</kbd> — отменить, <kbd>{keyName('⇧⌘Z')}</kbd> — вернуть</li>
        <li><kbd>{keyName('⌘C')}</kbd> <kbd>{keyName('⌘V')}</kbd> — скопировать и вставить, в другие приборы тоже</li>
        <li><kbd>Пробел</kbd> — остановить поездку</li>
      </ul>
      <div className="de-strip">
        <Row label="Внизу экрана"><Seg label="Внизу экрана" value={ed.doc.strip} options={[{ id: 'own', name: 'Часы и запас хода' }, { id: 'none', name: 'Пусто' }]} onChange={(v) => ed.change((d) => setDoc(d, { strip: String(v) }))} /></Row>
      </div>
      <p className="de-fine">В приборах {ed.doc.elements.length} из {dash.LIMITS.elements} слоёв.</p>
    </div>
  );
}

const Head = ({ title, kind, children }: { title: string; kind?: string; children?: ReactNode }) => (
  <div className="de-head"><div><h2>{title}</h2>{kind && kind !== title && <span>{kind}</span>}</div>{children}</div>
);
const Part2 = ({ title, children }: { title: string; children: ReactNode }) => <section className="de-part"><h3 className="de-h">{title}</h3>{children}</section>;

/* ---------- one ---------- */

const PLACE = ['x', 'y', 'w', 'h'];
/** Settings that say nothing for most texts: shown where they matter, or where they are set already. */
const ONLY: Record<string, RegExp> = { shift: /\{(gear|rpm)\}/, fit: /\{(title|artist|badge)\}/ };
const matters = (e: Element, k: string) => e.type !== 'text' || !ONLY[k] || e[k] !== undefined || ONLY[k].test(String(e.text));
function One({ ed, e, short }: { ed: Editor; e: Element; short?: boolean }) {
  const T = dash.ELEMENTS[e.type]!, name = layerName(ed.doc, e.id), keys = Object.entries(T.keys).filter(([k]) => !PLACE.includes(k) && matters(e, k));
  const set = (change: Record<string, unknown>, tag = '') => ed.change((d) => patch(d, e.id, change), tag && e.id + ' ' + tag);
  const mine = ed.troubles.filter((t) => t.element === e.id);
  return (
    <div data-edit-first="">
      <Head title={name} kind={T.name}>
        {!short && <Tool name="Копия" keys="⌘D" onClick={() => ed.paste([e])}><Copy /></Tool>}
        <Tool name="Удалить" keys="Delete" disabled={onlySpeed(ed.draft, e.id)} onClick={() => ed.del([e.id])}><Trash2 /></Tool>
      </Head>
      {mine.length > 0 && <Troubles ed={ed} list={mine} here />}
      <section className="de-part">
        {keys.filter(([k]) => !(short && !['text', 'color', 'fill', 'line', 'track', 'glow', 'numbers', 'zones'].includes(k))).map(([k, key]) => <Field key={k} ed={ed} e={e} k={k} o={key} set={set} />)}
      </section>
      {!short && <Place ed={ed} e={e} />}
      {!short && <WhenPart value={e.when} set={(w) => set({ when: w })} speed={onlySpeed(ed.draft, e.id)} />}
      {!short && (
        <Part2 title="Порядок">
          <div className="de-tools">
            <Button variant="outline" size="xs" onClick={() => ed.change((d) => reorder(d, [e.id], 'up'))}><ArrowUp /> Выше</Button>
            <Button variant="outline" size="xs" onClick={() => ed.change((d) => reorder(d, [e.id], 'down'))}><ArrowDown /> Ниже</Button>
            <Button variant="outline" size="xs" onClick={() => ed.change((d) => reorder(d, [e.id], 'top'))}>Поверх всех</Button>
            <Button variant="outline" size="xs" onClick={() => ed.change((d) => reorder(d, [e.id], 'bottom'))}>Под всеми</Button>
          </div>
        </Part2>
      )}
    </div>
  );
}

/** One key by its kind. */
function Field({ ed, e, k, o, set }: { ed: Editor; e: Element; k: string; o: Key; set: (c: Record<string, unknown>, tag?: string) => void }) {
  const v = val(e, k), palette = ed.doc.palette;
  if (o.kind === 'text') return <Words e={e} set={set} />;
  if (o.kind === 'font') return <FontField e={e} o={o} set={set} />;
  if (o.kind === 'color') {
    // a plate needs one of the two: a filling or a frame
    const other = k === 'fill' ? e.line : e.fill;
    return <ColorField label={o.name} value={v as string | undefined} palette={palette} none={e.type === 'shape' && o.def === undefined && other !== undefined} onChange={(c, tag) => set({ [k]: c }, tag)} />;
  }
  if (o.kind === 'bool') return <Switch label={o.name} on={!!v} onChange={(b) => set({ [k]: b })} />;
  if (o.kind === 'zones') return <Zones ed={ed} e={e} o={o} set={set} />;
  if (o.kind === 'source') {
    return <Row label={o.name}><Pick label={o.name} value={v as string} options={o.options!} onChange={(id) => {
      // another value has another scale: its own whole one, without colours that belong to the old
      const s = dash.SOURCES.find((x) => x.id === id)!, span = SPAN[id] || [s.min, s.max];
      set({ [k]: id, min: span[0], max: span[1], ...(dash.ELEMENTS[e.type]!.keys.zones ? { zones: undefined } : {}) });
    }} /></Row>;
  }
  if (o.kind === 'enum') {
    if (k === 'align') return <Row label={o.name}><Seg label={o.name} value={v} onChange={(x) => set({ [k]: x })} options={[{ id: 'left', name: 'Слева', icon: <AlignLeft /> }, { id: 'center', name: 'По центру', icon: <AlignCenter /> }, { id: 'right', name: 'Справа', icon: <AlignRight /> }]} /></Row>;
    if (k === 'shape') return <Row label={o.name}><Pick label={o.name} value={v as string} options={o.options!} onChange={(id) => { const s = shapeOf({ ...e, shape: id }), b = placeOf(ed.doc, e.id)!; set({ shape: id, x: Math.max(0, Math.min(W - s.w, Math.round(b.x + (b.w - s.w) / 2))), y: Math.max(0, Math.min(FIELD - s.h, b.y)) }); }} /></Row>;
    const opts = o.options!, put = (x: string | number) => set({ [k]: opts.find((q) => String(q.id) === String(x))!.id });
    return <Row label={o.name}>{opts.length <= 3 ? <Seg label={o.name} value={v} options={opts} onChange={put} /> : <Pick label={o.name} value={v as string | number} options={opts} onChange={put} />}</Row>;
  }
  if (o.kind === 'int' || o.kind === 'number') {
    let { min = 0, max = 9000, step = 1 } = o;
    if (k === 'min' || k === 'max') {
      const s = dash.SOURCES.find((x) => x.id === e.src);
      if (s) { min = s.min; max = s.max; step = s.decimals ? 0.1 : max > 2000 ? 100 : max > 400 ? 10 : 5; }
      return k === 'min' ? (
        <Row label={'Шкала' + (s?.unitName ? ', ' + s.unitName : '')}><div className="de-two">
          <NumField label="от" value={v as number} min={min} max={max} step={step} onChange={(n) => set({ min: n }, 'min')} />
          <NumField label="до" value={val(e, 'max') as number} min={min} max={max} step={step} onChange={(n) => set({ max: n }, 'max')} />
        </div></Row>
      ) : null;
    }
    if (k === 'peak') return <Row label="Держать максимум"><Pick label="Держать максимум" value={v as number} options={[{ id: 0, name: 'Нет' }, ...[1000, 2000, 3000, 5000, 10000].concat([0, 1000, 2000, 3000, 5000, 10000].includes(v as number) ? [] : [v as number]).sort((a, b) => a - b).map((n) => ({ id: n, name: String(n / 1000).replace('.', ',') + ' с' }))]} onChange={(x) => set({ peak: Number(x) })} /></Row>;
    // a rounding goes no further than half the side
    if (k === 'radius' && e.w && e.h) max = Math.min(max, Math.max(Number(v), Math.floor(Math.min(e.w, e.h) / 2)));
    return <Slide label={o.name.replace(', px', '')} value={v as number} min={min} max={max} step={step} onChange={(n, tag) => set({ [k]: n }, tag)} />;
  }
  return null;
}
/** The part of a value's range worth a scale, where the format's own is wider than a car ever goes. */
const SPAN: Record<string, [number, number]> = { speed: [0, 260], rpm: [0, 7000], oil: [40, 150], coolant: [40, 130], boost: [0, 1.6], fuel: [0, 100], range: [0, 800], outside: [-20, 40] };

const valueName = (p: { source: string; unit: boolean }) => (p.unit ? sourceName(p.source) + ': единица' : sourceName(p.source));
const VALUES: Opt[] = dash.SOURCES.flatMap((s) => [{ id: '{' + s.id + '}', name: s.name }, ...(s.unitText ? [{ id: '{' + s.id + '.unit}', name: s.name + ': единица (' + s.unit + ')' }] : [])]);

/** What is written: plain words and the car's values, one after another. */
function Words({ e, set }: { e: Element; set: (c: Record<string, unknown>, tag?: string) => void }) {
  const parts = partsOf(String(e.text ?? '')), max = dash.LIMITS.text!;
  const put = (list: Part[], tag = '') => {
    // two plain pieces side by side read back as one: that is what they become
    const t = textOfParts(list);
    if (t.length <= max) set({ text: t }, tag);
  };
  const at = (i: number, p: Part | null) => parts.flatMap((q, j) => (j === i ? (p ? [p] : []) : [q]));
  return (
    <Row label="Что написано">
      <div className="de-words">
        {parts.map((p, i) => (
          <div key={i} className="de-word">
            {'text' in p ? <input value={p.text} maxLength={max} aria-label="Слова" onChange={(v) => put(at(i, { text: v.target.value.replace(/[{}]/g, '') }), 'words ' + i)} />
              : <Pick label="Значение" value={'{' + p.source + (p.unit ? '.unit' : '') + '}'} options={VALUES} onChange={(v) => put(at(i, partsOf(v)[0]!))} />}
            {parts.length > 1 && <button type="button" className="de-eye" aria-label={'Убрать: ' + ('text' in p ? p.text : valueName(p))} onClick={() => put(at(i, null))}><X /></button>}
          </div>
        ))}
        {!parts.length && <div className="de-word"><input autoFocus value="" aria-label="Слова" placeholder="Пусто" onChange={(v) => put([{ text: v.target.value.replace(/[{}]/g, '') }], 'words 0')} /></div>}
        <div className="de-tools">
          <select className="de-addv" aria-label="Добавить значение" value="" onChange={(v) => put([...parts, ...(parts.length ? [{ text: ' ' }] : []), partsOf(v.target.value)[0]!])}>
            <option value="" disabled>+ Значение</option>
            {VALUES.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {!(parts.length && 'text' in parts[parts.length - 1]!) && <Button variant="outline" size="xs" onClick={() => put([...parts, { text: ' текст' }])}><Plus /> Слова</Button>}
        </div>
        {/\{badge\}/.test(String(e.text)) && <p className="de-fine">Модель выбирается в машине: Cat Clusters, «Шильдик». Пока не выбрана, здесь пусто. На картинке пример.</p>}
      </div>
    </Row>
  );
}

function FontField({ e, o, set }: { e: Element; o: Key; set: (c: Record<string, unknown>, tag?: string) => void }) {
  const f = val(e, 'font') as Font, text = String(e.text ?? '');
  // which faces have every letter of these words: the checker says it, on a dashboard of this one text
  const lack = useMemo(() => {
    const b = dash.blank(), out = new Set<string>();
    dash.FACES.forEach((x) => { if (dash.check({ ...b, elements: [b.elements[0], { id: 'probe', type: 'text', x: 0, y: 200, w: 1900, h: 400, text: text || ' ', font: { face: x.id, px: 12 } }] }).errors.some((t) => t.code === 'letters' && t.element === 'probe')) out.add(x.id); });
    return out;
  }, [text]);
  const F = dash.FACES.find((x) => x.id === f.face), max = Math.min(o.max!, F?.max || o.max!);
  return (
    <>
      <Row label={o.name}><Pick label={o.name} value={f.face} options={dash.FACES.map((x) => ({ id: x.id, name: x.name, off: lack.has(x.id) }))} onChange={(face) => { const m = dash.FACES.find((x) => x.id === face)!.max; set({ font: { face, px: Math.min(f.px, m) } }); }} /></Row>
      <Slide label="Размер букв" value={f.px} min={o.min!} max={max} onChange={(px, tag) => set({ font: { face: f.face, px } }, tag)} />
    </>
  );
}

function Zones({ ed, e, o, set }: { ed: Editor; e: Element; o: Key; set: (c: Record<string, unknown>, tag?: string) => void }) {
  const z = (val(e, 'zones') as Zone[]) || [], s = dash.SOURCES.find((x) => x.id === e.src), lo = Number(e.min), hi = Number(e.max), step = s?.decimals ? 0.1 : hi - lo > 2000 ? 100 : hi - lo > 300 ? 10 : 5;
  const put = (list: Zone[], tag = '') => set({ zones: list.length ? list : undefined }, tag);
  const next = () => { const from = z.length ? z[z.length - 1]!.from : lo + (hi - lo) * 0.6, v = from + (hi - from) / 2; return step < 1 ? Math.round(v * 10) / 10 : Math.round(v / step) * step; };
  return (
    <Row label="Меняет цвет">
      <div className="de-zones">
        {z.map((q, i) => (
          <div key={i} className="de-zone">
            <NumField label={'с'} value={q.from} min={lo} max={hi} step={step} onChange={(n) => put(z.map((x, j) => (j === i ? { ...x, from: n } : x)), 'zone ' + i)} />
            <ColorField label={'Цвет с ' + String(q.from).replace('.', ',') + (s?.unitName ? ' ' + s.unitName : '')} value={q.color} palette={ed.doc.palette} onChange={(c, tag) => put(z.map((x, j) => (j === i ? { ...x, color: c! } : x)), 'zone ' + tag)} />
            <button type="button" className="de-eye" aria-label={'Убрать цвет с ' + q.from} onClick={() => put(z.filter((_, j) => j !== i))}><X /></button>
          </div>
        ))}
        {z.length < (o.max || 2) && next() > lo && next() < hi && <Button variant="outline" size="xs" onClick={() => put([...z, { from: next(), color: z.length ? '@hot' : '@accent' }])}><Plus /> {z.length ? 'Ещё цвет' : 'Другой цвет с…'}</Button>}
      </div>
    </Row>
  );
}

/* ---------- the place ---------- */

function Place({ ed, e }: { ed: Editor; e: Element }) {
  const keys = dash.ELEMENTS[e.type]!.keys, lock = ed.draft.lock.includes(e.id), b = placeOf(ed.doc, e.id)!;
  if (!keys.x) return null;
  const size = !!keys.w, put = (k: string, n: number) => ed.change((d) => patch(d, e.id, { [k]: n }), e.id + ' ' + k);
  const maxes: Record<string, number> = { x: W - b.w, y: FIELD - b.h, w: Math.min(keys.w?.max || W, W - b.x), h: Math.min(keys.h?.max || FIELD, FIELD - b.y) };
  return (
    <Part2 title="Место и размер">
      <div className="de-two">
        <NumField label="Слева" value={b.x} min={0} max={maxes.x!} step={10} onChange={(n) => put('x', n)} />
        <NumField label="Сверху" value={b.y} min={0} max={maxes.y!} step={10} onChange={(n) => put('y', n)} />
        {size && <NumField label="Ширина" value={b.w} min={keys.w!.min!} max={maxes.w!} step={10} onChange={(n) => put('w', n)} />}
        {size && <NumField label="Высота" value={b.h} min={keys.h!.min!} max={maxes.h!} step={10} onChange={(n) => put('h', n)} />}
      </div>
      <Aligns ed={ed} ids={[e.id]} />
      {lock && <p className="de-fine">Слой заперт: мышью его не сдвинуть. <button type="button" className="de-link" onClick={() => ed.lock(e.id)}>Снять замок</button></p>}
    </Part2>
  );
}
const LINE: [Align, string, typeof Copy][] = [
  ['left', 'По левому краю', AlignStartVertical], ['center', 'По середине', AlignCenterVertical], ['right', 'По правому краю', AlignEndVertical],
  ['top', 'По верху', AlignStartHorizontal], ['middle', 'По середине высоты', AlignCenterHorizontal], ['bottom', 'По низу', AlignEndHorizontal],
];
function Aligns({ ed, ids }: { ed: Editor; ids: string[] }) {
  const list = ids.length > 1 ? LINE : LINE.filter(([a]) => a === 'center' || a === 'middle');
  const go = (a: Align) => ed.change((d) => align(d, ids, a));
  return (
    <div className="de-tools">
      {list.map(([a, name, I]) => <Tool key={a} name={ids.length > 1 ? name : a === 'center' ? 'В середину экрана' : 'В середину по высоте'} onClick={() => go(a)}><I /></Tool>)}
      {ids.length > 2 && <><Tool name="Равные промежутки вдоль" onClick={() => go('spreadX')}><AlignHorizontalDistributeCenter /></Tool><Tool name="Равные промежутки по высоте" onClick={() => go('spreadY')}><AlignVerticalDistributeCenter /></Tool></>}
    </div>
  );
}

/* ---------- when ---------- */

const ALWAYS = '-', YES = 'y', NO = 'n';
function WhenPart({ value, set, speed }: { value: Element['when']; set: (w: Element['when']) => void; speed?: boolean }) {
  const w = readWhen(value), all = dash.CONDITIONS.modes.map((m) => String(m.id)), modes = w.modes || all;
  const put = (n: Partial<When>) => set(writeWhen({ ...w, ...n }));
  const flip = (id: string) => { if (!w.modes || w.modes.length === all.length) put({ modes: [id] }); else { const m = modes.includes(id) ? modes.filter((x) => x !== id) : [...modes, id]; put({ modes: m.length ? m : null }); } };
  const any = !w.modes || w.modes.length === all.length;
  if (speed) return <Part2 title="Когда показывать"><p className="de-say">Всегда</p><p className="de-fine">Это единственная скорость, она видна всегда.</p></Part2>;
  return (
    <Part2 title="Когда показывать">
      <p className="de-say" aria-live="polite">{sayWhen(value)}</p>
      <div className="de-name">Режимы езды</div>
      <div className="de-modes" role="group" aria-label="Режимы езды">
        <button type="button" aria-pressed={any} onClick={() => put({ modes: null })}>Любой</button>
        {dash.CONDITIONS.modes.map((m) => <button key={m.id} type="button" aria-pressed={!any && modes.includes(String(m.id))} onClick={() => flip(String(m.id))}>{m.name}</button>)}
      </div>
      {dash.CONDITIONS.is.map((i) => (
        <Row key={i.id} label={i.name}>
          <Seg small label={i.name} value={w.is[i.id] === undefined ? ALWAYS : w.is[i.id] ? YES : NO} options={[{ id: ALWAYS, name: 'не важно' }, { id: YES, name: 'да' }, { id: NO, name: 'нет' }]}
            onChange={(v) => { const is = { ...w.is }; if (v === ALWAYS) delete is[i.id]; else is[i.id] = v === YES; put({ is }); }} />
          <span className="sr-only">{w.is[i.id] === undefined ? '' : eventWords(i.id)[w.is[i.id] ? 0 : 1]}</span>
        </Row>
      ))}
    </Part2>
  );
}

/* ---------- several, the warning ---------- */

function Many({ ed, ids }: { ed: Editor; ids: string[] }) {
  const list = ed.doc.elements.filter((e) => ids.includes(e.id)), withColor = list.filter((e) => dash.ELEMENTS[e.type]!.keys.color), texts = list.filter((e) => e.type === 'text');
  const set = (change: Record<string, unknown>, on = list, tag = '') => ed.change((d) => patch(d, on.map((e) => e.id), change), tag && 'many ' + tag);
  const color = same(withColor.map((e) => val(e, 'color'))) as string | undefined, face = same(texts.map((e) => (val(e, 'font') as Font).face)), px = same(texts.map((e) => (val(e, 'font') as Font).px));
  const when = same(list.map((e) => e.when || []));
  return (
    <div>
      <Head title={'Выбрано: ' + list.length}>
        <Tool name="Копии" keys="⌘D" onClick={() => ed.paste(list)}><Copy /></Tool>
        <Tool name="Удалить" keys="Delete" onClick={() => ed.del(ids)}><Trash2 /></Tool>
      </Head>
      <Part2 title="Выровнять"><Aligns ed={ed} ids={ids} /></Part2>
      <section className="de-part">
        {withColor.length > 0 && <ColorField label="Цвет" value={color} mixed={color === undefined} palette={ed.doc.palette} onChange={(c, tag) => set({ color: c }, withColor, tag)} />}
        {texts.length > 1 && <>
          <Row label="Шрифт"><Pick label="Шрифт" value={face} options={dash.FACES.map((x) => ({ id: x.id, name: x.name }))} onChange={(id) => ed.change((d) => patch(d, texts.map((e) => e.id), (e) => { const f = val(e, 'font') as Font; return { font: { face: id, px: Math.min(f.px, dash.FACES.find((x) => x.id === id)!.max) } }; }))} /></Row>
          <NumField className="de-wide" label="Размер букв" value={px ?? null} min={12} max={330} onChange={(n, tag) => ed.change((d) => patch(d, texts.map((e) => e.id), (e) => { const f = val(e, 'font') as Font; return { font: { face: f.face, px: Math.min(n, dash.FACES.find((x) => x.id === f.face)?.max || 330) } }; }), 'many ' + tag)} />
        </>}
      </section>
      {when !== undefined ? <WhenPart value={when.length ? when : undefined} set={(w) => ed.change((d) => patch(d, ids.filter((id) => !onlySpeed(d, id)), { when: w }))} />
        : <Part2 title="Когда показывать"><p className="de-fine">У выбранных слоёв это разное. <button type="button" className="de-link" onClick={() => set({ when: undefined })}>Показывать всегда</button></p></Part2>}
    </div>
  );
}

function Plate({ ed }: { ed: Editor }) {
  const r = placeOf(ed.doc, PLATE)!, mine = ed.troubles.filter((t) => t.element === PLATE), A = dash.ALERT;
  const put = (c: object, tag: string) => ed.change((d) => setPlate(d, c), 'plate ' + tag);
  return (
    <div>
      <Head title="Предупреждение" />
      {mine.length > 0 && <Troubles ed={ed} list={mine} here />}
      <section className="de-part">
        <p className="de-text">Здесь машина покажет своё сообщение: перегрев, лимит скорости, камеру. Оно всегда поверх приборов. Убрать его нельзя, а место выбираете вы.</p>
        <div className="de-two">
          <NumField label="Слева" value={r.x} min={0} max={W - r.w} step={10} onChange={(x) => put({ x }, 'x')} />
          <NumField label="Сверху" value={r.y} min={0} max={560} step={10} onChange={(y) => put({ y }, 'y')} />
          <NumField label="Ширина" value={r.w} min={500} max={Math.min(900, W - r.x)} step={10} onChange={(w) => put({ w }, 'w')} />
        </div>
        <div className="de-tools">
          <Tool name="В середину экрана" onClick={() => ed.change((d) => moveBy(d, [PLATE], Math.round((W - r.w) / 2) - r.x, 0))}><AlignCenterVertical /></Tool>
          <Button variant="outline" size="xs" disabled={r.x === A.x && r.y === A.y && r.w === A.w} onClick={() => ed.change((d) => setDoc(d, { alert: { ...A } }))}><RotateCcw /> На обычное место</Button>
        </div>
      </section>
    </div>
  );
}
