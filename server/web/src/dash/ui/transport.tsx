// Under the canvas: the minute of the drive, and what can happen in it.
import { useMemo } from 'react';
import { Pause, Play } from 'lucide-react';
import dash from 'car:dash';
import type { CarState } from '../player';
import type { Doc } from '../edit/doc';
import { SWITCH, usedIn } from '../edit/when';

export interface View {
  playing: boolean; time: number; map: boolean; warning: boolean; camera: boolean; night: boolean; lamps: boolean;
  /** One of the eight modes, or '' as the drive goes. */
  mode: string; media: boolean; cold: boolean; full: boolean; run: boolean;
}
export const SHOW_MS = 60000;
type Flip = 'map' | 'warning' | 'camera' | 'night' | 'lamps' | 'media' | 'cold' | 'full' | 'run';
const FLIPS: [Flip, string, string][] = [
  ['map', 'Карта есть', 'Как выглядит с картой телефона и без неё'], ['warning', 'Предупреждение', 'Сообщение BMW поверх приборов'], ['camera', 'Камера', 'Камера впереди с лимитом'],
  ['night', 'Ночь', 'Вечерние цвета'], ['lamps', 'Лампы', 'Козырёк, лампа ремня и передача BMW, как их видно в машине'],
];
/** Those come with the first layer that asks for them («Когда показывать»), so that every condition can be seen. */
const MORE: [Flip, string, string][] = [
  ['media', 'Музыка', 'Как выглядит с музыкой и без неё'], ['cold', 'Холодный двигатель', 'Масло ещё не прогрелось'],
  ['full', 'Полный газ', 'Педаль нажата до упора'], ['run', 'Замер разгона', 'Показан замер от 0 до 100'],
];
const asked = (is: Set<string>, k: Flip) => (Object.keys(SWITCH) as (keyof typeof SWITCH)[]).some((e) => SWITCH[e] === k && is.has(e));
/** What of the view the car itself plays (Stage's state): the same object while nothing in it changes. */
export function useCarState({ mode, media, cold, full, run }: View): CarState { return useMemo(() => ({ mode, media, cold, full, run }), [mode, media, cold, full, run]); }

export function Transport({ view, set, doc, children }: { view: View; set: (v: Partial<View>) => void; doc: Doc; children?: React.ReactNode }) {
  const sec = Math.floor(view.time / 1000), used = useMemo(() => usedIn(doc), [doc]);
  const flips: [Flip, string, string][] = [...FLIPS, ...MORE.filter(([k]) => asked(used.is, k) || view[k] !== (k === 'media'))];
  return (
    <div className="de-transport">
      <button type="button" className="de-play" aria-label={view.playing ? 'Остановить поездку' : 'Продолжить поездку'} title={(view.playing ? 'Пауза' : 'Поездка') + ' (пробел)'} onClick={() => set({ playing: !view.playing })}>
        {view.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </button>
      <input type="range" className="de-time" min={0} max={SHOW_MS - 100} step={100} value={Math.min(view.time, SHOW_MS - 100)} aria-label="Место в поездке" aria-valuetext={sec + ' с из 60'} onChange={(e) => set({ time: Number(e.target.value) })} />
      <span className="de-clock">{sec} с</span>
      <div className="de-flips" role="group" aria-label="Что показать">
        {(used.modes || view.mode) && (
          <select className="de-pick de-mode" aria-label="Режим езды на картинке" title="В каком режиме едет машина на картинке" value={view.mode} onChange={(e) => set({ mode: e.target.value })}>
            <option value="">Режим: как в поездке</option>
            {dash.CONDITIONS.modes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        {flips.map(([k, name, hint]) => <button key={k} type="button" aria-pressed={!!view[k]} title={hint} onClick={() => set({ [k]: !view[k] })}>{name}</button>)}
      </div>
      {children}
    </div>
  );
}
