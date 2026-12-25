// The canvas: the car's own picture with the editor's marks over it. All marks are in the cluster's 1920x720 pixels; what must stay the
// same size on the screen (handles, lines, words) is divided by the scale.
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import dash from 'car:dash';
import { cn } from '@/lib/utils';
import { Stage } from '../stage';
import type { Trouble } from '../player';
import type { Editor } from '../use-editor';
import { FIELD, H, PLATE, W, layerName, placeOf, type Draft, type Rect } from '../edit/doc';
import { leftOut } from '../edit/fix';
import { fixed, handlesOf, hits, hoodY, inside, linesOf, moveBy, resize, snapMove, under, union, type Guide, type Handle } from '../edit/geometry';
import { maySee, sayWhen } from '../edit/when';
import { SHOW_MS, useCarState, type View } from './transport';

type Grab =
  | { how: 'move'; ids: string[]; was: Draft; u: Rect; lines: ReturnType<typeof linesOf>; moved: boolean; only: string | null }
  | { how: 'size'; id: string; h: Handle; was: Draft; lines: ReturnType<typeof linesOf>; moved: boolean }
  | { how: 'box'; add: string[]; hit: string | null; moved: boolean };
interface Down { x: number; y: number; g: Grab }

const CURSOR: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
const { hood, belt, gear } = dash.PLACES;
const HOOD_EDGE = hood.map(([x, y]) => x + ',' + y).join(' ');

export function Canvas({ ed, view, zoom, onTime, onReady, marks }: { ed: Editor; view: View; zoom: number; onTime: (ms: number) => void; onReady?: () => void; marks: boolean }) {
  const svg = useRef<SVGSVGElement>(null), room = useRef<HTMLDivElement>(null);
  const [s, setS] = useState(0.5), [down, setDown] = useState<Down | null>(null), [box, setBox] = useState<Rect | null>(null), [guides, setGuides] = useState<Guide[]>([]), [over, setOver] = useState<string | null>(null), [bad, setBad] = useState<Trouble | null>(null);
  useLayoutEffect(() => {
    const el = svg.current!, o = new ResizeObserver(() => setS(el.clientWidth / W || 0.5));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const px = (n: number) => n / s;
  const { draft, doc, sel } = ed;
  const at = (e: PointerEvent) => { const r = svg.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };

  /** What a press at this point would take: a layer, or the warning's plate where there is nothing but the map or the ground. */
  function top(x: number, y: number): string | null {
    // what is on the picture now comes before what is there at other times; the drive is in COMFORT for its first half, then in SPORT
    const now = { mode: view.mode || (view.time < SHOW_MS / 2 ? 'comfort' : 'sport'), is: { map: view.map, media: view.media, cold: view.cold, fullLoad: view.full, run: view.run, alert: view.warning || view.camera || view.run } };
    const all = under(draft, x, y, px(7)), seen = all.filter((id) => maySee(doc.elements.find((q) => q.id === id)?.when, now)), list = seen.length ? seen : all;
    const mine = list.find((id) => sel.includes(id));
    if (sel.includes(PLATE) && inside(placeOf(doc, PLATE)!, x, y)) return PLATE;
    if (mine) return mine;
    const e = doc.elements.find((q) => q.id === list[0]);
    const ground = !e || e.type === 'rim' || e.type === 'map' || (e.type === 'shape' && Number(e.w) * Number(e.h) > (W * H) / 4);
    return ground && inside(placeOf(doc, PLATE)!, x, y) ? PLATE : list[0] || null;
  }

  function press(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || !marks) return;
    const p = at(e), h = (e.target as globalThis.Element).getAttribute('data-h') as Handle | null, was = ed.now();
    svg.current!.setPointerCapture(e.pointerId);
    room.current!.focus({ preventScroll: true });
    if (h && sel.length === 1) { setDown({ ...p, g: { how: 'size', id: sel[0]!, h, was, lines: linesOf(was.doc, sel, was.off), moved: false } }); return; }
    const hit = top(p.x, p.y), many = e.shiftKey || e.metaKey || e.ctrlKey, el = doc.elements.find((q) => q.id === hit);
    if (!hit || fixed(el)) { setDown({ ...p, g: { how: 'box', add: many ? sel : [], hit, moved: false } }); if (!many && !hit) ed.select([]); return; }
    let ids = sel;
    if (many) ids = sel.includes(hit) ? sel.filter((x) => x !== hit) : [...sel, hit];
    else if (!sel.includes(hit)) ids = [hit];
    ed.select(ids);
    const go = ids.filter((id) => !was.lock.includes(id) && !fixed(was.doc.elements.find((q) => q.id === id)));
    if (go.length) setDown({ ...p, g: { how: 'move', ids: go, was, u: union(go.map((id) => placeOf(was.doc, id)!)), lines: linesOf(was.doc, go, was.off), moved: false, only: !many && ids.length > 1 ? hit : null } });
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (!marks) return;
    const p = at(e);
    if (!down) { const o = top(p.x, p.y); if (o !== over) setOver(o); return; }
    const dx = p.x - down.x, dy = p.y - down.y, g = down.g;
    if (!g.moved && Math.hypot(dx, dy) < px(3)) return;
    g.moved = true;
    const free = e.altKey, reach = px(6);
    if (g.how === 'box') { setBox({ x: Math.min(p.x, down.x), y: Math.min(p.y, down.y), w: Math.abs(dx), h: Math.abs(dy) }); return; }
    if (g.how === 'size') { const r = resize(g.was, g.id, g.h, dx, dy, { lines: g.lines, reach, free, keep: e.shiftKey }); setGuides(r.guides); ed.live(r.draft); return; }
    const [mx, my] = e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy];
    const to = snapMove({ ...g.u, x: g.u.x + mx, y: g.u.y + my }, g.lines, reach, free);
    setGuides(to.guides);
    ed.live(moveBy(g.was, g.ids, e.shiftKey && !mx ? 0 : to.x - g.u.x, e.shiftKey && !my ? 0 : to.y - g.u.y));
  }

  function release() {
    if (!down) return;
    const g = down.g;
    if (g.how === 'box') {
      if (box) ed.select([...new Set([...g.add, ...doc.elements.filter((e) => !fixed(e) && e.type !== 'map' && !draft.off.includes(e.id) && !draft.lock.includes(e.id) && hits(placeOf(doc, e.id)!, box)).map((e) => e.id)])]);
      else if (g.hit) ed.select([g.hit]); else if (!g.add.length) ed.select([]);
    } else if (g.moved) ed.settle();
    else if (g.how === 'move' && g.only) ed.select([g.only]);
    stop();
  }
  const stop = () => { setDown(null); setBox(null); setGuides([]); };

  const plate = placeOf(doc, PLATE)!, one = sel.length === 1 ? sel[0]! : null, busy = !!down && down.g.moved && down.g.how !== 'box', out = leftOut(ed.verdict);
  const wrong = new Set(ed.troubles.filter((t) => t.bad && t.element).map((t) => t.element!));
  const frame = one && (one === PLATE || doc.elements.some((e) => e.id === one)) ? placeOf(doc, one) : sel.length ? union(sel.map((id) => placeOf(doc, id)!)) : null;
  const when = ed.one?.when;
  const words = !frame ? '' : down?.g.how === 'size' && busy ? Math.round(frame.w) + ' × ' + Math.round(frame.h) : busy ? Math.round(frame.x) + ', ' + Math.round(frame.y) : sel.length > 1 ? 'Выбрано: ' + sel.length : layerName(doc, one!);
  const hover = !down && over && !sel.includes(over) ? placeOf(doc, over) : null;

  return (
    <div className="de-room" ref={room} tabIndex={0} role="group" aria-label={'Холст приборов. ' + (sel.length ? 'Выбрано: ' + sel.map((id) => layerName(doc, id)).join(', ') + '. Стрелки двигают на 10, с Alt на 1.' : 'Выберите слой в списке, стрелки его двигают.')}>
      <div className="de-sheet" style={{ width: zoom * 100 + '%' }}>
        <Stage layout={ed.layout} playing={view.playing && !busy} time={view.time} map={view.map} warning={view.warning || sel.includes(PLATE) ? 'amber' : ''} camera={view.camera} night={view.night} state={useCarState(view)} lamps={view.lamps}
          onTime={onTime} onReady={() => { setBad(null); onReady?.(); }} onError={(e) => { setBad(e.code); if (e.detail) console.warn('dash: ' + e.code + ': ' + e.detail); }} />
        <svg ref={svg} viewBox={'0 0 ' + W + ' ' + H} className="de-marks" style={{ cursor: down ? (down.g.how === 'size' ? CURSOR[down.g.h] : down.g.how === 'move' && down.g.moved ? 'grabbing' : undefined) : over && marks && !fixed(doc.elements.find((e) => e.id === over)) ? 'move' : 'default' }}
          onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={() => { ed.cancel(); stop(); }} onPointerLeave={() => setOver(null)}
          onDoubleClick={() => document.querySelector<HTMLInputElement>('[data-edit-first] input:not([type=range])')?.focus()} aria-hidden="true">
          <defs>
            <pattern id="de-hatch" width={px(8)} height={px(8)} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2={px(8)} stroke="#f0a830" strokeWidth={px(1.2)} /></pattern>
          </defs>
          {marks && (
            <>
              <g className={cn('de-bmw', busy && 'de-bmw-on')}>
                {!view.lamps && <polygon points={'0,0 ' + HOOD_EDGE + ' 1920,0'} fill="url(#de-hatch)" />}
                <polyline points={HOOD_EDGE} fill="none" stroke="#f0a830" strokeWidth={px(1)} />
                {[belt, gear].map((r) => <rect key={r.x} x={r.x} y={r.y} width={r.w} height={r.h} fill={view.lamps ? 'none' : 'url(#de-hatch)'} stroke="#f0a830" strokeWidth={px(1)} />)}
                {busy && <line x1="0" x2={W} y1={FIELD} y2={FIELD} stroke="#f0a830" strokeWidth={px(1)} strokeDasharray={px(5) + ' ' + px(4)} />}
                <Word x={px(8)} y={px(14)} s={s} fill="#f0a830">Козырёк</Word>
                <Word x={belt.x + belt.w + px(5)} y={belt.y + belt.h / 2 + px(4)} s={s} fill="#f0a830">Лампа ремня</Word>
                <Word x={gear.x - px(5)} y={gear.y + gear.h / 2 + px(4)} s={s} fill="#f0a830" end>Передача BMW</Word>
              </g>
              {!sel.includes(PLATE) && !view.warning && !view.camera && !view.run && (
                <g className="de-plate"><rect x={plate.x} y={plate.y} width={plate.w} height={plate.h} rx="4" fill="none" stroke="#aab0b8" strokeWidth={px(1)} strokeDasharray={px(5) + ' ' + px(4)} />
                  <Word x={plate.x + px(6)} y={plate.y + plate.h - px(6)} s={s} fill="#c8ccd2">Место предупреждения</Word></g>
              )}
              {[...out].filter((id) => !draft.off.includes(id)).map((id) => { const r = placeOf(doc, id); return r && <rect key={id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#ff5a4e22" />; })}
              {[...wrong].map((id) => { const r = placeOf(doc, id); return r && !draft.off.includes(id) ? <Frame key={id} r={r} s={s} color="#ff5a4e" /> : null; })}
              {hover && <><Frame r={hover} s={s} color="#2f7bff" thin /><Tag r={hover} s={s} color="#2f7bff">{layerName(doc, over!)}</Tag></>}
              {sel.length > 1 && sel.map((id) => <Frame key={id} r={placeOf(doc, id)!} s={s} color="#2f7bff" thin />)}
              {frame && (
                <>
                  <Frame r={frame} s={s} color="#2f7bff" dash={sel.length > 1} />
                  <Tag r={frame} s={s} color="#2f7bff">{words}{!busy && one && when ? ' · ' + sayWhen(when).replace(/^./, (c) => c.toLowerCase()) : ''}</Tag>
                </>
              )}
              {frame && one && !draft.lock.includes(one) && handlesOf(doc, one).map((h) => <Dot key={h} h={h} r={frame} s={s} />)}
              {guides.map((g, i) => <line key={i} {...(g.axis === 'x' ? { x1: g.at, x2: g.at, y1: g.from, y2: g.to } : { y1: g.at, y2: g.at, x1: g.from, x2: g.to })} stroke="#ff3d9a" strokeWidth={px(1)} />)}
              {box && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="#2f7bff22" stroke="#2f7bff" strokeWidth={px(1)} />}
            </>
          )}
        </svg>
      </div>
      {bad === 'webgl' && <p className="de-nogl">Рисовать можно и без неё: рамки и поля работают, а картинку покажет другой браузер.</p>}
    </div>
  );
}

function Word({ x, y, s, fill, end, children }: { x: number; y: number; s: number; fill: string; end?: boolean; children: ReactNode }) {
  return <text x={x} y={y} fontSize={11 / s} fill={fill} textAnchor={end ? 'end' : 'start'} className="de-halo" style={{ '--halo': 3 / s + 'px' } as React.CSSProperties}>{children}</text>;
}
function Frame({ r, s, color, thin, dash: dashed }: { r: Rect; s: number; color: string; thin?: boolean; dash?: boolean }) {
  return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={color} strokeWidth={(thin ? 1 : 1.5) / s} strokeDasharray={dashed ? 4 / s + ' ' + 3 / s : undefined} />;
}
/** The name over a frame; under its top edge where there is no room above. */
function Tag({ r, s, color, children }: { r: Rect; s: number; color: string; children: ReactNode }) {
  const h = 17 / s, t = (Array.isArray(children) ? children.join('') : String(children)).slice(0, 60), w = (t.length * 5.8 + 12) / s, x = Math.max(0, Math.min(W - w, r.x)), above = r.y - h - 3 / s > Math.min(0, hoodY(r.x)) - 1;
  const y = above ? r.y - h - 3 / s : r.y + 3 / s;
  return <g><rect x={x} y={y} width={w} height={h} rx={2 / s} fill={color} /><text x={x + 6 / s} y={y + 12.5 / s} fontSize={11.5 / s} fill="#fff">{t}</text></g>;
}
function Dot({ h, r, s }: { h: Handle; r: Rect; s: number }) {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2, y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2, a = 8 / s, grip = 18 / s;
  // on a thin line the middle handles of the long sides would lie on each other
  if ((h === 'n' || h === 's') && r.w * s < 34) return null;
  if ((h === 'e' || h === 'w') && r.h * s < 34 && h.length === 1 && r.h * s > 14) return null;
  return (
    <g style={{ cursor: CURSOR[h] }}>
      <rect x={x - a / 2} y={y - a / 2} width={a} height={a} fill="#fff" stroke="#2f7bff" strokeWidth={1.5 / s} />
      <rect data-h={h} x={x - grip / 2} y={y - grip / 2} width={grip} height={grip} fill="transparent" />
    </g>
  );
}
