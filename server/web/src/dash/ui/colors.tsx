// «Цвета»: ready sets for the whole dashboard at once, and each of its colours by itself.
import { useMemo } from 'react';
import dash from 'car:dash';
import { SETS, isSet, paletteOf, recolor, type ColorSet } from '../edit/catalog';
import { setDoc } from '../edit/doc';
import type { Editor } from '../use-editor';
import { RoleColor } from './color';

export function Colors({ ed, first }: { ed: Editor; first?: Record<string, string> }) {
  const p = paletteOf(ed.doc.palette);
  // the colours it came with are a set too, unless they are one of ours
  const sets = useMemo((): ColorSet[] => (first && !SETS.some((s) => isSet(first, s.colors)) ? [{ id: 'own', name: 'Как было', colors: paletteOf(first) }, ...SETS] : SETS), [first]);
  return (
    <section aria-label="Цвета" className="de-colors">
      <h2 className="de-h">Цвета</h2>
      <div className="de-sets" role="radiogroup" aria-label="Готовые цвета">
        {sets.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={isSet(ed.doc.palette, s.colors)} onClick={() => ed.change((d) => recolor(d, s.colors))}>
            <span className="de-swatch" aria-hidden="true"><i style={{ background: s.colors.fg }} /><i style={{ background: s.colors.accent }} /><i style={{ background: s.colors.dim }} /><i style={{ background: s.colors.track }} /></span>
            {s.name}
          </button>
        ))}
      </div>
      <div className="de-palette">
        {Object.entries(dash.PALETTE).map(([k, r]) => <RoleColor key={k} name={r.name} value={p[k]!} onChange={(c, tag) => ed.change((d) => setDoc(d, { palette: { ...d.doc.palette, [k]: c } }), tag)} />)}
      </div>
    </section>
  );
}
