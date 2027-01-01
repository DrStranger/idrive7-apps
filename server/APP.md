# The phone app's API

Receiver 0.50.0, `server/lib/app_web.js`. A phone's key reads; since 0.40.0 it adds papers («Sending a paper») and since 0.42.0 it corrects, confirms and
deletes them («Looking a paper over»), since 0.43.0 it says things that become records and sets how it is talked to («Saying it»): with them fuel prices and the service history, and Claude money within the bounds below. It changes nothing else,
opens nothing of the site, reaches no car and chooses no file name.

## A phone comes in

1. Logged in on the site: «Машины» › «Подключить телефон». A code of 8 characters (`ABCD-EFGH`, no 0, 1, I, L, O), 10 minutes, one phone. It lives in memory: a
   restart ends it, a new code ends the one before.
2. On that phone the page's button (there is one when `RECV_DOMAIN` is set) opens `catclusters://pair?u=<https address>&c=<code>`; from a computer he types the address and the code. The app shows the address and asks before it
   sends anything there.
3. The app makes its key (32 random bytes, base64url without padding, 43 characters), keeps it in the keychain of this device only, and sends the hash:

```
POST /api/app/v1/pair   {"code":"ABCD-EFGH","key_sha256":"<lower-case hex of the 43 characters>","name":"iPhone","app":"0.1.0"}
```

| status | body | |
|---|---|---|
| 201 | `{"ok":true,"id":"<16 hex>","name":"iPhone","version":"0.40.0"}` | paired, the code is used up; Telegram says so |
| 400 / 413 / 415 | `bad_pair` / `too_large` / `bad_content_type` | |
| 403 | `bad_code` | wrong, used up or run out: a new one from the site |
| 409 | `known_key` / `too_many_phones` (20) | |
| 429 | `too_many_failures` | 20 different wrong codes from this address (IPv6: its /64) in 10 min: 15 min of rest |
| 503 | `phones_unread` | the server cannot read its list: later (every path answers so; the key is still good) |

`RECV_DATA/phones.json` keeps the hash, the name, the version and the times. «Отключить» on the site ends a key at once (a write that
fails is tried again until it is on the disk); so does `POST /api/app/v1/unpair` from the phone. A new password of
the site and `passwd.js --logout-all` end all of them, and a code that waits (0.50.0): they answer 401 `bad_token` and are paired again.

## Reading

`GET`, `Authorization: Bearer <key>`. 401 (`no_token`, `bad_token`, `retry: never`): this phone is not in any more, pair again. 429 as above. Shapes: `server/web/src/lib/types.ts`,
the very answers of the site; new fields may come, none goes away within v1.

| path | |
|---|---|
| `/api/app/v1/ping` | since 0.49.0 (404 before): `{ ok, time, version, features }`: the key is good, and what this server has: `trips.1`, `car.1`, `records.1`, `health.1`, `faults.1`, `papers.1`, `upload.1`, `say.1`, `me.1`. Only what is there is named; a name the app does not know is to be passed over |
| `/api/app/v1/state?car=` | the first screen, below; without `car` the one that drove last |
| `/api/app/v1/trips?p=` | `Trips`: a page of the list, newest first. Since 0.49.0 a trip may have `copy`, the id of the trip that is counted instead: two apps of the car recorded one drive (API.md «Two apps in one car»). Say «копия»; the sums are without it, and `state` never names it as the last trip |
| `/api/app/v1/trip?car=&trip=` (`&more=1`) | `Trip`: the numbers, the charts' columns, the track. `copy` as in `Trips`, else null; the `report` of a copy is null (0.49.0). `view.max.boost` (and `boost` in `Trips`) stays in whole kPa: show it / 100, in bar. The boost chart is in bar since 0.47.0 (`unit` `бар`), in kPa (`кПа`) before: go by `unit` |
| `/api/app/v1/thumbs?car=&trips=a,b` | the list's little pictures |
| `/api/app/v1/car?car=` | `CarHealth`: «Состояние» |
| `/api/app/v1/faults?car=` | `Faults`: what is in the car's fault memory, by BMW (since 0.43.0) and by the car itself (0.46.0), below; without `car` the one that drove last |
| `/api/app/v1/records` | `Records` |
| `/api/app/v1/health?car=` | «Техсостояние» (0.43.0), below: «The table of the car's state» |
| `/api/app/v1/papers` | `Papers`; a page's `href` is `/api/app/v1/paper?f=<file>`. The app's answer alone also has `send` and `waiting` («Sending a paper»), and since 0.42.0 what «Looking a paper over» needs |
| `/api/app/v1/paper?f=` | that photo or PDF |

```
{ v: 1, now, tz, version, car, cars: [id], counting,
  fuel: { level_l, range_km, at, l100, tank_km }, odo: { km, at } | null,
  tyres: { enough, seen, verdict, wheels: { fl: { bar, raw, level }, fr, rl, rr } },
  oil: { ago, next, left, leftDays } | null,
  last: { car, trip, start, duration_ms, km } | null,
  bmw: { at, head, tone, sub, old, nums_at, fuel_l, fuel_pct, range_km, odo_km, tyres, volt, service, faults,
         faults_more, faults_care, faults_part, lock, open: ['<part>'], times: { fuel_l, range_km, odo_km, tyres, volt } } | null }
```

Times are ms, UTC. `bar` is at 20 °C, `raw` the car's own last reading. All of it is as of the end of the last trip that reached the server (`fuel.at`), not of now,
except `bmw`, BMW's own last word with BMW's time (`at`). No places in it: a widget may show it on a locked phone.

`bmw` (since 0.41.0; `BmwCar` of `types.ts`, CARDATA.md) is absent (a receiver before 0.41), null (BMW not connected, or nothing heard yet), or an object: `at`, `nums_at` ms or null; `head`
(«Машина закрыта»), `tone` (`ok`, `warn`, `dim`) strings; `sub` a string or null; `old` null or `{ tone, title, text }`, `title` a string or null; `fuel_pct` is BMW's own and not of the tank's litres (9 l and 23 % at one moment, of 50): show it only without `fuel_l`; `fuel_l`, `fuel_pct`, `range_km`, `odo_km`, `volt`,
`faults` numbers or null; `tyres` `fl`, `fr`, `rl`, `rr`, each `{ bar, target }`, numbers or null, as the car shows them (not at 20 °C); `service` null or `{ text, late }`, a string and a boolean. New
members may come. Since 0.43.0: `faults_more` a boolean, true when `/api/app/v1/faults` has a list to open (`faults` is its length once the car has read the memory after BMW counted, 0.46.0); `faults_care` `soon`, `show` or null, the most that an entry of that list asks for (`care` below): with `soon` say so already here; `faults_part` (0.46.0) true: control units did not answer when the car read its memory, so never «нет» by `faults` 0; `lock` `locked`, `partly`, `unlocked` or null (BMW did not say); `open` the parts that stand open, in words
(«окно водителя»), empty for none; `times` BMW's own time of each figure, ms or null. How the connection is, BMW's code and the buttons are not in it. The app 0.2.0 shows nothing of it yet.

### `GET /api/app/v1/faults?car=`

The entries of the car's fault memory as BMW gave them last and, since 0.46.0, as the car read them itself: one list (CARDATA.md «The saved faults», «What the car reads itself»). 404 `not_found`: a receiver before 0.43.0.
Everything that 0.46.0 added is a member more: an app that does not know them shows a right list all the same.

```
{ v: 1, at: ms | null, n: 17 | null, whole: bool, busy: bool, why: '<words>' | null,
  items: [{ id: '24:CF3862', unit: 24, unit_name: 'Коробка передач', unit_short: 'EGS' | null, code: 'CF3862', title: '…' | null, text: '…' | null, care: null | 'show' | 'soon',
            sure: 'known' | 'likely' | null, exact: bool (only with by: 'bmw'), by: 'table' | 'bmw' | 'claude' | null, src: ['https://…'], first: ms, back: ms | null, backs: 0, fresh: bool, wait: bool,
            now: true | false | null, from: 'car' | 'bmw' | 'both', seen_car: ms | null }],
  gone: [the same with last: ms],
  car_at: ms | null, cleared: { at: ms, units: 14, back: 2 | null, n: 17 | null } | null,
  car_units: { ok: 38, refused: 1, silent: 0, grave: [41], names: ['Тормоза и стабилизация'] } | null }
```

- `at` BMW's time of the list. `n` the count of its first tag. `whole` false: BMW cut the list off, `items` lacks some (or has them from an earlier reading) and nobody knows what they are: say that where the reader looks first,
  and never «nothing urgent» over such a list. By `n` alone it cannot be told: BMW can name one entry twice. No list (yet, or BMW tells about another car): `at` null, `items` empty, `why` in words.
- `car_at` (0.46.0) when the car last read its memory itself; null: it never told. With it `at` may be null: BMW is not connected, or has no list. When `car_at` is not before `at`, the car's reading counts: `n` is then the number of `items`, `whole` is true, and an entry that only BMW's older
  list has and whose unit answered the car is not in `items` but in `gone`. An entry of a unit that did not answer stays, as BMW's word.
- `now` (0.46.0): true, the unit saw the fault when the car read it last; false, it only remembers it; null, nobody can say now: `from` is `bmw` and BMW does not tell, or (`from` `car`, `both`) its unit did not answer the last reading, or that was over 7 days ago: then say «видели в машине» with `seen_car`, not «только по данным BMW».
  `from`: who has it now (of a gone one: who had it). `seen_car`: when the car saw it last. Say «есть сейчас» only with `now` true, and `car_at` beside a count of them.
- `cleared` (0.46.0): the last time the memory was cleared, **in the car, by its own app**: `at`, `units` how many units confirmed it, `n` how many entries were there before, `back` how many of them the car itself has seen again since; both null when nobody knew what was there. `car_units`: how many units answered the
  car's last reading, refused, or were silent, `names` of those that did not answer (8 at most; the airbags, the brakes, the steering and the engine first) and `grave`, the addresses of the airbags (1), the brakes (41) and the steering (48) among them, in the order of the names: with `refused` + `silent` above 0 an empty list is not «нет» and a short one not «ничего срочного»: «прочитано не всё», and with something in `grave` its names in the heading.
- `unit` the control unit's address; `unit_name` ours, «Блок 0x2A» when it is not known; `unit_short` BMW's.
- `title` what the entry means, 160 characters at most; null: nobody has explained this code. Then `sure` and `by` are null too, and `text` may say what **kind** of entry it is: never show that as the meaning. With a `title`, `text` (300 at most) says more about it, also that by his papers or marks the work was done since and the entry may be left over: show it under the title.
  A `title` null is not «harmless»: units 1 (airbags), 41 (brakes) and 48 (steering) deserve a word of their own then.
- `sure`: `known`, two public pages agree; `likely`, one, or Claude's find, or an entry that may well be a false record: say so beside it, and say nothing on how urgent it is. `by`: whose words, our table's, BMW's own (`bmw`, 0.46.0: only where the owner has put his files on his server, CARDATA.md «The owner's own texts») or Claude's. BMW's are always `likely`, for they do not say how urgent a thing is; `exact` true: they are of this very unit («По описанию BMW»), false: by the code alone, and `text` says so. `src`: the pages, https, 3 at most.
- `care`: `show`, to a mechanic when he is there; `soon`, not to put off; null, nothing said, which is not «nothing to do». Our judgement, never BMW's. Claude's finds are never `soon` (that is caution, not «it can wait») and, for units 1, 18, 19, 41 and 48, always `show`. The one exception (0.46.0): `now` true in units 1, 41 and 48 is `soon`, explained or not, unless the work it asks for was done since.
- `first` BMW's time of the reading that brought it first; `back`, when it came back after it was gone, that reading's time (else null), and `backs` how often it has: worth telling a mechanic. `last` (of a gone one) of the last that had it; `fresh` for 7 days, never for the entries of the first reading. `gone`: no longer in the memory, for 30 days.
- `items` stand in the order to show: a unit's together, units with something to look at first. `busy`: codes without a meaning are being looked up; `why`, when they are not, the reason in words. With both false and null everything was looked up. `wait`: nobody has looked for this one's meaning yet, or the search did not work; a `title` null
  without it: looked for and not found.

An entry is a note in a unit's memory, perhaps an old one (a flat battery, a lost message), not a fault of now: BMW does not say which, only the car does (`now`), so say it above the list. Nothing here can clear the memory: that is done in the car, by hand, in its app «Ошибки».

## Sending a paper

Since 0.40.0 (the app from 0.2.0): a receipt or a work order goes from the phone to the server, and from there the same way as a photo sent to the bot
(server/PAPERS.md): the Telegram bridge has Claude read it, the receiver files it. So the bridge must be running, which takes a Telegram token
(`RECV_TG_TOKEN`) and a Claude key; a bound chat is not needed. The phone makes each page a JPEG of at most 2400 pixels without its metadata, or
sends one PDF as it is.

Two requests, both `POST` with `Authorization: Bearer <key>`; the refusals are those of «Reading» (401, 429 `too_many_failures`, 503 `phones_unread`; with a
body over 1 MiB they close the connection at once), `{"ok":false,"error":"<word>","retry":"never|later|backoff"}` with `Retry-After` in seconds. A `GET` is
405, a receiver before 0.40 answers 404 `not_found`, one without the reports module 404 `no_reports`.

`id`: 32 lower-case hex characters, 16 random bytes made by the phone before the first byte leaves it, kept with the pages and the same in every try.
It is the paper's name on the way: no file name travels.

### `POST /api/app/v1/upload/page?id=<id>&i=<1..10>`

The body is one page: `Content-Type: image/jpeg` (at most 4 194 304 bytes) or `application/pdf` (at most 15 728 640, only as `i=1` of a paper of one
page). `Content-Length` is required. `i` is written plainly (`1` to `10`, no leading zero). The checks, in this order:

| # | check | answer |
|---|---|---|
| 1 | the key; the reports module | as above |
| 2 | a slot: one page in flight a phone, two in all | 429 `busy`, backoff, Retry-After 5 |
| 3 | `id`, `i`; a PDF with `i` over 1; a length of 0 | 400 `bad_upload`, never |
| 4 | no length (chunked) / another type / over the type's cap | 411 `length_required` / 415 `bad_content_type` / 413 `too_large` (with `Connection: close`, the body not read), never |
| 5 | the id is known (below) | 200 `{"ok":true,"known":true}` |
| 6 | the folders or `papers/uploads.json` cannot be used | 503 `not_ready`, backoff 300 |
| 7 | reading (below) | 409 `reading_off`, later 600 / 409 `month_limit`, later 3600 |
| 8 | room: `tg/in/up` with this page would be over 256 MiB or 400 files, less what is kept for the other phones («Several phones») | 429 `too_many_waiting`, backoff 3600 |
| 9 | the disk: less free than `RECV_MIN_FREE` + 512 MiB | 507 `storage_full`, later 3600 |
| 10 | the body, streamed to the disk; cut off on the way: nothing is kept and nothing answered | |
| 11 | the first bytes: `FF D8 FF` of a JPEG, `%PDF-` at byte 0 of a PDF | 422 `bad_page`, never |
| 12 | known once more, the room once more, then the page is in its place | 201 `{"ok":true}`; it cannot be written: 500 `internal`, backoff 30 |

From row 3 on a refusal first reads the body away (up to the type's cap; for a type that is not known, up to the JPEG's), inside the slot, so that the
phone sees the word and not a reset connection. A `busy` for a body over 1 MiB closes the connection instead: no slot is held to read it away. The same
`(id, i)` once more before «send» replaces the page.

**Several phones** (0.50.0). A phone alone on the list has all of every bound. With more of them each other one keeps a part of it while it has not used it:
3 papers and 6 things said a day, 2 papers not read yet, 16 MiB and 20 files of the room, at most an equal part of the whole; so one phone cannot shut the
others out. The words are the same (`day_limit`, `too_many_waiting`). A phone that is taken off the list («Отключить», `unpair`, `--logout-all`) leaves nothing
behind: its pages that no «send» followed go at once, and what it sent counts no more; a paper that was answered 201 stays and is read.

### `POST /api/app/v1/upload/send`

`Content-Type: application/json`, at most 4096 bytes: `{"id":"<id>","pages":3,"note":"масло, 42 310 км"}`. `pages`: 1 to 10. `note`: a string, null or
absent; it is kept as one line of at most 500 characters. `of` (since 0.42.0; a paper's `id`, null or absent): the pages are added to that paper («More pages»).

| status | body | meaning |
|---|---|---|
| 201 | `{"ok":true,"id":"<id>"}` | the manifest is on the disk: from here on the paper is the server's, the phone may forget it |
| 200 | `{"ok":true,"id":"<id>","known":true}` | taken before: the answer to every retry, looked at before anything else |
| 400 / 413 / 415 | `bad_upload` / `too_large` / `bad_content_type`, never | not that JSON; a PDF among several pages |
| 409 | `no_pages`, never, with `"missing":[2,3]` | those pages are not there: send them and ask again |
| 404 / 409 | `no_paper` / `paper_full`, never | with `of`: there is no such paper; with these pages and those on their way it would have over 10 |
| 409 | `reading_off` (later 600) / `month_limit` (later 3600) | reading, below |
| 429 | `day_limit`, backoff, Retry-After: until the oldest of the day's 30 is 24 hours old | |
| 429 | `busy`, backoff, Retry-After 5 | another «send» is having its turn: one a phone, two in all. A known paper is answered before this |
| 429 | `too_many_waiting`, backoff 3600 | 20 papers are not read yet |
| 500 / 503 | `internal` (backoff 30) / `not_ready` (backoff 300) | |

### What `GET /api/app/v1/papers` says of it

Two fields that the site's `/ui/api/papers` does not have:

```
send:    { on: true | false, why: '<words>' | null, max: { pages: 10, jpeg: 4194304, pdf: 15728640, note: 500 }, say: true | false }
waiting: [{ id: '<id>', state: 'waiting' | 'failed', text: '<words>' | null, sentText: '24.12.2026 14:05', pages: 3, of?: '<paper id>', note?: '<his words>', kind?: 'memory', written?: true }]      newest first, at most 40
```

- `send.on`: a «send» of a new paper would be taken now; the app asks before every run. `why` when it would not, in lower-case Russian to stand after
  a colon: for `reading_off` the words of `state.why` («чтение документов на сервере не настроено», «чтение временно не работает, документ прочитается сам», «не задан ключ Claude»); for the others
  «лимит на чтение в этом месяце исчерпан, прочитаю с 1-го числа»,
  «на сегодня достаточно: сервер берёт 30 документов в сутки», «на сервере уже много документов ждут чтения», «на сервере мало места», «сервер не может записать файлы». Since 0.42.0 none of the app's words names a setting of the server, its bridge or Telegram, those of `state.why` neither (the site's still do).
- `send.say` (0.43.0): something said would be taken now («Saying it»). No such member: an older server, show no microphone. It can be false while `on` is true, and the other way round: each has its own count of the day.
- `waiting`: what was handed over and is no paper yet. `waiting`: not filed yet, `text` says what it waits for when the bridge said so («Claude сейчас
  не отвечает», …); `failed`: it could not be read, `text` says why («не вижу здесь чека или документа», …), shown for 7 days. The words are `lib/paper.js`
  `WAIT_RU` and `WHY_RU`. A row goes when the paper itself is in `papers` of the same answer: never both, for one answer there may be neither. A state the
  app does not know is drawn as `waiting`.
- A row with `of` (0.42.0) belongs to that paper and is no document of its own: pages that are to be added to it (`waiting`), or pages or words that could not be read
  (`failed`; for words `pages` is 0, and `note` has them, to be said once more). The words are `FIX_RU`. A row whose paper he has deleted is not there. Such a failed row goes with the paper's next change, with «Всё верно», or after 7 days.
- A row without `of` and with `pages: 0` (0.43.0) is something said. Its `text`, when it failed, is a whole sentence for him, to be shown as it is; his own words are never there.
  `kind` stands beside it when he was understood and answered, only it is no record: `interval` (service intervals: written down, the text says which; or a question about them; since 0.45.0. `written: true` stands beside it when they are in the table: look at `GET health` again), `memory` (something remembered, forgotten, or not taken), `question`, `other` (nothing about the car in it), `harm`.
  Those are no failure: the `text` is the answer. Without `kind` it could not be read: an offer to say it once more is right there.

## Looking a paper over

Since 0.42.0. What came from the app is finished in the app: Claude's questions, a wrong number, a page that was missing, «Всё верно». The bot says nothing in Telegram of a
paper from the app that was read, nor of what is changed here; only a new paper that could not be read at all is told there too. Papers sent to the bot are looked over here just as well.
An older receiver has none of the members below and answers 404 to the requests: show the buttons only when they are there.

### What `GET /api/app/v1/papers` has for it

Each paper has these besides the site's members (`warn` stays, with the questions' texts too, for the app 0.2.0; who shows `asks` and `notes` does not show `warn`):

```
up:    '<32 hex>' | null            the upload it came by; one upload may be several papers
rev:   1798113600000                a whole number that grows with every change of the values; only to be sent back
ok:    true | false                 he has confirmed it and nothing new has come since: asks and notes are empty then
asks:  [{ id, field, text, options: [{ label, set }] }]        at most 3; 0 to 3 options, the likeliest first; the answer to one is a `paper/set` with its `set` as it came
notes: ['…']                        what he should know and cannot answer (the same document twice, a price that was not recorded)
unclear: 'Не разобрал: …' | null    a quiet line: no mark, no count; gone once he has corrected or confirmed the paper
twin:  true | false                 one of the notes is «Похоже, такой документ уже есть»: offer to delete this one
edit:  { kind, title, date, time, seller, cur, total, odo, litres, perL, items: [{ name, orig, type, qty, sum }], services: ['oil'], next: { km, date } | null, until }      until: since 0.43.0
table: '<a sentence>' | null        since 0.43.0: what it changed in the table of the car's state
mine:  ['total']                    the fields whose value he typed and that was read otherwise
busy:  'Перечитываю' | 'Жду: Claude сейчас не отвечает' | null
said:  '<32 hex>' | null            (0.43.0) the `id` of the «say» it came by; one thing said may be several records
line:  'Записал: химчистка, 10 000 дин' | null      the answer to it, at one of its records; gone once he has confirmed, corrected or deleted one of them, or after a day
```

A record that was said has `src: 'say'` as well (a paper has no such member) and no pages.

Beside `papers`: `choices: { kinds, services, currencies }`, each `[{ code, label }]`: the codes of `edit` in words.

The questions are Claude's (what it could read in two ways, only when the answer changes a number, a date or the kind; it names the field and the values, the words are the receiver's: «Итог: 5 240,40 или 5 940,40 дин?») and the receiver's own (the numbers of a receipt that do not agree, a mileage that does not fit
the trips). A paper read before 0.42.0 has only the latter.

### The requests

`POST`, `Authorization: Bearer <key>`, `Content-Type: application/json`; refusals as above.

| request | body | answer |
|---|---|---|
| `/api/app/v1/paper/ok` | `{"ids":["…"],"revs":{"…":n}}`, 1 to 100 | 200 `{"ok":true}`. «Всё верно»: what is asked and noted of these papers now is not said again, only what is new; a mileage unlike the car's counts from then on. `revs` (may be left out): the `rev` of each as he saw it. A paper that is another by now keeps its questions; ids that are no paper are passed over |
| `/api/app/v1/paper/set` | `{"id":"…","rev":n,"set":{…}}` | 200 `{"ok":true,"paper":{…},"health":…}` (`health` since 0.43.0: «On a paper»); 409 `changed`, never, with `"paper"` as it is now: the `rev` is an old one; 422 `bad_value`, never, with `"field"` (null: not even a field); 404 `no_paper`, never; 507 `storage_full`, later: the list of papers has reached its bound |
| `/api/app/v1/paper/say` | `{"id":"…","say":"<32 hex>","text":"…"}` | 201 `{"ok":true}`, 200 `{"ok":true,"known":true}`; 422 `bad_value` with `"field":"text"` (nothing in it, over 500 characters); 404 `no_paper`; and those of «send»: 409 `reading_off`, `month_limit`, 429 `day_limit`, `too_many_waiting`, `busy` |
| `/api/app/v1/paper/delete` | `{"id":"…"}` | 200 `{"ok":true,"health":…}`, also when it is gone already. Since 0.50.0: with `"left": n` when n other papers of the same photo are still there: say that the photo stays with them; and `id` may be an upload's 32 hex characters (a row of `waiting` without `of`), waiting or failed: the photos go, the row too. Of a list that cannot be read now it is 500 `internal` |

All of them: 400 `bad_request` (not that JSON), 413 `too_large` (`delete` 4 KiB, `say` 8 KiB, `ok` 16 KiB, `set` 256 KiB), 415 `bad_content_type`, 429 `too_many_changes` (over 60 a minute a phone, or, since 0.50.0, over 30 papers deleted by it in 24 hours: then with a `text` in Russian to show, for its Retry-After is hours, not a minute; a paper that was gone already does not count; backoff, Retry-After), 500 `internal`, 503 `not_ready`.

- **`set`** has only the fields that change, under the names and in the shapes of `edit`. null: it is not on the paper (not for `kind`, `items`, `services`). Lists are sent whole, at most 60 lines and 16 KiB; in a line only `name` is needed. What counts as his is what he did to the list: a later reading still brings its new lines. `litres` and `perL` are for a
  paper of kind `fuel` only (`kind` may be in the same `set`), a `time` needs a date. Checked as strictly as Claude's answer (`lib/paper.js typed`), and all or nothing.
  The rest follows as after a correction: the refuel and its price, the sums, «Обслуживание». Of litres, the price of a litre and the total the price of a litre follows the other two unless he typed it. So take the paper out of the answer.
  The same `set` once more, its answer having been lost, is 200, whatever the `rev`.
- **`say`** is for what is easier said than typed: Claude reads the paper again with his words, as after a reply to the bot (some cents; the bounds and the day's count are those of «send»). `say` is the request's own id, as an upload's: repeat it until it is
  answered. Meanwhile the paper is `busy`; it stays as it is when that fails. Words and pages for a paper that he deletes before they are read go with it: nothing is read or paid, and no other paper of the photo takes them.
- What he typed stands against every later reading, unless his later words are about that very field (PAPERS.md «What the owner typed»).

### More pages

A «send» with `of` adds its pages to that paper, as a file sent to the bot as a reply does: Claude reads all of them together, and it stays one paper. Up to 10 pages a paper.

## Saying it

Since 0.43.0 (VOICE.md: what becomes of the words, the tones, the memory). An older receiver answers 404, and has no `send.say`.

### `POST /api/app/v1/say`

`Content-Type: application/json`, at most 16 KiB: `{"id":"<32 hex>","text":"…","at":1798113600000,"tz":"Europe/Belgrade"}`. `id`: the phone's own, as an upload's; `text`: up to 1000 characters with a letter or a digit in them; `at`: when he said it (a time to come or over 31 days ago counts as now); `tz`: the phone's zone, «вчера» is counted in it.

| status | body | meaning |
|---|---|---|
| 201 | `{"ok":true,"id":"<id>"}` | the words are the server's: the phone may forget them |
| 200 | `{"ok":true,"id":"<id>","known":true}` | taken before: the answer to every retry, looked at before anything else |
| 422 / 413 / 415 | `bad_say` / `too_large` / `bad_content_type`, never | no such body. Which member it was is not told: an answer never quotes him |
| 429 | `day_limit`, backoff, Retry-After | 60 things said in 24 hours, all phones together, counted apart from the papers |
| 409 / 429 / 507 / 503 / 500 | `reading_off`, `month_limit` / `busy`, `too_many_waiting` / `storage_full` / `not_ready` / `internal` | as for «send» |

Then `GET papers`: a row in `waiting`, a few seconds later the records with `said: <id>`, the `line` and, when it changed the table of the car's state, that as a sentence in `table` (both on the first of several records: show them one under the other), or the row as `failed` with its `text`. A question, small talk, a thing to remember, harm: they end as such a `failed` row too, its `text` is the answer and its `kind` says so.

### `GET` and `POST /api/app/v1/me`

`{ "tone": "calm" | "own" | "mate", "adapt": true, "may": "ask" | null, "lines": [{ "id": "<12 hex>", "text": "Обычная валюта: RSD" }] }`. `may: "ask"`: the time to ask once whether he may be talked to more simply; any `POST` of a `tone` ends it for good, the calm one too.

`POST` with one or more of `{"tone":"own"}`, `{"adapt":false}`, `{"forget":["<id>"]}`, `{"forget":"all"}`: 200, the same object as it is now, with `ok`. 422 `bad_value`, never, with `field`; 400 `bad_request` for an empty body; 429 `too_many_changes`; 503 `not_ready`. Forgetting what is not there is no error.

### Known, and reading

An id is **known** when its manifest stands in `tg/in/up`, or `papers/uploads.json` has it (60 days), or a job in a readable `tg/out/papers.json` has it as `up`.
A known id never gets a refusal and never a second job: the phone repeats «send» until it is answered, whatever happened in between.

**Reading** is looked at in the bridge's `tg/out/status.json`. `reading_off`: there is none, or it is over 15 minutes old, or Telegram is off (`on`), or there is no Claude key
(`papers.on`): the phone keeps the paper and tries later, so nothing piles up on a server that would not read it. `month_limit`: the month's Claude money is at
`RECV_CLAUDE_USD`, for the app and the bot alike. A key that Claude refuses or that is no key (`papers.why` `key`): `reading_off` too since 0.50.0, with the words of `state.why`.
An empty account, a model that is not there: the paper **is** taken and waits like a photo, for as long as it takes.

### Bounds

| what | bound |
|---|---|
| a JPEG / a PDF / pages / the note / the «send» body | 4 MiB / 15 MiB / 10, a PDF only alone / 500 characters / 4096 bytes; the bridge checks again (7 MB a picture, 8000 pixels a side, 60 000 tokens a PDF) |
| pages in flight | one a phone, two in all; a body is streamed to the disk, never held in memory. One whose body stops coming for 60 s is cut off (nothing kept, the slot free): a phone's path may die without a word. One that keeps coming has 15 minutes (0.50.0; before: the server's 120 s and a bare 400), then 429 `busy` |
| «send», `paper/say` and `say` in flight | one a phone, two in all: each takes a turn in the one queue that also makes the trips' messages |
| «send» and `paper/say` | 30 in any 24 hours, all phones together; counted from the server's own files, so a restart resets nothing |
| `say` | 60 in any 24 hours, counted the same way and apart; 1000 characters, 16 KiB |
| not read yet | 20 papers, words among them |
| changes by hand (`paper/ok`, `set`, `say`, `delete`, `me`, `health/mark`) | 60 a minute a phone; in memory |
| `tg/in/up` | 256 MiB and 400 files |
| free disk | `RECV_MIN_FREE` + 512 MiB |
| pages that no «send» followed / papers and words that the bridge never took | the oldest of over 24 hours go when `tg/in/up` is half full (the phone has them yet) / stay until they are read or he deletes them |
| Claude | 3 billed requests a paper; the month under `RECV_CLAUDE_USD`, one limit for the app and the bot |
| the list of all papers (`papers/index.json`) | 28 MiB; corrections by hand stop at 20 MiB, so a new paper always has room |
| a known id / a failed row | 60 days / 7 days |
| the proxy | 16 MB for `/api/app/v1/upload/page` (`Caddyfile`; an own nginx: README), 2 MB for every other path; 120 s a request, a page 15 minutes |

So a phone's key in the wrong hands can at most: change and delete the papers (the photos with them; only the server's backup brings those back), add 30 a day and 60 things said (to be deleted in the app or on the
site; nothing in Telegram tells of them), read what is remembered of him and change it, use up the month's limit (a receipt is 3 to 7 cents), fill 256 MiB, and keep the owner's own phone from sending until that phone is taken away on «Машины».
«Отключить» ends the key at once; what the phone handed over before is still read.

On the disk (`lib/report_uploads.js`, `lib/report_store.js`): `tg/in/up/<id>-<i>.<jpg|pdf>` and, written last by «send», the manifest `tg/in/up/<id>.json`; the bridge
only reads there. The receiver removes both once the paper is filed, or has failed and its pages, or the words of a typed correction, lie in `papers/unread`, after it wrote the id into `papers/uploads.json`. More: PAPERS.md «From the app».

## The table of the car's state

Since 0.43.0 («Техсостояние»; how it is counted: HEALTH.md). An older receiver answers 404 `not_found`: show no table. The words are the server's and ready to show. Made-up answers with every state:
`node tools/health_check.js --answers=FILE` (`get.<car>`, `mark.<case>`); with the car's card, `node tools/intervals_check.js --answers=FILE` (`get`, `card`, `mark`).

### `GET /api/app/v1/health?car=`

As «Reading»; without `car`, or with one that is not there, the car that drove last. Before the first trip the table is empty and `car` is null. Members may be added, none goes away or changes its type.

| member | |
|---|---|
| `rev` | send it back with a mark |
| `today` | the server's day, `YYYY-MM-DD`. For «Отметить: сделано» fill in `today` and `odo.km` |
| `head` | one ready sentence for the top and for «Машина»: «Пора: масло; скоро: страховка и ещё 1», «Ничего не просрочено»; it knows of the saved faults and says nothing calm beside one that should not be put off |
| `counts` | `{ due, soon }`: the badge is `due` (or both, your choice). Muted rows are counted |
| `odo` | `{ km, date, src: 'trips'\|'bmw' }` or null; `monthKm`: km a month or null |
| `bmw` | `{ text }` or null: BMW's nearest service of any kind (BMW does not say which work) |
| `visit` | `{ text, km\|null, date\|null, paper }` or null: the workshop's own next visit when it is the term of no row («Сервис ждёт на следующее обслуживание: …»): small, beside `bmw` |
| `groups` | `[{ id, name }]` in order; a row names its `group` |
| `rows` | **already sorted**: due, soon, the rest by group, `none` last. Fold those with `state: 'none'` («Нет данных · 7») |
| `hidden` | `[{ id, name }]`: rows he put away; «Вернуть» = `hide` with `on: false` |
| `card` | since 0.45.0: what car it is, below; null before the first trip |
| `asks` | at most 3 `{ id, paper, kind: 'where'\|'fitted'\|'done'\|'never', text, options: [{ label, mark }] }`: a question the paper left open («Какие колодки?», «Куплено … Уже поставили?», «Это сделали?»). A tap sends `mark` as it is plus `id` and `rev`. `never` (0.45.0, `paper` null): «Масло в коробке: записей о замене нет. Меняли?»; an option with `open: "done"` and `row` opens your own «сделано» for that row instead, and its `mark` is not sent (an app that does not know `open` may send it: the question goes) |

#### The car's card (`card`, since 0.45.0)
`{ title|null, facts: [string], by: 'owner'|'bmw'|'papers'|null, byText|null, values, own, from, ask|null, askField|null, askOptions: [{ label, set }], rev }`
- `title` null: the car is not known («Какая у вас машина?»). `facts`: ready words for beside it («полный привод», «автомат», «2022»); `byText`: «по данным BMW».
- `values`, `own` (only what he said himself) and `from` (whose word each value is, as `by`) have all ten members: `make`, `model`, `series`, `engine` (strings), `year`, `kw` (integers), `power` `petrol|diesel|hybrid|electric`, `gear` `auto|dct|cvt|manual|none`, `turbo`, `awd` (booleans); null: not known.
- `ask`: one question that would make a term better («Какая коробка?»), `askField` the member it is about; a tap on one of `askOptions` sends its `set` as it is; «не знаю» is `skip: askField`.

#### A row
- `state`: `due` «пора», `soon` «скоро», `ok` «в норме», `none` «нет данных», `age`: done once, and no term is known (discs, tyres): `stateText` is null, show no word and no
  colour, only how long ago. Treat an unknown state as `age`.
- `last`: null or `{ date|null, dateEst, km|null, kmEst, agoKm|null, agoDays|null, text, agoText|null }`. `text` and `agoText` are ready to show; «≈» is in them already.
- `next`: null or `{ km|null, date|null, leftKm|null, leftDays|null, est, by, byText, text, about|null, aboutText|null }`. `km` is the odometer at which it is due, `left…` below 0: overdue.
  `by`: `owner`, `paper`, `bmw`, `car` (0.45.0: counted for this very car), `usual`; show `byText` in the opened row. `usual` is our default and never BMW's word. `about` (`YYYY-MM`): when the kilometres will be driven, only
  when that comes before the date.
  With `usual` write «обычно до …», never «просрочено», and not in the warning colour. `leftKm` is null with a `km` when the odometer is unknown or older than 60 days: the first of `notes` says so; with no date either the state is `age`.
- `fromNew` (0.45.0): true: no record of it, counted from the factory; `last` is null, `next` is there and the first of `notes` says it. When that is over: `state` `soon`, `soft`, `leftKm` and `leftDays` null, `next.text` «с завода срок был на 60 000 км».
- `also`: null or what the others say, one or two sentences («BMW считает: через 6 400 км или в октябре 2027»): small and grey.
- `notes`: `[string]`, sentences to show in the opened row (the first may stand in the list). `facts`: `[{ label, text }]`, little lines («Сейчас» «стоят на машине с 14.11.2026»).
- `interval`: `{ km|null, months|null, by: 'owner'|'car'|'usual'|null, text, why|null, parts: [string], can, usual: { km, months, by: 'car'|'usual' }|null }`: `text` and `why` explain where the term comes from; `parts` (0.45.0): the reasons one by one, for `car`; `usual`: what stands once his own is put away. `can: false`: no
  interval here, it ends on a day (`until: true`): «Отметить: сделано» then also offers «Действует до».
- `seasons: true` (the row «Смена колёс»): «сделано» offers «летние / зимние / всесезонные» (`set`).
- `mute`: reminders are off for this row. `soft: true`: said by less than a real term (our default against BMW or against a paper with kilometres alone, a workshop's advice, an entry of the car's fault memory): no reminder comes; draw it the same, with the first of `notes` under the name.
- `advice`: `YYYY-MM-DD` or null: a workshop's advice that still stands: offer «Проверили, ещё ходит» (`checked`).
- `history`: newest first, at most 40: `{ kind, kindText, date|null, dateEst, dateText, km|null, kmEst, kmText|null, part|null, sum|null, cur|null, sumText|null, seller|null, set|null, src, papers: [id], mark|null }`.
  - `kind`: `done`, `part` (a top-up, the filter alone), `bought` (**not** fitted as far as we know), `advised`, `checked`, `unsure`. Only `done` is «сделано»; show `kindText` for every other.
  - `papers`: ids of `GET /api/app/v1/papers`, the pages are there. Two ids: two papers of one visit, or the receipt for the part and the work.
  - `mark`: the id of his own mark when this line came from it: offer «Отменить» (`undo`). `src`: `owner` or `paper`.
  - `sum`: of this work's lines only, not of the whole paper; null when the paper does not split it.

### `POST /api/app/v1/health/mark?car=`

Without `?car=` and with two cars or more (since 0.50.0) the change is about the table that this phone got last from `GET health` without `?car=`: what he sees, also when the other car has driven since. Better name the car: `car` stands in every table. `car/card` likewise.

`Authorization: Bearer <key>`, `Content-Type: application/json`, at most 4096 bytes. What he marks himself; it is on the server's disk before the answer.

`id`: 32 lower-case hex, made before the first try and the same in every try. `rev`: of the answer he was looking at. One of `row: "oil"` or `rows: ["pads_front", "pads_rear"]` (at most 4; since 0.45.0 at most 8 for `interval`).

| `do` | members | |
|---|---|---|
| `done` | `date` (`YYYY-MM-DD`, needed without `paper`), `km` or null (then it is taken from the trips), `next: { km, date }` optional («Действует до»), `set` optional: `summer` `winter` `all`, `paper` optional | with `paper`: «this paper was about this row», date and km are the paper's unless given; also turns a `bought` into done |
| `checked` | `date` | looked at and still good: ends a workshop's advice before that day; moves nothing else |
| `interval` | `km` (500-300 000) or null, `months` (1-240) or null | both null: his own is put away, what we count stands again. Only km given means only km: no months. `keep: "months"` (or `"km"`) beside the other number: for several rows that differ in it, each keeps what it has now |
| `hide` | `on: true\|false`; or `ask: "<id of asks>"` | puts a row away / brings it back; an ask: do not ask again |
| `mute` | `on: true\|false` | |
| `undo` | `of: "<id of a mark>"` | takes back any mark; `mark` in the answer to it is the id to keep for «Отменить» |

Answers:

| status | body |
|---|---|
| 201 | `{ ok, rev, said, mark, health }`: `said` is a ready line for the toast; `health` is the whole new table: replace yours. No `mark` after `undo`, nor after «Менял» without a date, which keeps nothing |
| 200 | the same with `known: true`, `said: null`: this `id` was taken before, or the mark was undone already. Treat as success |
| 400 `bad_mark` / 404 `no_row`, `no_paper`, `no_mark` | our bug, or an app newer than the server; `retry: never` |
| 409 `changed` | with `health`: the same row was marked elsewhere since `rev`. Show the new table, let him look, send again with a **new** `id` |
| 422 `bad_value` | `field` (`date`, `km`, `months`, `next`, `set`, `on`, `row`; `car`: no `?car=`, the server knows two cars or more, and this phone has not been given a table without `?car=` since the server's start, or `rev` is ahead of that table, since 0.50.0) and `text` in Russian to show at the field |

And the usual ones: 401, 404 `no_reports` (later: no trips yet, or `?car=` names a car that is not there: a mark never goes to another one), 413 `too_large`, 415 `bad_content_type`, 429 `busy` (backoff; one count with the changes of papers, 60 a minute a phone; since 0.50.0 over 30 `undo` in 24 hours is a 429 `bad_value`, backoff, with `field` `do` and a `text` to show: its Retry-After is hours), 422 `bad_value` with `row` when the car has 1000 marks and none of them may go (a «Больше не спрошу» goes by itself, a work never does), 503 `not_ready`, 500 `internal`. A mark needs
a connection; a try that got no answer is repeated with the same `id`.

### `POST /api/app/v1/car/card?car=`

Since 0.45.0; an older receiver answers 404 `not_found` and has no `card`. What he says of the car itself. Headers, size, pace and the usual answers as for a mark.

`{ id, rev, set: { <member>: value|null }, skip? }`: `id` as for a mark, `rev` of `card` (not the table's), `set` only the members that change; null: back to what we find out ourselves. `skip: "power"|"turbo"|"gear"|"awd"`: that question is not asked again; then `set` may be missing.
Bounds: `make` 24 and `model` 40 characters, `series` 16, `engine` 24, no VIN in any, `year` 1950 to next year, `kw` 10 to 1500.

| status | body |
|---|---|
| 201 | `{ ok, rev, said, health }`: `said` «Записал: автомат, 285 кВт. Сроки пересчитал»; `health` is the whole new table |
| 200 | the same with `known: true`, `said: null`: this `id` was taken before |
| 400 `bad_card` | no `id` or `rev`, no such member, nothing to change |
| 409 `changed` | with `health`: one of these members was changed elsewhere since `rev` |
| 422 `bad_value` | `field` (the member) and `text` in Russian to show at the field |

### On a paper

`GET /api/app/v1/papers`: each paper has `table`, what it (or his last change of it) changed in the table, as a sentence («Обновил: масло. Дальше: масло обычно через 9 000 км или до 01.12.2027») or null: for its card; of a photo with several papers the first has it. It also has `until`, the
last day of an insurance, an inspection or a vignette in words («09.01.2027») or null, and the same in `edit` as `YYYY-MM-DD`: a field of `paper/set` like the others, null: it is not on the paper.
The 200 of `paper/set` and `paper/delete` has `health`: that sentence for this very change, or null.

## Never logged

The code, a key, a phone's name; of a paper its id, its note, a file's name or type, anything read from it or typed over it; of something said the words, their length, its id, the tone, a line that is remembered. A change's line (`app_paper`) has `kind` (`ok`, `set`, `say`, `delete`, `me`), `result` and `reason`, and for `ok` how many papers. A mark's (`app_health`) has `kind` (`done`, `hide`, …, `card`), `result` and `reason`: never of which row, which car, nor what was typed or answered. An upload's line (`app_upload`) has the address,
`kind` (`page`, `send`, or `say`: something said), `result` (`ok`, `known`, `refused`, `error`), the refusal's word in `reason`, the page's number or the count in `n`, and `bytes`; a refusal
is logged at most once a minute a word.

This is about the lines of the receiver and the bridge. A proxy in front keeps a log of its own, and a page's address carries the paper's id (`?id=`), as a photo's
carries its file (`paper?f=`): Caddy as shipped has no access log, and the lines of its own (a 502 while the receiver restarts) are written without the address (`Caddyfile`: `format
filter`); an own nginx writes every request line unless told not to (`access_log off;`, as in the README's example). The id opens nothing without a key.
