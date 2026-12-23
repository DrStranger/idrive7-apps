import { useMemo } from 'react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CarHealth, Wheel } from '@/lib/types';
import { dateTime, dayShort, isNum, noonOf, num, WHEEL } from '@/lib/format';

export const WHEELS: Wheel[] = ['fl', 'fr', 'rl', 'rr'];

// the axle by its colour (front white, rear blue), the side by the line (left solid, right dashed): two tones that stay
// apart for any eye, and amber left to the warnings
export const LINE: Record<Wheel, { color: string; dash?: string }> = {
  fl: { color: '#e8eaed' },
  fr: { color: '#e8eaed', dash: '5 4' },
  rl: { color: '#2f7bff' },
  rr: { color: '#2f7bff', dash: '5 4' },
};

/** A wheel's line as in the chart, beside its name. */
export function LineKey({ w }: { w: Wheel }) {
  return (
    <svg width="18" height="4" className="inline-block shrink-0" aria-hidden>
      <line x1="0" x2="18" y1="2" y2="2" stroke={LINE[w].color} strokeWidth="2" strokeDasharray={LINE[w].dash} />
    </svg>
  );
}

type Row = CarHealth['tyres']['series'][number];

function Tip({ active, payload }: { active?: boolean; payload?: { payload?: Row }[] }) {
  const row = active && payload && payload.length ? payload[0].payload : null;
  if (!row) return null;
  return (
    <div className="bg-popover border-input border px-3 py-2 text-xs">
      <div className="mb-1 font-mono font-medium">{dateTime(row.t)}</div>
      {WHEELS.map((w) => (
        <div key={w} className="flex items-center gap-2 tabular-nums">
          <LineKey w={w} />
          <span className="text-muted-foreground">{WHEEL[w]}</span>
          <span className="ml-auto pl-3 font-mono font-medium">{isNum(row[w]) ? num(row[w], 2) + ' бар' : 'нет данных'}</span>
        </div>
      ))}
    </div>
  );
}

const DAY = 86400000;

/** The days under the axis: noons, at most `max` of them, a whole number of days apart, the last one the last trip's. */
function dayTicks(t0: number, t1: number, max: number): number[] {
  const a = noonOf(t0),
    b = noonOf(t1);
  const step = Math.max(1, Math.ceil(Math.round((b - a) / DAY) / (max - 1)));
  const out: number[] = [];
  for (let t = b; t >= a - DAY / 2; t -= step * DAY) out.unshift(t);
  return out;
}

/** The changes of the wheels that part the trips shown: the first trip needs none before it. */
export const cutsOf = (series: Row[], changed: number[]) => changed.filter((c) => series.length > 0 && c > series[0].t);

/** Where the hairline of a change stands: its moment; one put right before a trip would lie on that trip's points, so a little before them. */
function cutX(series: Row[], c: number, end: number): number {
  const i = series.findIndex((r) => r.t === c);
  return Math.min(i > 0 ? Math.max((series[i - 1].t + c) / 2, c - DAY / 2) : c, end);
}

/** The four wheels' pressure at 20 °C by date: a point per trip; the lines break where the wheels were changed. */
export function PressureChart({ series, changed }: { series: Row[]; changed: number[] }) {
  const g = useMemo(() => {
    const all = series.flatMap((r) => WHEELS.map((w) => r[w]).filter(isNum));
    if (!all.length) return null;
    // at least 0.4 bar from bottom to top, so that a hundredth does not look like a hole
    const mid = (Math.min(...all) + Math.max(...all)) / 2,
      half = Math.max(0.2, (Math.max(...all) - Math.min(...all)) / 2 + 0.03);
    const lo = Math.floor((mid - half) * 10 + 1e-6),
      hi = Math.ceil((mid + half) * 10 - 1e-6);
    const step = hi - lo > 8 ? Math.ceil((hi - lo) / 6) : 1;
    const ys: number[] = [];
    for (let y = lo; y <= hi; y += step) ys.push(y / 10);
    const ticks = dayTicks(series[0].t, series[series.length - 1].t, 6);
    const x: [number, number] = [Math.min(series[0].t, ticks[0]) - DAY / 4, Math.max(series[series.length - 1].t, ticks[ticks.length - 1]) + DAY / 4];
    return { y: [lo / 10, ys[ys.length - 1] < hi / 10 ? ys[ys.length - 1] + step / 10 : hi / 10] as [number, number], ys, ticks, x };
  }, [series]);
  const cuts = useMemo(() => cutsOf(series, changed), [series, changed]);
  // each set of wheels has lines of its own: a wheel's missing reading is bridged, a change is not
  const { data, sets } = useMemo(() => {
    const data = series.map((row) => ({ ...row, set: cuts.filter((c) => c <= row.t).length }));
    const sets = [...new Set(data.map((row) => row.set))].map((n) => ({ n, trips: data.filter((row) => row.set === n).length }));
    return { data, sets };
  }, [series, cuts]);
  if (!g) return null;
  const r = series.length > 20 ? 0 : 3;
  return (
    <div className="h-[260px] w-full lg:h-[330px]" role="img" aria-label={'Давление четырёх колёс по датам, бар при 20 °C. ' + (cuts.length ? 'Вертикальная линия — смена колёс. ' : '') + 'Те же числа — в таблице ниже.'}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 22, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={g.x}
            ticks={g.ticks}
            tickFormatter={(t: number) => dayShort(t)}
            tick={{ fontSize: 10.5, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-mono)' }}
            axisLine={false}
            tickLine={false}
            tickMargin={8}
            height={32}
            minTickGap={14}
          />
          <YAxis
            width={34}
            domain={g.y}
            ticks={g.ys}
            interval={0}
            tickFormatter={(v: number) => num(v, 1)}
            tick={{ fontSize: 10.5, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-mono)' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<Tip />} cursor={{ stroke: 'var(--faint)', strokeWidth: 1 }} isAnimationActive={false} />
          {cuts.map((c) => (
            <ReferenceLine key={c} x={cutX(series, c, g.x[1])} stroke="var(--muted-foreground)" strokeWidth={1} />
          ))}
          {sets.flatMap(({ n, trips }) => WHEELS.map((w) => (
            <Line
              key={n + w}
              dataKey={(row: Row & { set: number }) => (row.set === n ? row[w] : null)}
              type="linear"
              stroke={LINE[w].color}
              strokeWidth={2}
              strokeDasharray={LINE[w].dash}
              strokeLinejoin="round"
              dot={r || trips === 1 ? { r: 3, fill: LINE[w].color, stroke: 'var(--background)', strokeWidth: 1, strokeDasharray: '0' } : false}
              activeDot={{ r: 4.5, fill: LINE[w].color, stroke: 'var(--background)', strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
          )))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
