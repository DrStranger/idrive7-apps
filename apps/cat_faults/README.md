# Ошибки (Faults)

<img src="icon.png" width="72" align="left" alt="The icon of the app: an engine warning lamp">

Читает, что записали блоки машины в свою память ошибок, говорит простыми словами, что это значит, и умеет это сбросить. Отдельная прилага для iDrive 7 (MGU). Интернет и сервер не нужны.

*In English: [below](#in-english).*

## Как прочитать

1. Стой на месте. Включи зажигание: «Старт» без педали тормоза. Если блоки молчат, нажми его три раза быстро, тоже без тормоза.
2. Открой «Ошибки» в меню приложений. Прочитает сама, это несколько секунд.
3. Нажми на строку, чтобы узнать больше.

| Что написано | Что это значит |
|---|---|
| **есть сейчас** | неисправность есть в эту минуту |
| **была, сейчас нет** | была раньше, блок её помнит |
| **замечена раз** | мелькнула и не подтвердилась |
| **Расшифровки нет** | этого кода мы не знаем. Покажи код мастеру |
| **Предположительно: …** | это догадка. На странице ошибки написано, чья |
| **была при чтении** | список уже старый: машина ехала, прошло пять минут или новый прочитать не вышло. Что сейчас, неизвестно |
| **Не прочитаны: …** | эти блоки не ответили. Может быть, ошибки там есть |
| **Ошибок нет** | ответили все: подушки, двигатель, тормоза, руль и остальные, кого прилага знает по этой машине, и зажигание было включено |
| **Ошибок не было** | то же самое, но список уже старый |
| **Записей не видно** | кто ответил, у того пусто, но часть блоков могла спать |

Блок, который раньше отвечал, а теперь молчит, прилага помнит и называет. Блок, который молчит с самого первого чтения, она знает, только если это подушки, двигатель, тормоза или руль.

На ходу прилага не читает. Когда она закрыта, она ничего не отправляет.

## Как сбросить

«Сбросить всё» на первой странице или «Сбросить в этом блоке» на странице ошибки. Потом держи красную кнопку две секунды, пока она не заполнится, и отпусти: сбросит, когда отпустишь. Передумал: уведи палец с кнопки, не отпуская. С контроллером: выбери её и нажми два раза.

**Сброс не чинит.** Он стирает запись. Если неисправность есть, ошибка вернётся, часто сразу, и прилага это покажет.

Когда лучше не сбрасывать:

- **перед сервисом**: мастеру нужны эти записи;
- **перед техосмотром**: после сброса машине нужно время, чтобы заново проверить выхлоп;
- **если есть действующая ошибка тормозов, подушек или руля**: сначала покажи мастеру.

Сброс сработает, только если машина стоит, зажигание включено, мотор заглушен, страница открыта, а список прочитан только что, целиком с включённым зажиганием, и сохранён. Если что-то не так, вместо кнопки написано, что сделать. Если что-то меняется посередине, прилага останавливается и говорит, что успела.

«Сбросить всё» идёт ко всем блокам сразу, к подушкам и тормозам тоже. Кто не подтвердил, того спросит отдельно. Кого не удалось прочитать, тот сброс тоже получит, а его записи не сохранятся: прилага назовёт таких до сброса и после.

После сброса она читает заново и показывает:

- **Стёрто**: блок подтвердил, и в новом списке записи нет;
- **Вернулось сразу**: запись снова там, и есть ли неисправность сейчас;
- **Не сбросилось**: записи остались, и почему;
- **Не подтверждено**: блок не ответил, осталось ли там что-то, неизвестно.

Редко блок после сброса может остаться в сервисном режиме. Тогда прилага попросит выключить и снова включить зажигание. У прерванного сброса это написано в истории.

## Ещё

- **История**: последние 20 чтений и сбросов. Список перед сбросом тоже там. Если сброс прервался, например пропало питание, это тоже записано.
- **Настройки**: «Показывать и старые» (ещё и то, что блок замечал после прошлого сброса, но уже не считает ошибкой), язык, пример с выдуманными ошибками.
- **Свой сервер.** Если стоит Cat Clusters и он связан с твоим сервером, список уходит туда сам, а обратно приходят расшифровки. В нём только коды, состояния, время и типы блоков: без VIN и без места. Сбросить с сервера или с телефона нельзя: такой команды нет.

## Чего мы ещё не знаем

На машине прилага пока не проверена. Какие блоки сбрасываются, а какие откажут, сколько это длится, хватает ли одного нажатия «Старт» или нужно три, и видят ли друг друга две прилаги, покажет только машина.

---

## In English

Reads what the car's control units have stored in their fault memory, says in plain words what it means, and can clear it. An app of its own for iDrive 7 (MGU). Needs no internet and no server.

**To read:** stand still, switch the ignition on (Start without the brake pedal; if the units stay silent, press it three times quickly, again without the brake), open **Faults** in the apps menu. It reads by itself. Press a line to see more. «there now»: the defect is there this minute. «was, not now»: it was there before. «seen once»: not confirmed. «there at the read», «There were none»: the list is of before (the car has driven, five minutes are over, or a new one could not be read), and what is there now is not known. «No explanation»: we do not know this code. «Probably: …»: a guess, and the fault's page says whose. A unit that did not answer is named, never counted as clean, and «No faults» needs all of them that the app knows of, the airbags, the engine, the brakes and the steering in every car, with the ignition on. (Another unit that has never answered this app is not known to it.) Explanations that come from your server are in Russian only. It does not read while driving, and sends nothing while it is closed.

**To clear:** «Clear everything», or «Clear this unit» on a fault's page; then hold the red button for two seconds, until it is full, and let go: it clears when you let go (changed your mind: slide the finger off the button). With the controller: choose it and press twice. Clearing does not repair: it erases the entry, and if the defect is there the fault comes back. Better not before a workshop visit (they need the entries), before an inspection (the car needs time to check its exhaust again), or with an active fault of the brakes, airbags or steering.

It clears only while the car stands, the ignition is on, the engine is off, the page is open, and the list was read just now, all of it with the ignition on, and is saved. If one of these changes half way, it stops and says what was done. «Clear everything» also reaches units that could not be read, and their entries are not saved: they are named before and after. Then it reads again and shows what is cleared, what came back at once (and whether the defect is there now), what was not cleared and why, and what nobody confirmed.

**What leaves the app**, and nothing else can: reads `19 02 0C` (or `FF`) to every unit, `22 F1 50` once for a unit with entries, `19 06` and `19 04` for the entry you open; for a clear `14 FF FF FF`, and `10 03` / `10 01` to a unit that asks for it. The lists are in `link.js` and `clear.js`, looked at before every request. `10 01` (back to the normal session) goes to every unit that `10 03` went to, whatever has changed since.

**Your own server:** with Cat Clusters paired to it, the list goes there and explanations come back, through two small files in the car's memory (`handoff.js`). Codes, states, times and unit types only. There is no command from outside: nothing on a server or a phone can clear.

**Not yet known:** the app has not been on a car. Which units take the clear, how long it takes, whether one press of Start is enough or three are needed, and whether the two apps can share a file is for the car to show.

### For developers

`main.js` says which file does what. `node tools/faults_clear_check.js` (the gate and every byte of a clear), `node tools/faults_app_check.js [--png DIR]` (the whole app on a fake car, and its pictures). After a change of `server/lib/fault_table.js` copy it here; the check says so. Licences: [NOTICE](NOTICE).
