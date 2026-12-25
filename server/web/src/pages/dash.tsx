// «Приборы»: his own dashboards with where each of them is now, and the templates to begin from.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Copy, Ellipsis, Pencil, PenLine, Send, Trash2 } from 'lucide-react';
import dash from 'car:dash';
import templates from 'car:templates';
import { postForm, postTo, useData } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useApp } from '@/components/app-shell';
import { Empty, Failed, Loading, Note, PageHeader, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { copies, dropKey, isMine, nameInKey, onSaved, saving, type Card, type DashCar, type DashList, type Found } from '@/dash/api';
import { CardPicture, hash } from '@/dash/card-picture';
import { DeleteDialog, NoCarDialog, SentDialog } from '@/dash/dialogs';
import { CarWord } from '@/dash/editor';
import { TEMPLATE } from '@/dash/edit/catalog';
import '@/dash/dash.css';

export default function DashPage() {
  const [sp, setSp] = useSearchParams(), go = useNavigate(), { app } = useApp();
  const car = sp.get('car') || '', m = sp.get('m') || '';
  const q = [car && 'car=' + encodeURIComponent(car), m && 'm=' + encodeURIComponent(m)].filter(Boolean).join('&');
  const { data, error, reload } = useData<DashList>('/ui/api/dash' + (q ? '?' + q : ''), 20000);
  const [ask, setAsk] = useState<{ what: 'delete' | 'rename' | 'sent' | 'same' | 'nocar'; card: Card } | null>(null), [busy, setBusy] = useState(false), [fail, setFail] = useState('');
  const [left, setLeft] = useState<Found[]>([]);
  // what this browser has and the server has not; one written a moment ago by another window is on its way already
  const look = () => setLeft(saving() ? [] : copies().filter((c) => isMine(c.key) || Date.now() - c.copy.at > 15000));
  useEffect(look, [data]);
  // he came back from the editor sooner than its last save: when that ends, both the list and what is not saved are other than now
  const again = useRef(reload);
  again.current = reload;
  useEffect(() => onSaved(() => { look(); again.current(true); }), []);

  async function act(name: 'send' | 'copy' | 'rename' | 'delete', c: Card, more?: Record<string, string>) {
    setBusy(true); setFail('');
    try {
      const code = name === 'copy' ? (await postTo('/dash/copy', new URLSearchParams({ id: c.id }))).m : await postForm('/dash/' + name, { id: c.id, ...more });
      if (name === 'send' && (code === 'sent' || code === 'same')) setAsk({ what: code, card: c });
      else if (code === 'e_nocar') setAsk({ what: 'nocar', card: c });
      else { setAsk(null); setSp({ ...(car ? { car } : {}), ...(code ? { m: code } : {}) }, { replace: true }); }
      reload(true);
    } catch { setFail('Не получилось: сервер не ответил. Попробуйте ещё раз.'); setAsk(null); } finally { setBusy(false); }
  }

  if (error && !data) return <Failed error={error} retry={() => reload()} />;
  if (!data) return <Loading />;
  const now: DashCar = data.cars.find((c) => c.car === data.car) || { car: '', paired: false, seen: null, asked: null, app: null, canDraw: null }, ver = app?.version || '';
  const known = new Set(data.items.map((x) => x.id));
  return (
    <>
      <PageHeader kicker="Приборная панель" title="Приборы" sub="Соберите свои приборы и отправьте их в машину"
        actions={data.cars.length > 1 && (
          <select className="de-pick dash-car" aria-label="Машина" value={data.car} onChange={(e) => setSp({ car: e.target.value }, { replace: true })}>
            {data.cars.map((c) => <option key={c.car} value={c.car}>{c.car}{c.paired ? '' : ' (не привязана)'}</option>)}
          </select>
        )} />
      <div className="mb-6 space-y-2.5 empty:hidden">
        {data.message && <Note tone={data.message.tone === 'warn' ? 'warn' : 'ok'}>{data.message.text}</Note>}
        {fail && <Note tone="warn">{fail}</Note>}
        {data.trouble && <Note tone="warn">{data.trouble}</Note>}
        {!now.paired && <Note title="Машина ещё не привязана">Рисовать можно уже сейчас. Чтобы отправить приборы в машину, привяжите её на странице <Link className="text-primary" to="/cars">«Машины»</Link>.</Note>}
        {now.paired && now.canDraw === false && data.items.length > 0 && <Note tone="warn" title={'Обновите Cat Clusters в машине до ' + data.needApp}>Сейчас там {now.app || 'старая версия'}: свои приборы на ней не показываются. Отправленное подождёт.</Note>}
        {left.map((f) => (
          <Note key={f.key} tone="warn" title={'«' + (String(f.copy.doc.name || '') || 'Без названия') + '»: есть несохранённые правки'}>
            Они остались в этом браузере, {dateTime(f.copy.at)}.{' '}
            <Link className="text-primary" to={known.has(f.copy.id) ? '/dash/' + f.copy.id : f.copy.id ? '/dash/' + f.copy.id : '/dash/new?c=' + encodeURIComponent(nameInKey(f.key))}>Открыть</Link>{' · '}
            <button type="button" className="hover:text-foreground cursor-pointer underline-offset-4 hover:underline" onClick={() => { dropKey(f.key); setLeft((l) => l.filter((x) => x !== f)); }}>Выбросить</button>
          </Note>
        ))}
      </div>

      {data.items.length ? (
        <Section title="Свои" sub={data.leaving ? 'Удалённые уйдут из машины, когда она выйдет на связь' : undefined} className="!mt-0">
          <ul className="dash-cards">{data.items.map((c) => <Own key={c.id} c={c} ver={ver} busy={busy} act={act} ask={(what) => setAsk({ what, card: c })} open={() => go('/dash/' + c.id)} />)}</ul>
          <p className="text-faint mt-6 text-xs">Приборов {data.items.length} из {data.max.all}, в машине помещается {data.max.sent}.</p>
        </Section>
      ) : (
        <Empty title="Своих приборов пока нет">Выберите шаблон ниже. Он откроется в редакторе, и в нём можно менять всё: цвета, шрифты, что показано и где. Сам шаблон останется как был.<span className="mt-2 block lg:hidden">С телефона меняются цвета и слова. Рисовать и двигать нужно на компьютере.</span></Empty>
      )}

      <Section title="Шаблоны" sub={data.items.length ? 'С чего начать новые: откроется копия, шаблон останется как был' : undefined}>
        <ul className="dash-cards">
          {TEMPLATE.map((t) => {
            const doc = t.id === 'blank' ? dash.blank() : templates.find((x) => x.id === t.id);
            if (!doc) return null;
            const to = '/dash/new?t=' + t.id + (data.car && data.cars.length > 1 ? '&car=' + encodeURIComponent(data.car) : '');
            return (
              <li key={t.id}>
                <Link to={to} className="dash-card">
                  <CardPicture name={'t-' + hash(JSON.stringify(doc)) + '-' + ver} doc={doc} alt="" />
                  <span className="dash-name">{t.id === 'blank' ? 'Чистый лист' : doc.name}</span>
                  <span className="dash-about">{t.about}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      {ask?.what === 'delete' && <DeleteDialog open onOpenChange={() => setAsk(null)} name={ask.card.name} inCar={!!ask.card.sent} onYes={() => act('delete', ask.card)} />}
      {ask?.what === 'rename' && <Rename c={ask.card} busy={busy} close={() => setAsk(null)} save={(name) => act('rename', ask.card, { name })} />}
      {(ask?.what === 'sent' || ask?.what === 'same') && <SentDialog open again={ask.what === 'same'} onOpenChange={() => setAsk(null)} name={ask.card.name} car={now} needApp={data.needApp} />}
      <NoCarDialog open={ask?.what === 'nocar'} onOpenChange={() => setAsk(null)} />
    </>
  );
}

function Own({ c, ver, busy, act, ask, open }: { c: Card; ver: string; busy: boolean; act: (n: 'send' | 'copy', c: Card, more?: Record<string, string>) => void; ask: (w: 'delete' | 'rename') => void; open: () => void }) {
  const send = c.ok && (!c.sent || c.edited || c.state === 'refused');
  return (
    <li>
      <Link to={'/dash/' + c.id} className="dash-card">
        <CardPicture name={c.id + '-' + c.n + '-' + ver} id={c.id} thumb={c.thumb} alt="" />
        <span className="dash-name">{c.name}</span>
      </Link>
      <CarWord info={c} />
      {c.text.includes(' · ') && <span className="dash-about">{c.text.split(' · ')[1]}</span>}
      {!c.ok && <span className="dash-about dash-warn">{c.errors === 1 ? 'Одно замечание мешает отправить' : 'Отправить мешают замечания: ' + c.errors}</span>}
      <div className="dash-row">
        <span className="text-faint text-xs">{dateTime(c.at)}</span>
        {send && <Button size="xs" variant="outline" disabled={busy} onClick={() => act('send', c, { n: String(c.n) })}><Send /> Отправить</Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" className="de-tool" aria-label={'Ещё: ' + c.name}><Ellipsis /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={open}><Pencil /> Открыть</DropdownMenuItem>
            <DropdownMenuItem disabled={busy || !c.ok} onSelect={() => act('send', c, { n: String(c.n) })}><Send /> Отправить в машину</DropdownMenuItem>
            <DropdownMenuItem disabled={busy} onSelect={() => act('copy', c)}><Copy /> Сделать копию</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ask('rename')}><PenLine /> Переименовать</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => ask('delete')}><Trash2 /> Удалить</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

function Rename({ c, busy, close, save }: { c: Card; busy: boolean; close: () => void; save: (name: string) => void }) {
  const [name, setName] = useState(c.name), form = useRef<HTMLFormElement>(null), ok = !!name.trim() && name.trim() !== c.name;
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent title="Название приборов" actions={<Button disabled={!ok || busy} onClick={() => form.current?.requestSubmit()}>Сохранить</Button>}>
        <form ref={form} onSubmit={(e) => { e.preventDefault(); if (ok) save(name.trim()); }}>
          <input className="de-line" autoFocus aria-label="Название" maxLength={24} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
        </form>
        <p className="text-faint mt-2 text-xs">До 24 букв. Так они называются и в машине{c.sent ? ', когда вы отправите их снова' : ''}.</p>
      </DialogContent>
    </Dialog>
  );
}
