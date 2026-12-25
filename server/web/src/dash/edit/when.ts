// «Когда показывать»: a condition of the format, for a person. In the file `when` is a list and everything in it must hold. The car is
// in exactly one drive mode, so any number of mode conditions comes to one set of modes; an event holds or it does not. That is
// all there is, so the editor shows eight modes to tick and a three-way switch for each event, and one sentence that says it.
import dash, { type Condition, type Doc } from 'car:dash';

export interface When {
  /** The modes it shows in; null: any. */
  modes: string[] | null;
  /** Event -> it must be so (true) or must not (false). */
  is: Record<string, boolean>;
}
const MODES = dash.CONDITIONS.modes.map((m) => String(m.id));

export function readWhen(list: Condition[] | undefined): When {
  const out: When = { modes: null, is: {} };
  (Array.isArray(list) ? list : []).forEach((c) => {
    if (Array.isArray(c.mode)) {
      const set = MODES.filter((m) => c.mode!.includes(m) !== !!c.not);
      out.modes = out.modes ? out.modes.filter((m) => set.includes(m)) : set;
    } else if (typeof c.is === 'string') out.is[c.is] = !c.not;
  });
  return out;
}
/** Back into the file; undefined: always. */
export function writeWhen(w: When): Condition[] | undefined {
  const out: Condition[] = [];
  // none left of the eight would never show: that is what the eye in the list is for, so it means «any»
  if (w.modes && w.modes.length && w.modes.length < MODES.length) out.push({ mode: MODES.filter((m) => w.modes!.includes(m)) });
  dash.CONDITIONS.is.forEach((i) => { if (w.is[i.id] !== undefined) out.push(w.is[i.id] ? { is: i.id } : { is: i.id, not: true }); });
  return out.length ? out : undefined;
}

const WORDS: Record<string, [string, string]> = {
  map: ['когда карта на экране', 'пока карты нет'],
  media: ['когда играет музыка', 'пока музыка не играет'],
  cold: ['пока двигатель холодный', 'когда двигатель прогрет'],
  fullLoad: ['на полном газу', 'не на полном газу'],
  alert: ['когда есть предупреждение', 'пока предупреждений нет'],
  run: ['когда показан замер разгона', 'пока замера разгона нет'],
};
/** The switch's own words for an event: [so, not so]. */
export const eventWords = (id: string): [string, string] => WORDS[id] || [dash.CONDITIONS.is.find((i) => i.id === id)?.name.toLowerCase() || id, 'кроме этого'];

/** One sentence: «Всегда», «Только в SPORT, INDIVIDUAL», «Только в SPORT и когда играет музыка». */
export function sayWhen(list: Condition[] | undefined): string {
  const w = readWhen(list), parts: string[] = [];
  if (w.modes && w.modes.length < MODES.length) {
    const name = (id: string) => dash.CONDITIONS.modes.find((m) => m.id === id)!.name, off = MODES.filter((m) => !w.modes!.includes(m));
    parts.push(!w.modes.length ? 'никогда' : off.length <= 2 ? 'во всех режимах, кроме ' + off.map(name).join(', ') : 'только в ' + w.modes.map(name).join(', '));
  }
  dash.CONDITIONS.is.forEach((i) => { if (w.is[i.id] !== undefined) parts.push(eventWords(i.id)[w.is[i.id] ? 0 : 1]); });
  if (!parts.length) return 'Всегда';
  const s = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' и ' + parts[parts.length - 1] : parts[0]!;
  return s[0]!.toUpperCase() + s.slice(1);
}

/** What a drawing asks of the car: the events of its conditions, and whether the drive mode matters to it (a condition, or its name written). */
export function usedIn(doc: Doc): { modes: boolean; is: Set<string> } {
  const is = new Set<string>();
  let modes = false;
  [...doc.elements, ...(doc.groups || [])].forEach((e) => {
    (Array.isArray(e.when) ? e.when : []).forEach((c) => { if (typeof c.is === 'string') is.add(c.is); else if (Array.isArray(c.mode)) modes = true; });
    const text = 'text' in e ? String(e.text ?? '') : '';
    if (/\{mode\}/.test(text)) modes = true;
    if (/\{(title|artist)\}/.test(text)) is.add('media');
  });
  return { modes, is };
}

/** The switch under the picture (ui/transport.tsx) that makes each event so. */
export const SWITCH = { map: 'map', media: 'media', cold: 'cold', fullLoad: 'full', alert: 'warning', run: 'run' } as const;
/** Whether it may be seen at this moment of the preview. What it is not told of counts as so. */
export function maySee(list: Condition[] | undefined, now: { mode?: string; is: Record<string, boolean> }): boolean {
  const w = readWhen(list);
  return !(w.modes && now.mode && !w.modes.includes(now.mode)) && Object.entries(w.is).every(([k, v]) => now.is[k] === undefined || now.is[k] === v);
}
