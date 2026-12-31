# Cat Link

<img src="icon.png" width="72" align="left" alt="The icon of the app: the letters LNK">

Записывает поездки и отправляет их на ваш сервер, решает, когда предупредить о камере, и носит на сервер список ошибок. Всё это вместо Cat Clusters и только после вашего нажатия там и здесь. На приборке и на проекции Cat Link ничего не рисует: предупреждения, как и раньше, показывает Cat Clusters.

*In English: [below](#in-english).*

## Как передать запись

1. Нужны Cat Clusters 0.46 или новее и машина на стоянке.
2. В Cat Clusters откройте «Ещё», «Сервер» и нажмите «Передать в Cat Link».
3. Откройте Cat Link: «Cat Clusters передаёт дела». Нажмите «Взять», у вас две минуты. Адрес сервера и настройки перейдут сами.
4. Примите новый код на телефоне: у Cat Link свой ключ, машина та же.

Если поездка уже идёт, её допишет Cat Clusters, а следующую начнёт Cat Link. Вернуть всё можно там же, в Cat Clusters: «Записывать снова здесь».

Не успели за две минуты или поставили Cat Link заново: в Cat Clusters нажмите «Записывать снова здесь», потом ещё раз «Передать в Cat Link», а здесь «Взять». Одно нажатие «Взять» действует на одну передачу.

Рядом с Cat Clusters старше 0.46 Cat Link ничего не пишет и просит его обновить. Без Cat Clusters он сначала спросит: «Записывать поездки?». Пока вы не ответили, ничего не пишется.

## Что и когда переходит

- **Поездки**: сразу после нажатия «Взять», если машина стоит и поездка закончена.
- **Ошибки**: когда вы приняли код.
- **Камеры**: последними и сами. Сначала Cat Link сверяется с Cat Clusters: 20 предупреждений подряд должны совпасть и прийти не позже чем через полсекунды. Потом, на ближайшей стоянке, камеры переходят. Пока идёт сверка, предупреждает Cat Clusters. Если в машине мало свободной памяти, сверки нет: камеры перейдут на первой же стоянке. Если памяти стало мало уже после передачи, камеры останутся в Cat Clusters и будут предупреждать как прежде, а страница скажет, что сделать.

База камер приходит с вашего сервера по ключу машины. Без сервера и без принятого кода камер в Cat Link нет.

## Страница

Первая строка говорит, всё ли в порядке, а если нет, рядом кнопка «Что делать». Ниже: «Сервер», «Поездки», «Камеры», «Ошибки», «Настройки». Справа карточка выбранной строки. Всё можно нажать пальцем или пройти контроллером. Адрес и код видны только на стоянке.

## Где лежит путь

Поездка, в ней и координаты, лежит в памяти машины, в папке самого Cat Link, пока сервер не подтвердит, что принял её. Уходит она только на ваш сервер. **Не удаляйте Cat Link, пока на странице написано «Ждёт отправки»**: вместе с ним пропадут неотправленные поездки.

## In English

Records the trips and sends them to your server, decides when to warn of a speed camera, and takes the fault list to the server. All of it in place of Cat Clusters, and only once you have pressed there and here. Cat Link draws nothing on the instrument cluster or the head-up display: Cat Clusters shows the warnings, as before.

1. You need Cat Clusters 0.46 or newer, and the car parked.
2. In Cat Clusters open "More", "Server" and press "Hand over to Cat Link".
3. Open Cat Link: "Cat Clusters hands over". Press "Take over" within two minutes. The server's address and the settings come over by themselves.
4. Accept the new code on the phone: Cat Link has a key of its own, for the same car.

A trip that is under way is finished by Cat Clusters; Cat Link begins with the next one. To take everything back, use Cat Clusters: "Record here again", in the same place.

Too late for the two minutes, or Cat Link installed anew: press "Record here again" in Cat Clusters, then "Hand over to Cat Link" once more, and "Take over" here. One "Take over" counts for one handover.

Beside a Cat Clusters older than 0.46 Cat Link records nothing and asks you to update it. Without Cat Clusters it asks first, and records nothing until you answer.

A trip, with its positions, stays in the car's memory, in Cat Link's own folder, until the server has confirmed it. It goes to your server only. **Do not remove Cat Link while its page says "Waiting to be sent"**: the unsent trips would go with it.

## What goes over, and when

- **The trips**: right after "Take over", with the car parked and the trip finished.
- **The faults**: once you have accepted the code.
- **The cameras**: last, and by themselves. Cat Link first compares itself with Cat Clusters: 20 warnings in a row must be the same and no more than half a second late. Then they go over at the next stop. Until then Cat Clusters warns. With little free memory in the car there is no comparison: they go over at the first stop. If the memory ran short only after the handover, the cameras stay with Cat Clusters, which goes on warning, and the page says what helps.

The camera list comes from your server, by the car's key. Without a server and an accepted code Cat Link has no cameras.

The first line of the page says whether all is well; if not, "What to do" is beside it. The address and the code show only while parked.

## For developers

- Who does what, and by which files: [docs/DEVELOPING.md](../../docs/DEVELOPING.md), "Cat Link". Our side is `grant.js`.
- Before each build: `node tools/cat_link_names_check.js`. It refuses anything that could draw, command the map or ask a unit of the car.
- Two real apps on one made-up drive: `node tools/cat_link_check.js`; random lives: `node tools/cat_link_life_check.js`; the real receiver: `node tools/cat_link_server_check.js`.
- The cameras of both on one drive: `node tools/cat_link_cams_check.js`; the page in every state: `node tools/cat_link_page_check.js --png=<folder>`.
- What changed: [CHANGELOG.md](CHANGELOG.md).
