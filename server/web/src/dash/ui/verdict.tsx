// «Проверка»: what is wrong and what one may want to change, each with its layer and, where the page can do it by itself, «Исправить»; and «Нагрузка».
import { useMemo } from 'react';
import { Check, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { fix, type Said } from '../edit/fix';
import { PLATE, layerName } from '../edit/doc';
import type { Editor } from '../use-editor';

/** here: the layer is the one on the screen beside, so its name is not said again. */
export function Troubles({ ed, list, here }: { ed: Editor; list: Said[]; here?: boolean }) {
  return <ul className="de-troubles">{list.map((t, i) => <Trouble key={t.code + (t.element || '') + i} ed={ed} t={t} here={here} />)}</ul>;
}
function Trouble({ ed, t, here }: { ed: Editor; t: Said; here?: boolean }) {
  // the repair is found while he reads: a button is there only when it helps
  const done = useMemo(() => fix(ed.draft, ed.verdict, t), [ed.draft, ed.verdict, t]);
  const name = t.element ? layerName(ed.doc, t.element) : '';
  return (
    <li className={cn(t.bad && 'de-bad')}>
      <div>
        {!here && name && <button type="button" className="de-link" onClick={() => ed.select([t.element!])}>{t.element === PLATE ? 'Предупреждение' : name}</button>}
        <p>{t.text}</p>
      </div>
      {done && <Button variant="outline" size="xs" onClick={() => { ed.change(done); if (t.element && t.element !== PLATE && done.doc.elements.some((e) => e.id === t.element)) ed.select([t.element]); }}><Wrench /> Исправить</Button>}
    </li>
  );
}

export function VerdictPanel({ ed }: { ed: Editor }) {
  const bad = ed.troubles.filter((t) => t.bad), soft = ed.troubles.filter((t) => !t.bad), L = ed.load;
  // the load's own errors stand by its bar
  return (
    <section aria-label="Проверка" className="de-verdict">
      <h2 className="de-h">Проверка</h2>
      <div className="de-load">
        <span>Нагрузка</span>
        <div role="meter" aria-label="Нагрузка" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(L.bar * 100)} aria-valuetext={L.word}><i className={'de-load-' + L.tone} style={{ width: L.bar * 100 + '%' }} /></div>
        <b className={'de-word-' + L.tone}>{L.word}</b>
      </div>
      {L.tone !== 'ok' && <p className="de-fine">{L.why}{L.blame ? <>, больше всего берёт <button type="button" className="de-link" onClick={() => ed.select([L.blame!])}>{layerName(ed.doc, L.blame)}</button></> : null}</p>}
      <div aria-live="polite">
        {!ed.troubles.length && <p className="de-good"><Check className="size-4" /> Всё в порядке, можно отправлять.</p>}
        {bad.length > 0 && <><p className="de-sub de-bad-t">{bad.length === 1 ? 'Надо исправить' : 'Надо исправить: ' + bad.length}</p><Troubles ed={ed} list={bad} /></>}
        {soft.length > 0 && <><p className="de-sub">Можно и так, но лучше поправить</p><Troubles ed={ed} list={soft} /></>}
      </div>
    </section>
  );
}
