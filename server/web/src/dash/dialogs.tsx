// The words over the page: sent and what to do in the car, delete, the versions sent before.
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { getJson, useData } from '@/lib/api';
import { bytes, dateTime } from '@/lib/format';
import type { DashCar, DashOne } from './api';
import type { Doc } from './edit/doc';

/** What to do in the car. `car.canDraw` false: the app there is too old for these. */
export function Steps({ name, car, needApp }: { name: string; car: DashCar; needApp: string }) {
  return (
    <ol className="dash-steps">
      {car.canDraw === false && <li>Обновите Cat Clusters в машине до {needApp}: на той версии, что там сейчас{car.app ? ' (' + car.app + ')' : ''}, свои приборы не показываются.</li>}
      <li>Включите зажигание. Когда у машины есть интернет, приборы загрузятся сами, обычно за пару минут.</li>
      <li>Откройте Cat Clusters, нажмите на картинку приборов и перейдите в «Свои».</li>
      <li>На стоящей машине, в P, выберите «{name}». Приборы включатся на пробу на 60 секунд.</li>
      <li>Нравится — нажмите «Оставить» или просто подождите: через 60 секунд они останутся сами. Не нравится — нажмите «Вернуть». Если что-то сломается, прежние вернутся сами.</li>
    </ol>
  );
}

export function SentDialog({ open, onOpenChange, name, car, needApp, again }: { open: boolean; onOpenChange: (v: boolean) => void; name: string; car: DashCar; needApp: string; again?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={again ? 'Эти приборы уже отправлены' : 'Отправлено. Что сделать в машине'} actions={<Button onClick={() => onOpenChange(false)}>Понятно</Button>}>
        <Steps name={name} car={car} needApp={needApp} />
        <p className="text-muted-foreground mt-4 text-xs">Когда машина их заберёт, здесь появится «В машине». Править можно и дальше: машина увидит правки, когда вы отправите их снова.</p>
      </DialogContent>
    </Dialog>
  );
}
export function NoCarDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Сначала привяжите машину" actions={<Button asChild><Link to="/cars">Открыть «Машины»</Link></Button>}>
        Приборы сохранены и никуда не денутся. Привяжите машину на странице «Машины», вернитесь сюда и нажмите «Отправить в машину».
      </DialogContent>
    </Dialog>
  );
}
export function DeleteDialog({ open, onOpenChange, name, inCar, onYes }: { open: boolean; onOpenChange: (v: boolean) => void; name: string; inCar: boolean; onYes: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={'Удалить «' + name + '»?'} actions={<><Button variant="outline" onClick={() => onOpenChange(false)}>Оставить</Button><Button variant="destructive" onClick={onYes}>Удалить</Button></>}>
        Вернуть их будет нельзя.{inCar ? ' Из машины они уйдут, когда она в следующий раз выйдет на связь. Если они сейчас на приборах, машина вернёт готовую тему.' : ''}
      </DialogContent>
    </Dialog>
  );
}

export function VersionsDialog({ open, onOpenChange, id, onTake }: { open: boolean; onOpenChange: (v: boolean) => void; id: string; onTake: (d: Doc, rev: number) => void }) {
  const { data, error } = useData<DashOne>(open ? '/ui/api/dash/' + id : null), [busy, setBusy] = useState(0), [bad, setBad] = useState(false);
  const all = data ? [...(data.sent ? [{ ...data.sent, now: true }] : []), ...data.versions.filter((v) => v.rev !== data.sent?.rev).map((v) => ({ ...v, now: false }))] : [];
  const take = async (rev: number) => {
    setBusy(rev); setBad(false);
    try { const d = (await getJson<DashOne>('/ui/api/dash/' + id + '?rev=' + rev)).doc; onTake(d, rev); onOpenChange(false); } catch { setBad(true); } finally { setBusy(0); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Отправленные раньше">
        <p className="text-muted-foreground">Любую можно вернуть в редактор. В машину она попадёт, когда вы её отправите.</p>
        {error || bad ? <p className="text-warn mt-3">Не получилось загрузить. Попробуйте ещё раз.</p> : null}
        {data && !all.length ? <p className="mt-3">Пока ничего не отправляли.</p> : null}
        <ul className="dash-versions">
          {all.map((v) => (
            <li key={v.rev}><span className="fig">{v.rev}</span><span>{dateTime(v.at)}{v.now ? ' · отправлена последней' : ''}</span><span className="text-faint">{bytes(v.bytes)}</span>
              <Button variant="outline" size="xs" disabled={!!busy} onClick={() => take(v.rev)}>Вернуть</Button></li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
