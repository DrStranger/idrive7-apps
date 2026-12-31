import { useEffect, useRef, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import { csrfToken, HttpError, post, useData } from '@/lib/api';
import { bytes, num, plural } from '@/lib/format';
import type { Keep, Unread } from '@/lib/types';
import { useApp } from '@/components/app-shell';
import { EraseButton } from '@/components/erase';
import { Counting, Failed, Figure, Loading, Note, PageHeader, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { TextField } from '@/components/ui/field';

type Answer = { ok?: boolean; text?: string; unread?: number; n?: { trips: number; papers: number }; keys?: { cars: number; phones: number }; settings?: { tz: string; currency: string } | null; here?: { tz: string; currency: string } };

/** The files that go into the archive's folder unread/, each by what it holds and with the reason. */
function UnreadNote({ u, className }: { u: Unread; className?: string }) {
  return (
    <Note tone="warn" className={className}>
      Есть файлы, которые не сможет прочитать ни этот сервер, ни новый: {num(u.n)}. Они попадут в архив как есть, отдельно от остального: новый сервер сохранит их, но не откроет.
      <ul className="mt-2 space-y-1">
        {u.list.slice(0, 10).map((x) => (
          <li key={x.path}>
            <span className="break-words text-white">{x.name}</span>: {x.text}
          </li>
        ))}
      </ul>
      {u.list.length > 10 && 'И другие.'}
    </Note>
  );
}

/** The archive as the body, with how much of it has gone (fetch cannot say). */
function send(file: File, keys: boolean, token: string | null, on: (part: number) => void): Promise<Answer> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/data/import' + (keys ? '?keys=1' : ''));
    x.setRequestHeader('content-type', 'application/x-tar');
    if (token) x.setRequestHeader('x-csrf-token', token);
    x.upload.onprogress = (e) => e.lengthComputable && on(e.loaded / e.total);
    x.onload = () => {
      try {
        resolve(JSON.parse(x.responseText) as Answer);
      } catch {
        resolve({ text: x.status === 413 ? 'Такой большой файл не пропускает программа, которая стоит перед сервером (Caddy или другая). Что в ней изменить, написано в README сервера, в разделе «Переезд».' : 'Сервер ответил непонятно (' + x.status + ').' });
      }
    };
    x.onerror = () => resolve({ text: 'Связь прервалась. Если сервер ничего не показывает, ничего и не изменилось: попробуйте ещё раз.' });
    x.send(file);
  });
}

function Bring({ d, onDone }: { d: Keep; onDone: () => void }) {
  const pick = useRef<HTMLInputElement>(null);
  const [keys, setKeys] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [a, setA] = useState<Answer | null>(null);
  async function go(file: File | undefined) {
    if (!file) return;
    setA(null);
    setPart(0);
    const r = await send(file, keys, await csrfToken(true), setPart);
    setPart(null);
    setA(r);
    if (r.ok) onDone();
  }
  const other = a?.ok && a.settings && a.here && (a.settings.tz !== a.here.tz || a.settings.currency !== a.here.currency) ? a.settings : null;
  return (
    <Section title="Загрузить архив">
      {!d.empty ? (
        !a?.ok && <p className="text-muted-foreground max-w-2xl text-sm">Архив загружается только на пустой сервер. Здесь уже есть: {d.why.join(', ')}.</p>
      ) : (
        <>
          <p className="text-muted-foreground max-w-2xl text-sm">Этот сервер пуст: сюда можно перенести всё с другого. Сначала проверяется весь архив, и только потом что-то появляется. Свободно {bytes(d.room)}.</p>
          <label className="mt-4 flex max-w-2xl items-start gap-3 text-sm">
            <input type="checkbox" className="accent-primary mt-1" checked={keys} disabled={part !== null} onChange={(e) => setKeys(e.target.checked)} />
            <span>Взять из архива и ключи машин и телефонов, если они там есть. Тогда их не нужно подключать заново, когда этот сервер встанет на прежний адрес.</span>
          </label>
          <input ref={pick} type="file" accept=".tar,application/x-tar" hidden onChange={(e) => { void go(e.target.files?.[0]); e.target.value = ''; }} />
          <Button className="mt-5" disabled={part !== null} onClick={() => pick.current?.click()}>
            <Upload /> {part === null ? 'Выбрать архив' : part < 1 ? 'Загружаю: ' + Math.floor(part * 100) + ' %' : 'Проверяю…'}
          </Button>
        </>
      )}
      <div className="mt-4 max-w-2xl space-y-2.5 empty:hidden">
        {a?.ok && a.n && <Note tone="ok">Готово: {num(a.n.trips)} {plural(a.n.trips, 'поездка', 'поездки', 'поездок')}, {num(a.n.papers)} {plural(a.n.papers, 'документ', 'документа', 'документов')}. Отчёты и рекорды сервер посчитает заново: сколько поездок осталось, видно на этой странице.</Note>}
        {a?.ok && !!a.unread && <Note tone="warn">{num(a.unread)} {plural(a.unread, 'файл из архива сервер не может прочитать. Он сохранён', 'файла из архива сервер не может прочитать. Они сохранены', 'файлов из архива сервер не может прочитать. Они сохранены')} отдельно и попадут в следующий архив.</Note>}
        {a?.ok && !a.keys?.cars && <Note>Машину и телефон подключите заново на странице «Машины».</Note>}
        {other && <Note tone="warn">На прежнем сервере были другие настройки: часовой пояс {other.tz}, валюта {other.currency}. Как вернуть их: README, раздел «Мои настройки после переезда».</Note>}
        {a && !a.ok && <Note tone="warn">{a.text || 'Не получилось. Ничего не изменилось.'}</Note>}
      </div>
    </Section>
  );
}

/** «Скачать всё»: the password again, as before a deletion; the server then names where the archive is, for one download. */
function Take({ keys, known, onStart }: { keys: boolean; known: Unread; onStart: () => void }) {
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  // files that the page had not named yet: he sees them before the download, not after it
  const [news, setNews] = useState<{ u: Unread; path: string } | null>(null);
  const ready = pass.length > 0 && !busy;
  const show = (v: boolean) => {
    if (busy) return;
    setOpen(v);
    setPass('');
    setFail(null);
    setNews(null);
  };
  const begin = (path: string) => {
    setOpen(false);
    setNews(null);
    // (a download: the page stays where it is)
    window.location.assign(path);
    onStart();
  };
  async function go() {
    setBusy(true);
    setFail(null);
    try {
      const r = await post('/ui/api/keep/export', JSON.stringify({ pass, keys }));
      const a = (await r.json().catch(() => null)) as { ok?: boolean; text?: string; path?: string; unread?: Unread } | null;
      if (r.ok && a?.ok && a.path) {
        const path = a.path, u = a.unread;
        if (u && u.n > 0 && (u.n !== known.n || u.list.some((x) => !known.list.some((y) => y.path === x.path)))) setNews({ u, path });
        else begin(path);
      } else setFail(a?.text || 'Сервер не принял запрос. Обновите страницу и попробуйте ещё раз.');
    } catch (e) {
      if (!(e instanceof HttpError)) setFail('Нет ответа от сервера. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
      setPass('');
    }
  }
  return (
    <>
      <Button className="mt-5" onClick={() => show(true)}>
        <Download /> Скачать всё
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent
          title="Скачать всё?"
          actions={
            news ? (
              <Button onClick={() => begin(news.path)}>Всё равно скачать</Button>
            ) : (
              <Button disabled={!ready} onClick={() => void go()}>
                {busy ? 'Проверяю…' : 'Скачать'}
              </Button>
            )
          }
        >
          {news && <UnreadNote u={news.u} className="mb-4" />}
          {!news && <p className="text-muted-foreground text-sm">В архиве все ваши поездки и документы, поэтому сервер ещё раз спрашивает пароль.</p>}
          {!news && <form className="mt-5" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
            <TextField label="Пароль от сайта" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            <button type="submit" hidden />
          </form>}
          {fail && <Note tone="warn" className="mt-4">{fail}</Note>}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One copy of a broken file, with its day; «Удалить» asks once more, by its name. */
function Copy({ x, onDone }: { x: Keep['copies'][number]; onDone: () => void }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setFail(null);
    try {
      const r = await post('/ui/api/keep/copy', JSON.stringify({ path: x.path }));
      const a = (await r.json().catch(() => null)) as { ok?: boolean; text?: string } | null;
      if ((r.ok && a?.ok) || r.status === 404) onDone();
      else setFail(a?.text || 'Не получилось удалить. Обновите страницу и попробуйте ещё раз.');
    } catch (e) {
      if (!(e instanceof HttpError)) setFail('Нет ответа от сервера. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="border-hair border-b py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-0 break-words text-white first-letter:uppercase">{x.name}</span>
        <span className="text-faint">отложен {x.day}</span>
        {!ask && (
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive ml-auto" onClick={() => setAsk(true)}>
            <Trash2 /> Удалить
          </Button>
        )}
      </div>
      {ask && (
        <div role="group" aria-label="Удалить копию" className="border-destructive mt-2 border-l-2 pl-3.5">
          <p>Удалить повреждённую копию «{x.name}» от {x.day}? Если в ней было то, чего больше нигде нет, оно пропадёт. Вернуть будет нельзя.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void go()}>
              Удалить копию
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} autoFocus onClick={() => setAsk(false)}>
              Отмена
            </Button>
          </div>
        </div>
      )}
      {fail && <Note tone="warn" className="mt-2">{fail}</Note>}
    </li>
  );
}

export default function DataPage() {
  const { data: d, error, reload } = useData<Keep>('/ui/api/keep');
  const { refreshApp } = useApp();
  const [keys, setKeys] = useState(false);
  const [gone, setGone] = useState(false);
  // what the server said when the download began. The browser does not tell the page that one broke off: the server does, once it is over
  const [taking, setTaking] = useState<Keep | null>(null);
  useEffect(() => {
    if (!taking) return;
    if (d !== taking && d?.busy !== 'out') return setTaking(null);
    const t = setTimeout(() => reload(true), 10000);
    return () => clearTimeout(t);
  }, [taking, d, reload]);
  // the server is still looking through the files: ask again until it has seen all of them
  useEffect(() => {
    if (!d?.unread.checking) return;
    const t = setTimeout(() => reload(true), 3000);
    return () => clearTimeout(t);
  }, [d, reload]);
  const again = () => {
    reload(true);
    refreshApp();
  };
  if (error && !d) return <Failed error={error} retry={() => reload()} />;
  if (!d) return <Loading rows={3} />;
  const on = [d.connected.telegram && 'Telegram', d.connected.bmw && 'BMW'].filter(Boolean).join(' и ');
  return (
    <>
      <PageHeader kicker="Гараж" title="Данные" sub="Забрать всё с собой, перенести на другой сервер или удалить" />
      {d.last?.undone && <Note tone="warn" className="mb-6 max-w-2xl">Последний архив не подошёл: с ним сервер не смог запуститься. Всё, что из него пришло, убрано. Можно загрузить другой архив.</Note>}
      {d.last && d.last.n > 0 && (
        <Note tone="warn" className="mb-6 max-w-2xl">
          Удалилось не всё: {num(d.last.n)} {plural(d.last.n, 'файл или папку', 'файла или папки', 'файлов или папок')} сервер не смог убрать или изменить. Обычно у него нет прав на эти файлы. Как исправить: README, раздел «Нет доступа к файлам». После этого удалите ещё раз. Осталось: {d.names.left.slice(0, 10).join(', ')}{d.names.left.length > 10 || d.last.n > d.last.left.length ? ' и другое' : ''}.
        </Note>
      )}
      <Counting n={d.counting} className="mb-6 max-w-2xl" />
      {gone && !d.last && <Note tone="ok" className="mb-6">Удалено. Сервер работает и готов подключить машину заново.</Note>}
      <div className="grid grid-cols-2 gap-6 border-y py-8 sm:grid-cols-4">
        <Figure label="Поездки">{num(d.n.trips)}</Figure>
        <Figure label="Документы">{num(d.n.papers)}</Figure>
        <Figure label="Машины">{num(d.cars.length)}</Figure>
        <Figure label="Место">{bytes(d.bytes)}</Figure>
      </div>

      <Section title="Скачать всё">
        <p className="text-muted-foreground max-w-2xl text-sm">
          Один архив: поездки, журналы, документы с фотографиями (и те, что не удалось прочитать), карточка и отметки машины, колёса, цены, ошибки, ваши камеры и отметки, приборы, файлы RaceBox. В нём нет купленных баз камер, текстов BMW, паролей и ключей доступа к Telegram, BMW и Claude. Нет и объяснений ошибок от Claude: новый сервер спросит о них заново.
        </p>
        <p className="text-muted-foreground mt-3 max-w-2xl text-sm">Внутри все места, где вы были. Архив не зашифрован: храните его как личный документ.</p>
        <label className="mt-4 flex max-w-2xl items-start gap-3 text-sm">
          <input type="checkbox" className="accent-primary mt-1" checked={keys} onChange={(e) => setKeys(e.target.checked)} />
          <span>Взять с собой подключения машин и телефонов. Нужно только для переезда: тогда их не придётся подключать к новому серверу заново. Войти на сайт или отправить поездку с помощью этого архива нельзя.</span>
        </label>
        {d.unknown.length > 0 && <Note tone="warn" className="mt-4 max-w-2xl">Этих файлов сервер не знает, в архив они не попадут: {d.names.unknown.slice(0, 10).join(', ')}{d.names.unknown.length > 10 ? ' и другие' : ''}.</Note>}
        {d.waiting > 0 && <Note tone="warn" className="mt-4 max-w-2xl">Ещё не прочитано и в архив не попадёт: {num(d.waiting)} {plural(d.waiting, 'документ или сообщение', 'документа или сообщения', 'документов или сообщений')} из приложения и Telegram. Подождите, пока они появятся в «Документах», и скачайте после этого.</Note>}
        {d.copies.some((x) => x.out) && <Note tone="warn" className="mt-4 max-w-2xl">Повреждённые копии, которые сервер отложил, в архив не попадут. Они перечислены ниже.</Note>}
        {d.unread.text && <Note tone="warn" className="mt-4 max-w-2xl">{d.unread.text}</Note>}
        {d.unread.n > 0 && <UnreadNote u={d.unread} className="mt-4 max-w-2xl" />}
        {d.unread.cut.n > 0 && <Note tone="warn" className="mt-4 max-w-2xl">Записи, которые обрываются на середине: {d.unread.cut.names.slice(0, 10).join(', ')}{d.unread.cut.names.length > 10 ? ' и другие' : ''}. Они попадут в архив как есть, но прочитать из них можно не всё. Если у вас есть копия получше, верните её на сервер до скачивания.</Note>}
        {d.unread.checking && <p className="text-muted-foreground mt-4 max-w-2xl text-sm">Проверяю, все ли файлы сможет прочитать новый сервер…</p>}
        {d.kept.length > 0 && <Note className="mt-4 max-w-2xl">Эти файлы пришли с прежнего сервера повреждёнными или слишком большими. Сервер хранит их отдельно, не открывает и положит в архив как есть: {d.names.kept.slice(0, 10).join(', ')}{d.names.kept.length > 10 ? ' и другие' : ''}.</Note>}
        {d.broke && <Note tone="warn" className="mt-4 max-w-2xl">Последнее скачивание оборвалось. {d.broke.text}</Note>}
        <Take keys={keys} known={d.unread} onStart={() => setTaking(d)} />
        <p className="text-faint mt-3 max-w-2xl text-xs">Если загрузка оборвалась, скачайте архив ещё раз: неполный другой сервер не примет. Целый ли архив, он проверит сам.</p>
      </Section>

      {d.copies.length > 0 && (
        <Section title="Отложенные копии">
          <p className="text-muted-foreground max-w-2xl text-sm">Эти файлы однажды оказались повреждены. Сервер начал их заново, а повреждённые оставил: в них может быть то, чего больше нигде нет, и то, что вы уже удалили. Сами они не исчезнут. Как достать из них данные: README, раздел «Повреждённый файл».</p>
          <ul className="mt-4 max-w-2xl">
            {d.copies.map((x) => (
              <Copy key={x.path} x={x} onDone={again} />
            ))}
          </ul>
        </Section>
      )}

      <Section title="Что сервер хранит">
        <p className="text-muted-foreground max-w-2xl text-sm">Ваши поездки, документы, отметки и записи сервер сам не удаляет: ни по сроку, ни по числу.{d.older.length > 0 ? ' Самые старые строки длинных списков он убирает в архив, и страницы их не считают. В «Скачать всё» они входят: ' + d.older.slice(0, 10).join('; ') + (d.older.length > 10 ? ' и другие' : '') + '.' : ''}</p>
        <p className="text-muted-foreground mt-3 max-w-2xl text-sm">Журналы программ из машины служебные: для них есть {num(d.logs.mb)} МБ и {num(d.logs.n)} {plural(d.logs.n, 'файл', 'файла', 'файлов')} на машину. Когда это место занято, уходят самые старые журналы.</p>
      </Section>

      <Bring d={d} onDone={() => { setGone(false); again(); }} />

      <Section title="Удалить всё">
        <p className="text-muted-foreground max-w-2xl text-sm">Все поездки, документы и машины сразу. Одну поездку можно удалить на её странице, одну машину на странице «Машины». Сначала скачайте архив, если данные ещё нужны.</p>
        <div className="mt-4">
          <EraseButton
            target={{ what: 'all' }}
            size="default"
            label="Удалить всё"
            title="Удалить все данные?"
            gone={<>поездки ({num(d.n.trips)}), журналы, отчёты, документы с фотографиями ({num(d.n.papers)}), и непрочитанные тоже, карточки и отметки машин, цены, ошибки, приборы, файлы RaceBox, ваши камеры и отметки, картинки карты, ключи машин ({num(d.cars.reduce((s, c) => s + c.keys, 0))}) и телефонов ({num(d.phones)}).</>}
            stays={<>вход на сайт, купленные базы камер, тексты BMW{on ? <>, подключение {on} (отключается своей кнопкой)</> : null} и счёт расходов на Claude за месяц.</>}
            onDone={() => { setGone(true); again(); }}
          />
        </div>
      </Section>
    </>
  );
}
