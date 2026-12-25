// A colour: one of the dashboard's roles, so that it changes with the whole, or one of its own with its transparency.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import dash from 'car:dash';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HEX, alphaOf, hexOf, paletteOf, resolve, rgbOf } from '../edit/catalog';

type Hsv = [number, number, number];
function toHsv([r, g, b]: [number, number, number]): Hsv {
  const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, hi ? d / hi : 0, hi / 255];
}
function toRgb([h, s, v]: Hsv): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
const READY = ['#FFFFFF', '#C9CED6', '#808692', '#2C3038', '#000000', '#FF2A2A', '#FF7D3B', '#FFB224', '#B6F03A', '#2BE39B', '#3CD7FF', '#4B83FF', '#A488FF', '#FF5C93'];

const Check = ({ c, className }: { c: string; className?: string }) => <span className={cn('de-chip', className)}><i style={{ background: c }} /></span>;

/** The free colour: a square of its shades, its hue, its transparency, its number. */
function Mixer({ hex, onChange }: { hex: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(rgbOf(hex))), [text, setText] = useState<string | null>(null), a = alphaOf(hex), last = useRef(hex);
  // a colour set from outside; one's own come back rounded, and black has no hue to read back
  useEffect(() => { if (hex !== last.current) { last.current = hex; setHsv(toHsv(rgbOf(hex))); } }, [hex]);
  const put = (n: Hsv, alpha = a) => { const c = hexOf(toRgb(n), alpha); last.current = c; setHsv(n); onChange(c); };
  const area = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId); else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect(), k = (v: number) => Math.max(0, Math.min(1, v));
    put([hsv[0], k((e.clientX - r.left) / r.width), 1 - k((e.clientY - r.top) / r.height)]);
  };
  const key = (e: KeyboardEvent) => {
    const by = ({ ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] } as Record<string, [number, number]>)[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    put([hsv[0], Math.max(0, Math.min(1, hsv[1] + by[0])), Math.max(0, Math.min(1, hsv[2] + by[1]))]);
  };
  return (
    <div className="de-mixer">
      <div className="de-shades" role="slider" tabIndex={0} aria-label="Насыщенность и яркость" aria-valuenow={Math.round(hsv[2] * 100)} aria-valuetext={'насыщенность ' + Math.round(hsv[1] * 100) + ' %, яркость ' + Math.round(hsv[2] * 100) + ' %'} style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv[0]} 100% 50%))` }} onPointerDown={area} onPointerMove={area} onKeyDown={key}>
        <i style={{ left: hsv[1] * 100 + '%', top: (1 - hsv[2]) * 100 + '%', background: hexOf(toRgb(hsv)) }} />
      </div>
      <input type="range" className="de-hue" aria-label="Оттенок" min={0} max={359} value={Math.round(hsv[0])} onChange={(e) => put([Number(e.target.value), hsv[1] || 0.7, hsv[2] || 0.9])} />
      <div className="de-alpha"><span>Прозрачность</span><input type="range" aria-label="Прозрачность" min={0} max={255} value={255 - a} onChange={(e) => put(hsv, 255 - Number(e.target.value))} /></div>
      <div className="de-ready">
        {READY.map((c) => <button key={c} type="button" aria-label={c} style={{ background: c }} onClick={() => { const n = hexOf(rgbOf(c), a); last.current = n; setHsv(toHsv(rgbOf(c))); onChange(n); }} />)}
      </div>
      <input className="de-hex" aria-label="Номер цвета" spellCheck={false} value={text ?? hex} onFocus={(e) => e.target.select()} onChange={(e) => { const t = e.target.value.trim(); setText(t); const c = t[0] === '#' ? t : '#' + t; if (HEX.test(c)) onChange(c.toUpperCase()); }} onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === 'Enter') setText(null); }} />
    </div>
  );
}

/** A role of the palette: only a free colour, for the role itself is what one changes here. */
export function RoleColor({ name, value, onChange, children }: { name: string; value: string; onChange: (hex: string, tag: string) => void; children?: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="de-role" aria-label={'Цвет «' + name + '»: ' + value}>
          <Check c={value} /><span>{name}</span>{children}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="de-pop"><Mixer hex={value.toUpperCase()} onChange={(c) => onChange(c, 'role ' + name)} /></PopoverContent>
    </Popover>
  );
}

/** The colour of an element. none: it may have no such colour at all (a plate without a frame). */
export function ColorField({ label, value, palette, none, mixed, onChange }: { label: string; value: string | undefined; palette: Record<string, string>; none?: boolean; /** Several with different colours. */ mixed?: boolean; onChange: (v: string | undefined, tag: string) => void }) {
  const role = value && value[0] === '@' ? value.slice(1) : null, hex = resolve(value, palette), P = paletteOf(palette);
  const name = mixed ? 'разное' : value === undefined ? 'Нет' : role ? dash.ROLES.find((r) => r.id === role)?.name || role : value;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="de-color" aria-label={label + ': ' + name}>
          <span className="de-name">{label}</span>
          <span className="de-color-v"><Check c={value === undefined ? 'transparent' : hex} className={value === undefined ? 'de-none' : ''} />{name}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="left" className="de-pop">
        <div className="de-name">Цвета приборов</div>
        <div className="de-roles" role="radiogroup" aria-label="Цвета приборов">
          {dash.ROLES.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={role === r.id} onClick={() => onChange('@' + r.id, label)}><Check c={r.id === 'hot' ? dash.HOT : P[r.id]!} />{r.name}</button>
          ))}
          {none && <button type="button" role="radio" aria-checked={value === undefined} onClick={() => onChange(undefined, label)}><Check c="transparent" className="de-none" />Нет</button>}
        </div>
        <div className="de-name">Свой цвет</div>
        <Mixer hex={value === undefined ? '#808692' : hex.toUpperCase()} onChange={(c) => onChange(c, label)} />
      </PopoverContent>
    </Popover>
  );
}
