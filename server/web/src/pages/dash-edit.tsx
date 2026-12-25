// /dash/<id> and /dash/new: finds what to open (the server's drawing, a template, a copy this browser kept), then the editor has it.
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import dash from 'car:dash';
import templates from 'car:templates';
import { HttpError, getJson } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Empty, Failed, Loading } from '@/components/common';
import { copies, dropKey, isMine, nameInKey, type DashOne, type Found } from '@/dash/api';
import { DashEditor } from '@/dash/editor';
import { clone, same, type Doc } from '@/dash/edit/doc';
import type { Opened } from '@/dash/use-editor';

const core = (d: Doc) => { const { rev, id, thumb, ...rest } = d; void rev; void id; void thumb; return rest; };
const newName = () => 'new-' + Math.random().toString(36).slice(2, 10);

/** A template opened: a dashboard of its own, with the template's name for a start and, like every new one, with neither id nor number. */
function fromTemplate(id: string, taken: string[]): Doc | null {
  const t = id === 'blank' ? dash.blank() : templates.find((x) => x.id === id);
  if (!t) return null;
  const d = clone(t), base = id === 'blank' ? 'Мои приборы' : t.name;
  delete d.thumb;
  d.name = base;
  for (let i = 2; taken.includes(d.name) && i < 99; i++) d.name = base.slice(0, 20) + ' ' + i;
  if (id !== 'blank') d.from = t.id;
  return d;
}

/** The copy of a dashboard to go on with. One of another window that wrote it a moment ago is that window's own business. */
function copyOf(id: string): Found | null {
  return copies(id).find((c) => isMine(c.key) || Date.now() - c.copy.at > 15000) || null;
}

/** A fault of ours in the editor: not a black window, but a way back to the drawing, which the browser and the server have. */
class Guard extends Component<{ again: () => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <div className="p-6 lg:p-12"><Empty title="Редактор остановился">Это наша ошибка, не ваша. Нарисованное сохранено.<div className="mt-5"><Button variant="outline" size="sm" onClick={this.props.again}>Открыть снова</Button></div></Empty></div>;
  }
}

export default function DashEditPage() {
  const { id: param = '' } = useParams(), go = useNavigate(), [sp] = useSearchParams(), t = sp.get('t') || '', c = sp.get('c') || '', car = sp.get('car') || '';
  const [open, setOpen] = useState<{ at: Opened; info: DashOne | null } | null>(null), [error, setError] = useState<Error | null>(null), [round, setRound] = useState(0);
  const key = param + ' ' + t + ' ' + c;

  useEffect(() => {
    const stop = new AbortController();
    setOpen(null); setError(null);
    void (async () => {
      if (param === 'new') {
        const kept = c ? copies(c)[0] : null;
        if (kept) {
          // drawn in another window this very moment: that one keeps its copy, this one has a drawing of its own
          const theirs = !isMine(kept.key) && Date.now() - kept.copy.at < 15000;
          if (!theirs) dropKey(kept.key);
          return setOpen({ at: { id: '', n: 0, car, file: kept.copy.doc, copy: kept.copy.doc, name: theirs ? newName() : nameInKey(kept.key) }, info: null });
        }
        // the copy is gone: saved since, or thrown away. An empty sheet in its place would look like a loss
        if (c) return void go('/dash', { replace: true });
        const names = await getJson<{ items: { name: string }[] }>('/ui/api/dash', stop.signal).then((l) => l.items.map((x) => x.name), () => []);
        if (stop.signal.aborted) return;
        const doc = fromTemplate(t || 'blank', names);
        return doc ? setOpen({ at: { id: '', n: 0, car, file: doc, name: newName() }, info: null }) : setError(new HttpError(404));
      }
      const kept = copyOf(param);
      try {
        const info = await getJson<DashOne>('/ui/api/dash/' + param + (sp.get('m') ? '?m=' + encodeURIComponent(sp.get('m')!) : ''), stop.signal);
        if (stop.signal.aborted) return;
        const use = kept && !same(core(kept.copy.doc), core(info.doc)) ? kept.copy : null;
        if (kept) dropKey(kept.key);
        const newer = !!use && use.n !== info.n;
        setOpen({ at: { id: info.id, n: newer ? use!.n : info.n, car: info.car.car, file: info.doc, copy: use ? use.doc : null, name: info.id, newer }, info });
      } catch (e) {
        if (stop.signal.aborted) return;
        const gone = e instanceof HttpError && e.status === 404;
        // no answer from the server, but the drawing is here: it is opened from the copy and saved when the server is back
        if (kept && (gone || !(e instanceof HttpError) || e.status >= 500)) {
          dropKey(kept.key);
          return setOpen({ at: { id: gone ? '' : param, n: gone ? 0 : kept.copy.n, car, file: kept.copy.doc, copy: kept.copy.doc, name: gone ? newName() : param }, info: null });
        }
        setError(e as Error);
      }
    })();
    return () => stop.abort();
    // the address changes by itself after the first save; that is no other dashboard
  }, [key, round]);

  // «Назад» of the browser between two dashboards: another editor, not the old one with a new address
  const page = useMemo(() => open && <Guard key={key + round} again={() => setRound((n) => n + 1)}><DashEditor at={open.at} info={open.info} /></Guard>, [open]);
  if (error instanceof HttpError && error.status === 404) {
    return <div className="p-6 lg:p-12"><Empty title="Таких приборов нет">Возможно, их удалили.<div className="mt-5"><Button asChild variant="outline" size="sm"><Link to="/dash">Ко всем приборам</Link></Button></div></Empty></div>;
  }
  if (error) return <div className="p-6 lg:p-12"><Failed error={error} retry={() => setRound((n) => n + 1)} /></div>;
  return page || <div className="p-6 lg:p-12"><Loading rows={3} /></div>;
}
