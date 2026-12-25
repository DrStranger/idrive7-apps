// A page for trying the live picture (src/dash) with the app's own themes: never in the product (dev/ is in both ignore
// files and no entry of vite.config.ts names it). In development it is at /ui/dev/stage.html, ?theme=track.
//   ?theme=<name> &t=<ms> &pause=1 &map=1 &night=1 &warning=red &camera=1 &lamps=1 &cards=1
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import dash from 'car:dash';
import { Picture, Stage } from '../src/dash/stage';
import type { Player } from '../src/dash/player';

const all = import.meta.glob<{ default: object }>('../../../apps/cat_clusters/panel/layouts/*.json', { eager: true });
const layouts: Record<string, object> = {};
for (const [k, v] of Object.entries(all)) layouts[k.replace(/^.*\/|\.json$/g, '')] = v.default;
const SKIP = ['grid', 'mapcal', 'bmwdials'];
// and a dashboard of one's own, from its file as the editor will make it (shared/dash): the blank one, and one with some of everything
const own = dash.blank('u_proba1'), full = dash.blank('u_proba2');
Object.assign(full, { need: ['arc'], elements: [
  { id: 'speed', type: 'text', x: 690, y: 210, w: 540, h: 200, text: '{speed}', font: { face: 'calm', px: 260 }, color: '@fg', align: 'center' },
  { id: 'unit', type: 'text', x: 860, y: 420, w: 200, h: 40, text: 'км/ч', font: { face: 'text', px: 32 }, color: '@dim', align: 'center' },
  { id: 'arc', type: 'arc', x: 170, y: 190, w: 400, h: 400, src: 'rpm', min: 0, max: 7000, start: 225, sweep: 270, band: 18, color: '@accent' },
  { id: 'gear', type: 'text', x: 300, y: 310, w: 140, h: 120, text: '{gear}', font: { face: 'calmgear', px: 110 }, color: '@fg', align: 'center' },
  { id: 'lights', type: 'lights', x: 610, y: 130, w: 700, h: 30, count: 12, from: 3000 },
  { id: 'ball', type: 'gball', x: 1400, y: 230, w: 260, h: 260, color: '@accent', line: '@dim' },
  { id: 'oil', type: 'bar', x: 1330, y: 540, w: 400, h: 16, src: 'oil', min: 40, max: 140, dir: 'right', segments: 20, gap: 4, color: '@warm', track: '@track' },
] });
layouts.bad = { schemaVersion: 2, name: 'bad', widgets: [{ type: 'nonsense', x: 0, y: 0, w: 10, h: 10 }] };       // ?theme=bad: what the page says then
for (const d of [own, full]) {
  const r = dash.check(d);
  if (r.ok) layouts[d.id] = dash.compile(d).layout; else console.warn(d.id, r.errors.map((e) => e.code + ' ' + e.path).join('; '));
}
const names = Object.keys(layouts).filter((n) => !SKIP.includes(n));

function Try() {
  const q = new URLSearchParams(location.search);
  const [theme, setTheme] = useState(q.get('theme') || 'track');
  const [on, setOn] = useState({ playing: !q.get('pause'), map: !!q.get('map'), night: !!q.get('night'), camera: !!q.get('camera'), lamps: !!q.get('lamps') });
  const [warning, setWarning] = useState<'' | 'amber' | 'red'>((q.get('warning') as 'red') || '');
  const [time, setTime] = useState(Number(q.get('t')) || 0), [said, setSaid] = useState('');
  const flip = (k: keyof typeof on) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={on[k]} onChange={() => setOn({ ...on, [k]: !on[k] })} />{k}</label>;
  return (
    <main className="mx-auto max-w-[1920px] space-y-3">
      <Stage name={theme} layout={layouts[theme]!} {...on} warning={warning} time={time} onTime={setTime} onError={(e) => setSaid(e.code + ': ' + e.detail)}
        onReady={() => { (window as unknown as { ready: number }).ready = performance.now(); }}
        onPlayer={(p: Player | null) => { (window as unknown as { player: Player | null }).player = p; }} />
      {q.get('bare') ? null : (
        <div className="flex flex-wrap items-center gap-4 px-4 text-sm">
          <select className="bg-secondary p-1" value={theme} onChange={(e) => setTheme(e.target.value)}>{names.map((n) => <option key={n}>{n}</option>)}</select>
          {(Object.keys(on) as (keyof typeof on)[]).map(flip)}
          <select className="bg-secondary p-1" value={warning} onChange={(e) => setWarning(e.target.value as '')}>{['', 'amber', 'red'].map((n) => <option key={n}>{n}</option>)}</select>
          <input type="range" min={0} max={59999} value={time} onChange={(e) => setTime(Number(e.target.value))} className="w-96" />{(time / 1000).toFixed(1)} с
          <span className="text-destructive">{said}</span>
        </div>
      )}
      {q.get('cards') ? <div className="grid grid-cols-4 gap-3 p-3">{names.map((n) => <Picture key={n} name={n} layout={layouts[n]!} alt={n} />)}</div> : null}
    </main>
  );
}
Object.assign(window, { layouts, dash, full });
createRoot(document.getElementById('root')!).render(<StrictMode><Try /></StrictMode>);
