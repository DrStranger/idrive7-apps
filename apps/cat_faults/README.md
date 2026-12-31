# Ошибки (Faults)

<img src="icon.png" width="72" align="left" alt="The icon of the app: an engine warning lamp">

Читает, что записали блоки машины в свою память ошибок, говорит простыми словами, что из этого есть сейчас и что делать, и умеет стереть записи. Отдельная прилага для iDrive 7 (MGU). Интернет и сервер не нужны.

*In English: [below](#in-english).*

## Что видно

1. Стойте на месте. Включите зажигание: «Старт» без педали тормоза. Не помогло: нажмите его три раза быстро, тоже без тормоза. Если открыть «Ошибки» раньше, страница подождёт и проверит сама, когда зажигание включится.
2. Откройте «Ошибки» в меню приложений. Проверит сама, это несколько секунд.
3. Сверху один ответ: «Сейчас неисправностей нет» или «Есть 2 неисправности сейчас». Под ним одной строкой, что делать и когда остановиться: красная лампа на приборах важнее любого кода. Ниже каждая неисправность одной фразой. Нажмите на неё, чтобы узнать больше.

То, что было раньше, а сейчас нет, спрятано в одну строку: «Было раньше: 14, сейчас нет». Нажмите, и она откроется. Если записей о потере связи три или больше, они стоят отдельной строкой, «3 блока теряли связь»: так бывает после перезапуска приборов или разряженного аккумулятора. Туда попадает только то, о чём это точно известно. Неисправность, которая есть сейчас, никогда не прячется. Запись, по которой блок просит зажечь лампу на приборах, тоже.

Коды, адреса блоков и их числа лежат за кнопкой **«Для мастера»**: на странице неисправности, в истории и в «Ещё», где весь список с кодами.

| Что написано | Что это значит |
|---|---|
| **Сейчас неисправностей нет** | ответили все: подушки, двигатель, тормоза, руль и остальные, кого прилага знает по этой машине, зажигание было включено, лампу никто не просит, а всё записанное блоки уже проверили заново |
| **Сейчас неисправностей не видно** | кто ответил, у того сейчас чисто, но это ещё не точно: ответили не все, часть блоков могла спать, или они ещё не всё проверили заново |
| **Машина ещё не перепроверила: 3** | после включения зажигания эти три записи блоки ещё не проверяли. Проверьте снова после поездки |
| **Появлялись и пропали: 1** | неисправность была уже в эту поездку, а в эту минуту её нет |
| **2 блока просят зажечь лампу на приборах** | прямо сейчас неисправностей нет, но лампу эти блоки просят: лучше скорее показать мастеру |
| **Двигатель: 3 неисправности** | объяснений к ним нет. Нажмите, и они откроются по одной, с кодами |
| **Стёрто, новых записей пока нет** | после стирания прошло меньше получаса: блоки могли ещё не всё проверить. Если блок стирать отказался, этого здесь не будет |
| **Проверено не всё**, **Не ответили: …** | эти блоки не ответили. Может быть, неисправности там есть |
| **При проверке были …**, **Так было …** | список уже старый: машина ехала, прошло пять минут или проверить заново не вышло. Что сейчас, неизвестно |
| **Похоже: …** | это догадка. На странице неисправности написано, чья |
| **BMW: «…»** | так это называет сама BMW. Это название, а не причина: причину прилага не выдумывает |
| **была один раз** | мелькнула и не подтвердилась |
| **Покажите мастеру, когда будете в сервисе** | может подождать: этот код прилага знает сама |
| **Покажите мастеру** | код никто не разбирал, поэтому прилага не говорит, что он может подождать |
| **Лучше скорее показать мастеру** | не откладывайте: это подушки, тормоза или руль, блок просит зажечь лампу на приборах, или прилага знает этот код |

Блок, который раньше отвечал, а теперь молчит, прилага помнит и называет. Блок, который молчит с самой первой проверки, она знает, только если это подушки, двигатель, тормоза или руль.

На ходу прилага не проверяет. Когда она закрыта, она ничего не отправляет.

## Откуда объяснения

Самые частые коды прилага знает сама и говорит о них своими словами. Остальные присылает ваш сервер: у него могут лежать названия ошибок BMW, те же, что в её программе для сервисов. Они короткие и для мастера, поэтому рядом всегда написано простыми словами, какой это блок, есть ли неисправность сейчас и что делать. Приносит их Cat Clusters, когда он связан с сервером и у машины есть интернет. Если фразы нет, вместо неё написано, почему:

| Что написано | Что делать |
|---|---|
| **Объяснение придёт, когда у машины будет интернет** | ничего: появится само, даже на открытой странице |
| **Сервер пока не дал объяснения, спрошу ещё раз**, **Сервер ищет, что это значит**, **Объяснение придёт позже** | ничего |
| **Объяснения нет: сервер отказал** | «Проверить снова»: новый список спросит ещё раз |
| **Объяснения нет: сервер не подключён** | подключите его в Cat Clusters: «Ещё › Сервер» |
| **Объяснения нет: его приносит Cat Clusters** | поставьте Cat Clusters или обновите до 0.45.1 |
| **BMW этот код не описывает** (в списке именно этого блока), **У BMW для этого кода несколько описаний**, **Ваш сервер не знает этого кода** | код для мастера лежит за «Для мастера» |

На своём сервере можно включить личный пакет (`RECV_FAULT_PACK=on`, [CARDATA.md](../../server/CARDATA.md)): тогда названия для блоков этой машины лежат в самой прилаге, и новая ошибка подписана сразу, без интернета. Сам он выключен. Отключите сервер, и прилага выбросит пакет, когда откроете её в следующий раз.

## Как стереть записи

«Стереть старые записи» на первой странице. Если что-то из записанного есть сейчас или просит лампу, кнопка называется «Стереть все записи», а вопрос говорит, сколько есть прямо сейчас. Один блок: откройте его неисправность, «Для мастера», «Стереть в этом блоке». Потом держите красную кнопку две секунды, пока она не заполнится, и отпустите: сотрёт, когда отпустите. Передумали: уведите палец с кнопки, не отпуская. С контроллером: выберите её и нажмите два раза.

**Это не чинит.** Если неисправность есть, запись вернётся, часто сразу, и прилага это покажет.

Когда лучше не стирать:

- **перед сервисом**: мастеру нужны эти записи;
- **перед техосмотром**: машине потом нужно время, чтобы заново проверить выхлоп;
- **если сейчас есть неисправность тормозов, подушек или руля**: сначала покажите мастеру.

Сработает, только если машина стоит, зажигание включено, мотор заглушен, страница открыта, а проверка сделана только что, вся с включённым зажиганием и её список сохранён. Если что-то не так, вместо кнопки написано, что сделать. Если что-то меняется посередине, прилага останавливается и говорит, что успела.

Кнопка на первой странице идёт ко всем блокам сразу, к подушкам и тормозам тоже, и стирает все записи, не только старые: то, что есть сейчас, вернётся. Кто не подтвердил, того спросит отдельно. Кто на проверку не ответил, тот команду тоже получит, а его записи не сохранятся: прилага назовёт таких до и после.

Потом она проверяет заново и показывает:

- **Стёрто**: блок подтвердил, и в новом списке записи нет;
- **Вернулось сразу**: запись снова там, и есть ли неисправность сейчас, если блок это уже проверил;
- **Не стёрлось**: записи остались, и почему;
- **Неизвестно**: блок не ответил, осталось ли там что-то, никто не знает;
- **Новое**: неисправность есть сейчас, а в списке до стирания её не было. Тогда сверху стоит не «Готово», а «Есть новое».

Редко блок после этого может остаться в сервисном режиме. Тогда прилага попросит выключить и снова включить зажигание. У прерванного стирания это написано в истории.

## Ещё

- **История**: последние 20 проверок и стираний. Список перед стиранием тоже там. Если стирание прервалось, например пропало питание, это тоже записано.
- **Настройки**: «Показывать и старые» (ещё и то, что уже прошло), язык, пример с выдуманными неисправностями.
- **Для мастера**: весь список с кодами и адресами блоков.
- **Свой сервер** получает только коды, состояния, время и типы блоков: без VIN и без места. Стереть с сервера или с телефона нельзя: такой команды нет.

## Чего мы ещё не знаем

Проверка на машине работает, стирание на машине ещё не проверено. Какие блоки сотрут записи, а какие откажут, сколько это длится, хватает ли одного нажатия «Старт» или нужно три, и видят ли друг друга две прилаги, покажет только машина.

---

## In English

Reads what the car's control units have stored in their fault memory, says in plain words what it means, and can clear it. An app of its own for iDrive 7 (MGU). Needs no internet and no server.

**To read:** stand still, switch the ignition on (Start without the brake pedal; if the units stay silent, press it three times quickly, again without the brake), open **Faults** in the apps menu. It checks by itself (opened before the ignition is on, it waits and checks when it comes on) and answers in one sentence: «No defects now», «2 defects now». Under it, in one line, what to do and when to stop: a red lamp on the instruments counts more than any code. Then each defect of this minute, in a sentence. That one can wait for the next visit is only said of the codes the app knows itself; of the others «Show it to a workshop», and «soon» for the airbags, the brakes, the steering and whatever asks for a warning lamp. What was there before and is not now is one closed line; units that lost contact with each other (a restarted cluster or a flat battery leaves many of those) are a second one, and only entries that are known to be of that kind are in it. A defect that is there now, or whose unit asks for a warning lamp, is never put away. Several of one unit without words are one card with their number. Codes, addresses and the units' own numbers are behind **«For the workshop»**.

«No defects now» needs all the units that the app knows of, the airbags, the engine, the brakes and the steering in every car, with the ignition on; that nobody asks for a lamp; that everything stored was checked again by its unit («The units have not checked these again yet: 3» otherwise); and that the last erase (one that every unit refused does not count) is half an hour ago, for the units check some things only while driving. (Another unit that has never answered this app is not known to it.) A unit that did not answer is named, never counted as clean. A list of before (the car has driven, five minutes are over, or a new one could not be read) says when it was and that nothing is known of now. «Probably: …»: a guess, and the defect's page says whose. It does not read while driving, and sends nothing while it is closed.

**Where the words come from:** the most frequent codes the app knows itself. The others come from your own server, which may hold BMW's descriptions, in Russian only; Cat Clusters (0.45.1) brings them when it is linked to that server and the car has internet. Where a sentence is missing the page says why: on its way, no server linked (and where to link one), the server is looking, it did not take the list, BMW's list for that very unit has no such code, or several texts for it. One that comes while the page is open appears by itself. A text of BMW's is shown as BMW's words, «BMW: …»: it is a title and names no cause, so beside it the page says in plain words which unit it is, whether it is there now and what to do. With the private pack switched on at your server (`RECV_FAULT_PACK=on`, [CARDATA.md](../../server/CARDATA.md); off by itself) the titles for this car's own units are kept in the app and need no internet.

**To erase:** «Erase old entries» on the first page («Erase all entries» when some of them are there now or ask for a lamp; the question says how many are there now), or «Erase in this unit» on a defect's page under «For the workshop»; then hold the red button for two seconds, until it is full, and let go: it erases when you let go (changed your mind: slide the finger off the button). With the controller: choose it and press twice. It does not repair, and it erases every entry, not only the old ones: if the defect is there the entry comes back. Better not before a workshop visit (they need the entries), before an inspection (the car needs time to check its exhaust again), or with an active defect of the brakes, airbags or steering.

It erases only while the car stands, the ignition is on, the engine is off, the page is open, and the list was read just now, all of it with the ignition on, and is saved. If one of these changes half way, it stops and says what was done. The first page's button also reaches units that could not be read, and their entries are not saved: they are named before and after. Then it checks again and shows what is erased, what came back at once (and whether the defect is there now), a defect that is there now and was not on the list before (then it does not say «Done»), what was not erased and why, and what nobody confirmed.

**What leaves the app**, and nothing else can: reads `19 02 0C` (or `FF`) to every unit, `22 F1 50` for a unit with entries (once per run of the app, and when you press «Check again»: a unit may have been replaced), `19 06` and `19 04` for the entry you open; for a clear `14 FF FF FF`, and `10 03` / `10 01` to a unit that asks for it. The lists are in `link.js` and `clear.js`, looked at before every request. `10 01` (back to the normal session) goes to every unit that `10 03` went to, whatever has changed since.

**Your own server:** with Cat Clusters paired to it, the list goes there and explanations come back, through two small files in the car's memory (`handoff.js`). Codes, states, times and unit types only. There is no command from outside: nothing on a server or a phone can clear.

**Not yet known:** the app reads on a car; erasing has not been tried on one yet. Which units take the clear, how long it takes, whether one press of Start is enough or three are needed, and whether the two apps can share a file is for the car to show.

### For developers

`main.js` says which file does what. `node tools/faults_clear_check.js` (the gate and every byte of a clear), `node tools/faults_app_check.js [--png DIR]` (the whole app on a fake car, and its pictures). After a change of `server/lib/fault_table.js` copy it here; the check says so. What the car says in plainer Russian than that table stands in `words_ru.js`. Licences: [NOTICE](NOTICE).
