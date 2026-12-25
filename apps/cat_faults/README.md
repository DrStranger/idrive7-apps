# Ошибки (Faults)

<img src="icon.png" width="72" align="left" alt="The icon of the app: an engine warning lamp">

Читает, что записали блоки машины в свою память ошибок, говорит простыми словами, что это значит, и умеет это сбросить. Отдельная прилага для iDrive 7 (MGU). Интернет и сервер не нужны.

*In English: [below](#in-english).*

## Как прочитать

1. Стой на месте. Включи зажигание: «Старт» без педали тормоза.
2. Открой «Ошибки» в меню приложений. Прочитает сама, это несколько секунд.
3. Нажми на строку, чтобы узнать больше.

| Что написано | Что это значит |
|---|---|
| **есть сейчас** | неисправность есть в эту минуту |
| **была, сейчас нет** | была раньше, блок её помнит |
| **замечена раз** | мелькнула и не подтвердилась |
| **Расшифровки нет** | этого кода мы не знаем. Покажи код мастеру |
| **не ответили 2 блока** | про них ничего не известно: может быть, ошибки там есть |

На ходу прилага не читает. Когда она закрыта, она ничего не отправляет.

## Как сбросить

«Сбросить всё» на первой странице или «Сбросить в этом блоке» на странице ошибки. Потом держи красную кнопку две секунды. С контроллером: выбери её и нажми два раза.

**Сброс не чинит.** Он стирает запись. Если неисправность есть, ошибка вернётся, часто сразу, и прилага это покажет.

Когда лучше не сбрасывать:

- **перед сервисом**: мастеру нужны эти записи;
- **перед техосмотром**: после сброса машине нужно время, чтобы заново проверить выхлоп;
- **если есть действующая ошибка тормозов, подушек или руля**: сначала покажи мастеру.

Сброс сработает, только если машина стоит, зажигание включено, мотор заглушен, список прочитан только что и сохранён, страница открыта. Если что-то не так, вместо кнопки написано, что сделать. Если что-то меняется посередине, прилага останавливается и говорит, что успела.

«Сбросить всё» идёт ко всем блокам сразу, к подушкам и тормозам тоже. Кто не ответил, того спросит отдельно.

После сброса она читает заново и показывает три числа:

- **Стёрто**: блок подтвердил, и в новом списке записи нет;
- **Вернулись сразу**: неисправность есть сейчас;
- **Не сбросилось**: блок отказал или промолчал, и почему.

## Ещё

- **История**: последние 20 чтений и сбросов. Список перед сбросом тоже там.
- **Настройки**: «Показывать и старые» (всё, что блоки помнят), язык, пример с выдуманными ошибками.
- **Свой сервер.** Если стоит Cat Clusters и он связан с твоим сервером, список уходит туда сам, а обратно приходят расшифровки. В нём только коды, состояния, время и типы блоков: без VIN и без места. Сбросить с сервера или с телефона нельзя: такой команды нет.

## Чего мы ещё не знаем

На машине прилага пока не проверена. Какие блоки сбрасываются, а какие откажут, сколько это длится и видят ли друг друга две прилаги, покажет только машина.

---

## In English

Reads what the car's control units have stored in their fault memory, says in plain words what it means, and can clear it. An app of its own for iDrive 7 (MGU). Needs no internet and no server.

**To read:** stand still, switch the ignition on (Start without the brake pedal), open **Faults** in the apps menu. It reads by itself. Press a line to see more. «there now»: the defect is there this minute. «was, not now»: it was there before. «seen once»: not confirmed. «No explanation»: we do not know this code. A unit that did not answer is named, never counted as clean. It does not read while driving, and sends nothing while it is closed.

**To clear:** «Clear everything», or «Clear this unit» on a fault's page; then hold the red button for two seconds (with the controller: choose it and press twice). Clearing does not repair: it erases the entry, and if the defect is there the fault comes back. Better not before a workshop visit (they need the entries), before an inspection (the car needs time to check its exhaust again), or with an active fault of the brakes, airbags or steering.

It clears only while the car stands, the ignition is on, the engine is off, the list was read just now and is saved, and the page is open. If one of these changes half way, it stops and says what was done. Then it reads again and shows what is cleared, what came back at once, and what was not cleared and why.

**What leaves the app**, and nothing else can: reads `19 02 0C` (or `FF`) to every unit, `22 F1 50` once for a unit with entries, `19 06` and `19 04` for the entry you open; for a clear `14 FF FF FF`, and `10 03` / `10 01` to a unit that asks for it. The lists are in `link.js` and `clear.js`, looked at before every request.

**Your own server:** with Cat Clusters paired to it, the list goes there and explanations come back, through two small files in the car's memory (`handoff.js`). Codes, states, times and unit types only. There is no command from outside: nothing on a server or a phone can clear.

**Not yet known:** the app has not been on a car. Which units take the clear, how long it takes and whether the two apps can share a file is for the car to show.

### For developers

`main.js` says which file does what. `node tools/faults_clear_check.js` (the gate and every byte of a clear), `node tools/faults_app_check.js [--png DIR]` (the whole app on a fake car, and its pictures). After a change of `server/lib/fault_table.js` copy it here; the check says so. Licences: [NOTICE](NOTICE).
