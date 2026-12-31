import { useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { HttpError, post } from '@/lib/api';
import { Note } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { TextField } from '@/components/ui/field';

type What = { what: 'all' } | { what: 'car'; car: string } | { what: 'trip'; car: string; trip: string };
const WORD = 'УДАЛИТЬ';

/** What is out of the server's reach whatever he deletes here (server/KEEP.md). */
const REST = {
  trip: 'Останется то, что уже ушло с сервера: сообщение в Telegram, скачанные файлы и архивы. Поездка может упоминаться в журналах машины: они удаляются вместе с машиной. Если поездка ещё лежит в машине неотправленной, машина может прислать её снова.',
  car: 'Останется то, что уже ушло с сервера: сообщения в Telegram, скачанные файлы и архивы, записи в самой машине. Ключ машины перестанет работать. Если ключ этой машины записан в настройках сервера (строка RECV_TOKENS в файле .env), уберите его оттуда сами. Отложенные списки документов, которые сервер не может прочитать, тоже останутся: он не знает, какой машины они.',
  all: 'Останется то, до чего сервер не дотянется: скачанные архивы и резервные копии, сообщения в Telegram, записи в машине и телефоне, ключи, которые вы сами записали в настройки сервера (файл .env).',
};

/** «Удалить ...»: what goes and what stays, then the password and the word; the server asks for both. */
export function EraseButton({ target, label, title, gone, stays, onDone, size = 'sm' }: { target: What; label: string; title: string; gone: ReactNode; stays?: ReactNode; onDone: (left: string[]) => void; size?: 'sm' | 'default' }) {
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const ready = pass.length > 0 && word.trim().toUpperCase() === WORD && !busy;
  const show = (v: boolean) => {
    if (busy) return;
    setOpen(v);
    setPass('');
    setWord('');
    setFail(null);
  };
  async function go() {
    setBusy(true);
    setFail(null);
    try {
      const r = await post('/ui/api/keep/delete', JSON.stringify({ ...target, pass, word }));
      const a = (await r.json().catch(() => null)) as { ok?: boolean; text?: string; left?: string[] } | null;
      if (r.ok && a?.ok) {
        setOpen(false);
        onDone(a.left ?? []);
      } else setFail(a?.text || 'Сервер не принял запрос. Обновите страницу и попробуйте ещё раз.');
    } catch (e) {
      if (!(e instanceof HttpError)) setFail('Нет ответа от сервера. Обновите страницу: возможно, он уже всё удалил.');
    } finally {
      setBusy(false);
      setPass('');
    }
  }
  return (
    <>
      <Button variant="ghost" size={size} className="text-destructive hover:text-destructive" onClick={() => show(true)}>
        <Trash2 /> {label}
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent
          title={title}
          actions={
            <Button variant="destructive" disabled={!ready} onClick={() => void go()}>
              {busy ? 'Удаляю…' : 'Удалить навсегда'}
            </Button>
          }
        >
          <div className="text-muted-foreground space-y-3 text-sm">
            <p><b className="text-white">Удалится:</b> {gone}</p>
            {stays && <p><b className="text-white">Останется на сервере:</b> {stays}</p>}
            <p>{REST[target.what]}</p>
            <p>Вернуть удалённое можно только из архива, который вы скачали раньше.</p>
          </div>
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
            <TextField label="Пароль от сайта" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            <TextField label={'Наберите слово ' + WORD} autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
            <button type="submit" hidden />
          </form>
          {fail && <Note tone="warn" className="mt-4">{fail}</Note>}
        </DialogContent>
      </Dialog>
    </>
  );
}
