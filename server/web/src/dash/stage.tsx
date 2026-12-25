// <Stage>: the dashboard as the car draws it, alive, in a frame of the cluster's own shape (1920x720). The editor lays
// its handles over it (children: SVG in the picture's own 1920x720 pixels, scaled with it).
//
//   <Stage layout={c.layout} theme={c.theme} playing map={false} warning="" camera={false} night={false} lamps />
//
// Change `layout` and the picture changes on the next frame with the drive where it was; of the changes within one
// frame only the last is drawn, so an editor may hand over a new layout at every move of the pointer. `time` is the
// drive's place in ms: set it to jump, and follow onTime while it plays.
//
// <Picture>: one still picture for a card (player.ts picture(): no canvas of its own).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Player, engine, picture, troubleOf, type Around, type Camera, type CarState, type Dash, type Trouble, type Warning } from './player';

export const STAGE_W = 1920;
export const STAGE_H = 720;

export interface StageProps {
  layout: object;
  theme?: object | null;
  /** The plan compile() was given: its work is in the layout already, a new one only draws the picture again. */
  plan?: unknown;
  /** The layout's name for the engine; a built-in one's own. */
  name?: string;
  playing?: boolean;
  /** ms from 0 to 60000. */
  time?: number;
  map?: boolean;
  warning?: Warning | boolean;
  camera?: Camera;
  night?: boolean;
  /** The drive mode, the music, a cold engine, …: the same object while nothing in it changes. */
  state?: CarState;
  /** What the car itself puts over the cluster: the hood, the seat-belt lamp, BMW's own gear letter. */
  lamps?: boolean;
  /** The app's own settings by name (units, redline, warnOil, …). */
  settings?: Record<string, unknown>;
  /** Page pixels for one of the cluster's; left out, the picture fills the width it is given. */
  scale?: number;
  className?: string;
  /** SVG over the picture, in its own 1920x720 pixels. */
  children?: ReactNode;
  onReady?(): void;
  onTime?(ms: number): void;
  onError?(e: { code: Trouble; text: string; detail: string }): void;
  /** The player itself, for what has no property here (showMs, stats). */
  onPlayer?(p: Player | null): void;
}

export function Stage(p: StageProps) {
  const holder = useRef<HTMLDivElement>(null), player = useRef<Player | null>(null);
  const props = useRef(p);
  props.current = p;
  const [state, setState] = useState<'wait' | 'on' | 'bad'>('wait');
  const [bad, setBad] = useState('');

  // The canvas is made here, not in the markup: destroying a picture gives its WebGL context away for good, and a
  // component may be mounted twice on the same element (React's strict mode does it).
  useEffect(() => {
    const q = props.current, canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 size-full';
    canvas.setAttribute('aria-hidden', 'true');
    holder.current!.prepend(canvas);
    const it = new Player(canvas, { name: q.name, layout: q.layout, theme: q.theme }, aroundOf(q), {
      ready: () => { setState('on'); props.current.onReady?.(); },
      time: (ms) => { told.current = [ms, ...told.current.slice(0, 7)]; props.current.onTime?.(ms); },
      error: (e) => {
        setBad(e.text);
        setState('bad');
        props.current.onError?.(e);
      },
    });
    player.current = it;
    it.play(q.playing !== false);
    if (q.time) it.seek(q.time);
    q.onPlayer?.(it);
    return () => { props.current.onPlayer?.(null); player.current = null; it.destroy(); canvas.remove(); setState('wait'); };
  }, []);

  // the first run of each of these repeats what the player was made with; the player tells no difference and does nothing
  const first = useRef(true);
  const { layout, theme, name, plan, playing, time, map, warning, camera, night, state: car, settings } = p;
  useLayoutEffect(() => { if (!first.current) player.current?.show({ name, layout, theme }); }, [layout, theme, name, plan]);
  useEffect(() => { first.current = false; return () => { first.current = true; }; }, []);
  useEffect(() => { player.current?.play(playing !== false); }, [playing]);
  useEffect(() => { player.current?.set(aroundOf({ map, warning, camera, night, state: car, settings })); }, [map, warning, camera, night, car, settings]);
  // a time that is the player's own word come back is no jump, even some renders late
  const told = useRef<number[]>([]);
  useEffect(() => { if (time !== undefined && !told.current.includes(time)) player.current?.seek(time); }, [time]);

  return (
    <div
      ref={holder}
      className={cn('relative overflow-hidden bg-black', !p.scale && 'w-full', p.className)}
      style={p.scale ? { width: STAGE_W * p.scale, height: STAGE_H * p.scale } : { aspectRatio: '1920 / 720' }}
      role={p.children ? 'group' : 'img'}
      aria-label="Приборы, как в машине"
      data-stage={state}
    >
      {p.lamps && state === 'on' ? <CarView /> : null}
      {p.children ? <svg viewBox="0 0 1920 720" className="absolute inset-0 size-full">{p.children}</svg> : null}
      {state === 'wait' ? <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Рисую…</p> : null}
      {state === 'bad' ? <p role="alert" className="absolute inset-0 grid place-items-center bg-black px-6 text-center text-sm text-muted-foreground">{bad}</p> : null}
    </div>
  );
}

function aroundOf(p: Pick<StageProps, 'map' | 'warning' | 'camera' | 'night' | 'state' | 'settings'>): Around {
  return { map: !!p.map, warning: p.warning || '', camera: p.camera || false, night: !!p.night, state: p.state, settings: p.settings };
}

type Rect = { x: number; y: number; w: number; h: number };
/** What the car puts over the cluster (shared/dash/place.js, measured on photos): the hood above the line, BMW's belt lamp and gear letter below. */
function CarView() {
  const [view, setView] = useState<{ hood: [number, number][]; belt: Rect; gear: Rect } | null>(null);
  useEffect(() => { let on = true; engine().then((m) => { if (on) setView(m.CAR_VIEW); }, () => {}); return () => { on = false; }; }, []);
  if (!view) return null;
  const { belt: b, gear: g } = view, edge = view.hood.map(([x, y]) => x + ',' + y).join(' ');
  return (
    <svg viewBox="0 0 1920 720" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
      <polygon points={'0,0 ' + edge + ' 1920,0'} fill="#08080a" fillOpacity="0.86" />
      <polyline points={edge} fill="none" stroke="#f0a830" strokeWidth="2" strokeDasharray="10 8" />
      <g stroke="#e8372c" strokeWidth="3" fill="none" strokeLinecap="round">
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="4" fill="#000" strokeWidth="1.5" />
        <circle cx={b.x + b.w / 2} cy={b.y + 9} r="4" fill="#e8372c" stroke="none" />
        <path d={`M${b.x + 9} ${b.y + b.h - 6} v-8 q${b.w / 2 - 9} -10 ${b.w - 18} 0 v8 M${b.x + 11} ${b.y + 14} L${b.x + b.w - 9} ${b.y + b.h - 7}`} />
      </g>
      <text x={g.x + g.w / 2} y={g.y + g.h - 17} textAnchor="middle" fontSize="36" fill="#e8eaed" className="font-sans">D</text>
    </svg>
  );
}

export interface PictureProps extends Dash, Around { width?: number; at?: number; className?: string; alt?: string }

/** One still picture: drawn when it comes into sight, once for each layout. */
export function Picture({ name, layout, theme, width, at, map, warning, camera, night, settings, className, alt }: PictureProps) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false), [src, setSrc] = useState(''), [bad, setBad] = useState('');
  useEffect(() => {
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) { setSeen(true); o.disconnect(); } }, { rootMargin: '200px' });
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let on = true;
    picture({ name, layout, theme }, { width, at, map, warning, camera, night, settings }).then((s) => { if (on) { setSrc(s); setBad(''); } }, (e) => { if (on) setBad(troubleOf(e).text); });
    return () => { on = false; };
  }, [seen, name, layout, theme, width, at, map, warning, camera, night, settings]);
  return (
    <div ref={box} className={cn('relative w-full overflow-hidden bg-black', className)} style={{ aspectRatio: '1920 / 720' }}>
      {src ? <img src={src} alt={alt || ''} className="absolute inset-0 size-full" draggable={false} /> : null}
      {bad ? <p className="absolute inset-0 grid place-items-center px-3 text-center text-xs text-muted-foreground">{bad}</p> : null}
    </div>
  );
}
