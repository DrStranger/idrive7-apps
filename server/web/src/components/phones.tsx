import { useEffect, useState } from 'react';
import { Link2Off, Smartphone } from 'lucide-react';
import { postForm, useData } from '@/lib/api';
import type { Phones } from '@/lib/types';
import { dateTime } from '@/lib/format';
import { Note, Section } from '@/components/common';
import { Code } from '@/components/viz';
import { Button } from '@/components/ui/button';

/** «Телефоны» on «Машины»: a one-time code for the phone app, and the phones that are in (server/APP.md). */
export function PhonesSection() {
  const [m, setM] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [end, setEnd] = useState(0);
  const first = useData<Phones>('/ui/api/phones' + (m ? '?m=' + encodeURIComponent(m) : ''));
  const waiting = !!first.data?.code;
  // while a code is shown: look every 4 s whether the phone has come
  const live = useData<Phones>(waiting ? '/ui/api/phones' : null, 4000);
  const d = (waiting && live.data) || first.data;
  const left = d?.code ? Math.max(0, end - now) : 0;

  useEffect(() => {
    setEnd(d?.left ? Date.now() + d.left : 0);
    setNow(Date.now());
  }, [d]);
  useEffect(() => {
    if (!end) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [end]);

  async function act(path: string, fields?: Record<string, string>) {
    setBusy(true);
    setFail(false);
    try {
      setM(await postForm(path, fields));
      first.reload(true);
      live.reload(true);
    } catch {
      setFail(true);
    } finally {
      setBusy(false);
      setAsk(null);
    }
  }

  if (!d) return null;
  return (
    <Section title="Телефоны">
      <div className="mb-5 space-y-2.5 empty:hidden">
        {first.data?.message && !(waiting && !d.code) && <Note tone={first.data.unread ? 'warn' : 'ok'}>{first.data.message}</Note>}
        {waiting && !d.code && left <= 0 && <Note tone="ok">Код больше не действует: телефон подключился или прошло 10 минут.</Note>}
        {fail && <Note tone="warn">Не получилось: сервер не принял запрос. Обновите страницу и попробуйте ещё раз.</Note>}
      </div>
      {d.code ? (
        <div className="border-primary mb-8 border-l-2 pl-5">
          <div className="label mb-3">Код для приложения</div>
          <Code code={d.code.replace('-', '')} group={4} />
          <p className="text-muted-foreground mt-4 max-w-md text-sm">
            {d.link ? 'Открыли эту страницу на самом айфоне — нажмите кнопку. С компьютера — наберите код в приложении.' : 'Наберите в приложении адрес этого сервера и код.'} Осталось {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {d.link && (
              <Button asChild>
                <a href={d.link}>
                  <Smartphone /> Открыть в приложении
                </a>
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => act('/phones/close')}>
              <Link2Off /> Отменить
            </Button>
          </div>
        </div>
      ) : (
        <div className="mb-6">
          <p className="text-muted-foreground mb-4 max-w-md text-sm">Приложение для айфона входит по одноразовому коду, пароль ему не нужен.</p>
          <Button variant="outline" disabled={busy || d.unread} onClick={() => act('/phones/open')}>
            <Smartphone /> Подключить телефон
          </Button>
        </div>
      )}
      {d.phones.length > 0 && (
        <ul className="divide-y border-y">
          {d.phones.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5">
              <div className="min-w-0">
                <div className="truncate">{p.name}</div>
                <div className="text-muted-foreground mt-0.5 text-[13px]">
                  Был на связи {p.used ? dateTime(p.used) : '—'}, подключён {dateTime(p.added)}
                  {p.app && ', версия ' + p.app}
                </div>
              </div>
              {ask === p.id ? (
                <span className="inline-flex items-center gap-1.5">
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => act('/phones/revoke', { id: p.id })}>
                    Отключить
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setAsk(null)}>
                    Отмена
                  </Button>
                </span>
              ) : (
                <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setAsk(p.id)}>
                  Отключить
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
