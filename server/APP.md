# The phone app's API

Receiver 0.41.0, `server/lib/app_web.js`. A phone's key reads, and since 0.40.0 it adds papers («Sending a paper»): with them a fuel price and
service history, and Claude money within the bounds below. It changes and deletes nothing, opens nothing of the site, reaches no car and chooses no
file name.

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
the site does not end the phones: look at the list when the old one was stolen.

## Reading

`GET`, `Authorization: Bearer <key>`. 401 (`no_token`, `bad_token`, `retry: never`): this phone is not in any more, pair again. 429 as above. Shapes: `server/web/src/lib/types.ts`,
the very answers of the site; new fields may come, none goes away within v1.

| path | |
|---|---|
| `/api/app/v1/state?car=` | the first screen, below; without `car` the one that drove last |
| `/api/app/v1/trips?p=` | `Trips`: a page of the list, newest first |
| `/api/app/v1/trip?car=&trip=` (`&more=1`) | `Trip`: the numbers, the charts' columns, the track |
| `/api/app/v1/thumbs?car=&trips=a,b` | the list's little pictures |
| `/api/app/v1/car?car=` | `CarHealth`: «Состояние» |
| `/api/app/v1/records` | `Records` |
| `/api/app/v1/papers` | `Papers`; a page's `href` is `/api/app/v1/paper?f=<file>`. The app's answer alone also has `send` and `waiting` («Sending a paper») |
| `/api/app/v1/paper?f=` | that photo or PDF |

```
{ v: 1, now, tz, version, car, cars: [id], counting,
  fuel: { level_l, range_km, at, l100, tank_km }, odo: { km, at } | null,
  tyres: { enough, seen, verdict, wheels: { fl: { bar, raw, level }, fr, rl, rr } },
  oil: { ago, next, left, leftDays } | null,
  last: { car, trip, start, duration_ms, km } | null,
  bmw: { at, head, tone, sub, old, nums_at, fuel_l, fuel_pct, range_km, odo_km, tyres, volt, service, faults } | null }
```

Times are ms, UTC. `bar` is at 20 °C, `raw` the car's own last reading. All of it is as of the end of the last trip that reached the server (`fuel.at`), not of now,
except `bmw`, BMW's own last word with BMW's time (`at`). No places in it: a widget may show it on a locked phone.

`bmw` (since 0.41.0; `BmwCar` of `types.ts`, CARDATA.md) is absent (a receiver before 0.41), null (BMW not connected, or nothing heard yet), or an object: `at`, `nums_at` ms or null; `head`
(«Машина закрыта»), `tone` (`ok`, `warn`, `dim`) strings; `sub` a string or null; `old` null or `{ tone, title, text }`, `title` a string or null; `fuel_pct` is BMW's own and not of the tank's litres (9 l and 23 % at one moment, of 50): show it only without `fuel_l`; `fuel_l`, `fuel_pct`, `range_km`, `odo_km`, `volt`,
`faults` numbers or null; `tyres` `fl`, `fr`, `rl`, `rr`, each `{ bar, target }`, numbers or null, as the car shows them (not at 20 °C); `service` null or `{ text, late }`, a string and a boolean. New
members may come. How the connection is, BMW's code and the buttons are not in it. The app 0.2.0 shows nothing of it yet.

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
| 8 | room: `tg/in/up` with this page would be over 256 MiB or 400 files | 429 `too_many_waiting`, backoff 3600 |
| 9 | the disk: less free than `RECV_MIN_FREE` + 512 MiB | 507 `storage_full`, later 3600 |
| 10 | the body, streamed to the disk; cut off on the way: nothing is kept and nothing answered | |
| 11 | the first bytes: `FF D8 FF` of a JPEG, `%PDF-` at byte 0 of a PDF | 422 `bad_page`, never |
| 12 | known once more, the room once more, then the page is in its place | 201 `{"ok":true}`; it cannot be written: 500 `internal`, backoff 30 |

From row 3 on a refusal first reads the body away (up to the type's cap; for a type that is not known, up to the JPEG's), inside the slot, so that the
phone sees the word and not a reset connection. A `busy` for a body over 1 MiB closes the connection instead: no slot is held to read it away. The same
`(id, i)` once more before «send» replaces the page.

### `POST /api/app/v1/upload/send`

`Content-Type: application/json`, at most 4096 bytes: `{"id":"<id>","pages":3,"note":"масло, 42 310 км"}`. `pages`: 1 to 10. `note`: a string, null or
absent; it is kept as one line of at most 500 characters.

| status | body | meaning |
|---|---|---|
| 201 | `{"ok":true,"id":"<id>"}` | the manifest is on the disk: from here on the paper is the server's, the phone may forget it |
| 200 | `{"ok":true,"id":"<id>","known":true}` | taken before: the answer to every retry, looked at before anything else |
| 400 / 413 / 415 | `bad_upload` / `too_large` / `bad_content_type`, never | not that JSON; a PDF among several pages |
| 409 | `no_pages`, never, with `"missing":[2,3]` | those pages are not there: send them and ask again |
| 409 | `reading_off` (later 600) / `month_limit` (later 3600) | reading, below |
| 429 | `day_limit`, backoff, Retry-After: until the oldest of the day's 30 is 24 hours old | |
| 429 | `busy`, backoff, Retry-After 5 | another «send» is having its turn: one a phone, two in all. A known paper is answered before this |
| 429 | `too_many_waiting`, backoff 3600 | 20 papers are not read yet |
| 500 / 503 | `internal` (backoff 30) / `not_ready` (backoff 300) | |

### What `GET /api/app/v1/papers` says of it

Two fields that the site's `/ui/api/papers` does not have:

```
send:    { on: true | false, why: '<words>' | null, max: { pages: 10, jpeg: 4194304, pdf: 15728640, note: 500 } }
waiting: [{ id: '<id>', state: 'waiting' | 'failed', text: '<words>' | null, sentText: '24.12.2026 14:05', pages: 3 }]      newest first, at most 40
```

- `send.on`: a «send» of a new paper would be taken now; the app asks before every run. `why` when it would not, in lower-case Russian to stand after
  a colon: for `reading_off` the words of `state.why` («Telegram выключен», «мост Telegram не отвечает», «не задан ключ Claude (RECV_CLAUDE_KEY)»), and
  «чтение документов на сервере не настроено» when the bridge never ran; for the others
  «лимит на этот месяц исчерпан (RECV_CLAUDE_USD)», «из приложения в этом месяце больше не читаю: остаток лимита оставлен для фото в Telegram (RECV_CLAUDE_USD)»,
  «на сегодня достаточно: сервер берёт 30 документов в сутки», «на сервере уже много документов ждут чтения», «на сервере мало места», «сервер не может записать файлы».
- `waiting`: what was handed over and is no paper yet. `waiting`: not filed yet, `text` says what it waits for when the bridge said so («Claude сейчас
  не отвечает», …); `failed`: it could not be read, `text` says why («не вижу здесь чека или документа», …), shown for 7 days. The words are `lib/paper.js`
  `WAIT_RU` and `WHY_RU`. A row goes when the paper itself is in `papers` of the same answer: never both, for one answer there may be neither. A state the
  app does not know is drawn as `waiting`.

### Known, and reading

An id is **known** when its manifest stands in `tg/in/up`, or `papers/uploads.json` has it (60 days), or a job in a readable `tg/out/papers.json` has it as `up`.
A known id never gets a refusal and never a second job: the phone repeats «send» until it is answered, whatever happened in between.

**Reading** is looked at in the bridge's `tg/out/status.json`. `reading_off`: there is none, or it is over 15 minutes old, or Telegram is off (`on`), or there is no Claude key
(`papers.on`): the phone keeps the paper and tries later, so nothing piles up on a server that would not read it. `month_limit`: the month's Claude money is at
80 % of `RECV_CLAUDE_USD` or over; the last fifth is left to the photos sent in Telegram. A key that Claude refuses, an empty account, a model that is not there: the
paper **is** taken and waits like a photo.

### Bounds

| what | bound |
|---|---|
| a JPEG / a PDF / pages / the note / the «send» body | 4 MiB / 15 MiB / 10, a PDF only alone / 500 characters / 4096 bytes; the bridge checks again (7 MB a picture, 8000 pixels a side, 60 000 tokens a PDF) |
| pages in flight | one a phone, two in all; a body is streamed to the disk, never held in memory. One whose body stops coming for 60 s is cut off (nothing kept, the slot free): a phone's path may die without a word |
| «send» in flight | one a phone, two in all: each takes a turn in the one queue that also makes the trips' messages |
| «send» | 30 in any 24 hours, all phones together; counted from the server's own files, so a restart resets nothing |
| not read yet | 20 papers |
| `tg/in/up` | 256 MiB and 400 files |
| free disk | `RECV_MIN_FREE` + 512 MiB |
| pages that no «send» followed / a manifest the bridge never took | removed after 24 hours / after 14 days |
| Claude | 3 billed requests a paper; the app's papers only while the month is under 80 % of `RECV_CLAUDE_USD` |
| a known id / a failed row | 60 days / 7 days |
| the proxy | 16 MB for `/api/app/v1/upload/page` (`Caddyfile`; an own nginx: README), 2 MB for every other path; 120 s a request |

So a phone's key in the wrong hands can at most: add 30 papers a day (each answered in Telegram with «📱 Из приложения» when a chat is bound, each to be
deleted on the site), use 80 % of the month's limit, fill 256 MiB, and keep the owner's own phone from sending until that phone is taken away on «Машины».
«Отключить» ends the key at once; what the phone handed over before is still read.

On the disk (`lib/report_uploads.js`, `lib/report_store.js`): `tg/in/up/<id>-<i>.<jpg|pdf>` and, written last by «send», the manifest `tg/in/up/<id>.json`; the bridge
only reads there. The receiver removes both once the bridge's job has its own copies or has ended, after it wrote the id into `papers/uploads.json`. More: PAPERS.md «From the app».

## Never logged

The code, a key, a phone's name; of a paper its id, its note, a file's name or type, anything read from it. An upload's line (`app_upload`) has the address,
`kind` (`page` or `send`), `result` (`ok`, `known`, `refused`, `error`), the refusal's word in `reason`, the page's number or the count in `n`, and `bytes`; a refusal
is logged at most once a minute a word.

This is about the lines of the receiver and the bridge. A proxy in front keeps a log of its own, and a page's address carries the paper's id (`?id=`), as a photo's
carries its file (`paper?f=`): Caddy as shipped has no access log, but names the address in the error line of a 502 it makes itself (a page on its way while the receiver
restarts); an own nginx writes every request line unless told not to (`access_log off;` in that `location`, as in the README's example). The id opens nothing without a key.
