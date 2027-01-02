import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { postForm, useData } from '@/lib/api';
import type { Logins } from '@/lib/types';
import { dateTime } from '@/lib/format';
import { Note, Section } from '@/components/common';
import { Button } from '@/components/ui/button';

/** «Входы на сайт» on «Машины»: which browsers are logged in, and one button that ends all the others. */
export function LoginsSection() {
  const [m, setM] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);
  const { data, reload } = useData<Logins>('/ui/api/logins' + (m ? '?m=' + encodeURIComponent(m) : ''));

  async function others() {
    setBusy(true);
    setFail(false);
    try {
      setM(await postForm('/logins/others'));
      reload(true);
    } catch {
      setFail(true);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return null;
  return (
    <Section title="Входы на сайт">
      <div className="mb-5 space-y-2.5 empty:hidden">
        {data.message && <Note tone={m === 'others' ? 'ok' : 'warn'}>{data.message}</Note>}
        {fail && <Note tone="warn">Не получилось: сервер не принял запрос. Обновите страницу и попробуйте ещё раз.</Note>}
      </div>
      <p className="text-muted-foreground mb-4 max-w-md text-sm">Незнакомое устройство? Закройте остальные входы и смените пароль на сервере (README, раздел «Пароль»).</p>
      <ul className="divide-y border-y">
        {data.logins.map((l, i) => (
          <li key={l.created + '-' + i} className="py-3.5">
            <div className="truncate">
              {l.ua === 'unknown' ? 'Неизвестное устройство' : l.ua}
              {l.me && <span className="text-muted-foreground">, это вы</span>}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px]">
              Был на сайте {dateTime(l.seen)}, вошёл {dateTime(l.created)}
            </div>
          </li>
        ))}
      </ul>
      {data.logins.length > 1 && (
        <Button variant="outline" className="mt-5" disabled={busy} onClick={others}>
          <LogOut /> Закрыть остальные
        </Button>
      )}
    </Section>
  );
}
