// The inspector's fields. Each shows a value and gives back a good one; what is typed on the way (an empty field, a minus) stays in the field alone.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

const round = (v: number, step: number) => { const p = step < 1 ? 100 : 1; return Math.round(v * p) / p; };
const say = (v: number) => String(v).replace('.', ',');

/** A number: typed, with the arrow keys, or by dragging its name to the left and to the right. */
export function NumField({ label, value, min, max, step = 1, onChange, className, hint }: { label: string; value: number | null; min: number; max: number; step?: number; onChange: (v: number, tag: string) => void; className?: string; hint?: string }) {
  const [text, setText] = useState<string | null>(null), drag = useRef<{ x: number; v: number } | null>(null);
  const put = (v: number) => onChange(round(Math.max(min, Math.min(max, v)), step < 1 ? step : 1), label);
  const shown = text ?? (value === null ? '' : say(value));
  const type = (s: string) => {
    setText(s);
    const v = Number(s.replace(',', '.').replace('−', '-'));
    if (s.trim() && Number.isFinite(v) && v >= min && v <= max && (step < 1 || Number.isInteger(v))) onChange(v, label);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setText(null); put((value ?? min) + (e.key === 'ArrowUp' ? 1 : -1) * (e.altKey ? Math.min(1, step) : e.shiftKey ? step * 10 : step)); }
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
  };
  const scrub = {
    onPointerDown: (e: PointerEvent) => { if (value === null) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value }; },
    onPointerMove: (e: PointerEvent) => { const d = drag.current; if (d) put(d.v + Math.round((e.clientX - d.x) / 2) * (step < 1 ? step : 1)); },
    onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; },
  };
  return (
    <label className={cn('de-num', className)} title={hint}>
      <span className="de-scrub" {...scrub}>{label}</span>
      <input inputMode="decimal" value={shown} placeholder="разное" onChange={(e) => type(e.target.value)} onKeyDown={key} onFocus={(e) => e.target.select()} onBlur={() => { if (text !== null && text.trim()) { const v = Number(text.replace(',', '.').replace('−', '-')); if (Number.isFinite(v)) put(v); } setText(null); }} />
    </label>
  );
}

/** A number with a slider: for what has a span one can see. */
export function Slide({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number, tag: string) => void }) {
  return (
    <Row label={label}>
      <div className="de-slide">
        <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value), label)} />
        <NumField label="" value={value} min={min} max={max} step={step} onChange={(v) => onChange(v, label)} />
      </div>
    </Row>
  );
}

export function Row({ label, children, aside }: { label: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="de-row">
      <div className="de-name"><span>{label}</span>{aside}</div>
      {children}
    </div>
  );
}

export interface Opt { id: string | number; name: string; off?: boolean; icon?: ReactNode }
/** Two to four choices side by side. */
export function Seg({ label, value, options, onChange, small }: { label: string; value: unknown; options: Opt[]; onChange: (v: string | number) => void; small?: boolean }) {
  return (
    <div className={cn('de-seg', small && 'de-seg-s')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} aria-label={o.name} title={o.icon ? o.name : undefined} disabled={o.off} onClick={() => onChange(o.id)}>
          {o.icon || o.name}
        </button>
      ))}
    </div>
  );
}
export function Pick({ label, value, options, onChange, className }: { label: string; value: string | number | undefined; options: Opt[]; onChange: (v: string) => void; className?: string }) {
  const known = options.some((o) => o.id === value);
  return (
    <select className={cn('de-pick', className)} aria-label={label} value={known ? value : ''} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value="" disabled>разное</option>}
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.off ? ' · нет этих букв' : ''}</option>)}
    </select>
  );
}
export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="de-switch" onClick={() => onChange(!on)}>
      <span>{label}</span><i aria-hidden="true" />
    </button>
  );
}
/** A small square button with a picture; what it does is its name. */
export function Tool({ name, children, onClick, disabled, on, keys, className }: { name: string; children: ReactNode; onClick: () => void; disabled?: boolean; on?: boolean; keys?: string; className?: string }) {
  return (
    <button type="button" className={cn('de-tool', className)} aria-label={name} title={keys ? name + ' (' + keyName(keys) + ')' : name} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** The keys as this computer names them: ⌘Z on a Mac, Ctrl+Z elsewhere. */
const MAC = /Mac|iP(hone|ad)/.test(navigator.platform);
export const keyName = (k: string) => (MAC ? k : k.replace('⇧⌘', 'Ctrl+Shift+').replace('⌘', 'Ctrl+'));

/** Whether the window is at least so wide. */
export function useWide(px: number): boolean {
  const [on, set] = useState(() => window.matchMedia('(min-width: ' + px + 'px)').matches);
  useEffect(() => { const m = window.matchMedia('(min-width: ' + px + 'px)'), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [px]);
  return on;
}
