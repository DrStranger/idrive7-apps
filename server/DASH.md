# Own dashboards: drawn on the site, loaded into the car

Since receiver 0.44.0 (the car's half: Cat Clusters 0.40.0). The owner draws a dashboard on «Приборы» (`/dash`), presses
«Отправить в машину», and the car takes it the next time it asks. This file is what the server, the page and the car agree on; it is for
whoever changes that code. The document itself (what may be in it) is `../docs/DASH_FORMAT.md` and `shared/dash/`: one checker, the same file in the browser, here and in
the car.

| part | file |
|---|---|
| the requests, the states of a card and their words | `lib/dash_web.js` (receiver.js `MODULE_FILES`) |
| the files, their versions, what a crash leaves | `lib/dash_store.js` |
| the document: sources, checker, cost, compiler | `../shared/dash/` |
| the page | `web/src/pages/dash*.tsx`, `web/src/dash/` |
| the car's half | `../shared/dash_job.js`, `../shared/user_dash.js` |
| tests | `../tools/dash_web_check.js` (Node 20+, offline, made-up documents only); the page's own arithmetic: `../tools/dash_edit_check.js` |

## The rules

- **The bytes a car gets are the bytes that were checked at «Отправить».** The document gets its `id` and `rev`, is written as text, read from
  that text again and checked and compiled so; those bytes are written once, as `<id>.sent.json`, and served as they are. A draft never reaches a car. Bytes that
  are no longer the ones that were sent (a damaged disk) are never served.
- **A document is a stranger's input**, also behind the login: at most 64 KB of text, no deeper than 16, no more than 8,192 values, no key
  `__proto__`, `constructor` or `prototype`; then the checker. A checker that throws refuses the document and nothing else happens.
- **A car's list is whole or it is not given.** What is missing from the list leaves the car at its next stop, so a file that cannot be read, a folder
  without rights or a broken `index.json` never shortens it: the car then gets 404 and keeps everything.
- A number of a sent version (`rev`) never goes back, and the id of a deleted dashboard is never used again.
- When a file is shown is the car's decision alone (at first only parked); nothing the server says makes the car draw.

## The car's requests (Bearer)

Both count against the car's limits like an upload. A car sees only its own folder: another car's dashboard is a 404.

### GET /api/v1/dash/index?f=1&h=<state>&e=<fault>

200 `{"ok":true,"format":1,"items":[{"id":"u_7k2m9q","rev":3,"sha":"<64 hex>","bytes":2006,"need":[],"name":"Ночная"}]}`: the dashboards
that were sent, at most 12. `sha` is the SHA-256 of the file's bytes, `bytes` their number, `need` the features a file asks for.

- `h` (optional): what the car has, at most 12 items joined by dots, each `<the 6 characters of the id><letter><rev>`: `o` in the car, `s` chosen and
  past the trial, `r` refused: `7k2m9qs3.aa11bbo1`. An empty `h=` says the car has none; without `h` the last report stands. A report that is not of this form is
  dropped whole, the list is answered all the same.
- `e` (optional): the latest refusal, `<id>.<code>`: `u_7k2m9q.heavy` (the id with or without `u_`; the code is `[a-z0-9_-]{1,32}`).
- 422 `format_unsupported` (later, 86400): `f` is newer than 1; 400 `bad_request` (never): not a number.
- 404 `none_yet` (later, 3600): the list cannot be given whole now. 404 `not_found` (later, 3600): `RECV_DASH=off`, or a receiver before 0.44.0.
- 401, 403 `pending`, 429, 405 as everywhere (API.md).

The longest line the car can send is 178 characters; its link allows 200.

### GET /api/v1/dash?id=u_xxxxxx

200: the file, `Content-Type: application/json`, `ETag: "<sha>"`, `X-Sha256: <sha>`, `Content-Length`. The same `sha` as in the list.

- 304 when `If-None-Match` names it.
- 400 `bad_id` (never): not `u_` and 6 of `a-z0-9`. 404 `none_yet` (later, 3600): no such dashboard for this car, or its file cannot be read.

## The page's requests (the owner's session)

Every POST: same origin and the session's CSRF token (API.md «CSRF»).

### GET /ui/api/dash[?car=<car>][&m=<code>]

```
{ car: 'car-3f9a2c',                    // whose dashboards these are; '' while no car is paired (the drafts then wait for the first one)
  cars: [{ car, paired, seen, asked, app, canDraw }],     // to choose from. seen: when any request of the car came last (ms or null);
                                        // asked: when it asked for dashboards last; app: its Cat Clusters ('0.40.0') or null;
                                        // canDraw: true, false (its app is too old), null (not known)
  needApp: '0.40.0',                    // the first Cat Clusters that draws these
  max: { all: 30, sent: 12, versions: 20, bytes: 65536 },
  message: { code, tone, text } | null, // what the last button did (?m=); tone: 'warn' or 'muted', as on «Камеры»
  trouble: string | null,               // the folder cannot be read or written: what to do on the server
  leaving: 0,                           // dashboards deleted here that the car still has: they go at its next stop
  items: [ <card>, ... ] }              // newest change first
```

A card:

```
{ id, name, n, at, bytes,               // n: the draft's number, +1 at each change; at: when it changed (ms)
  ok, errors, share,                    // may it be sent; how many things stand against it; the load, 0..1+ (null: not counted)
  thumb,                                // the document's own little picture, a data: address, or null
  from,                                 // the template's id or null
  state, text,                          // the table below; text: the whole line for a person
  why,                                  // the code of the car's refusal, or null
  needApp,                              // state 'update': the version it needs, else null
  edited,                               // the draft differs from what was sent
  sent: { rev, at, bytes } | null }
```

| `state` | when | `text` |
|---|---|---|
| `nocar` | no paired car | Сначала привяжите машину |
| `draft` | never sent | Черновик |
| `update` | sent, and the car's app is older than the file needs | Обновите Cat Clusters до 0.40.0 |
| `sent` | sent, the car has not taken it | Отправлено, ждёт машину · машина была на связи 25.12 в 05:31 |
| `car` | the car has these bytes | В машине |
| `on` | chosen there and past the trial | На приборах |
| `old` | the car has an older version | Новая версия ждёт машину |
| `refused` | the car refused these bytes | Машина отказалась: слишком тяжёлые |

### GET /ui/api/dash/<id>[?rev=<n>][&m=<code>]

The card's fields, and `car` (an item of `cars` above), `needApp`, `max`, `message`, `trouble`, `doc` (the document), `check` (the checker's own answer:
`{ ok, errors, warnings, cost }`), `versions: [{ rev, at, bytes }]` (what was sent before, newest first). With `rev` the document and its check
are those of that version (the one in the car too); the card stays the draft's. 404 `{"error":"not_found"}`.

### POST /dash/save

`multipart/form-data`, at most 96 KB: `id`, `base`, `car` (before or after the file), and the part `file`: the document as JSON text, at most 64 KB. The
session's token goes in the header `x-csrf-token` only: it is looked at before the body is.

- `id`: `u_` and 6 of `a-z0-9`. One the server does not know, with `base` 0, is a new dashboard under that id: so the page saves a new one and «сохранить
  копией», for a second try after a lost answer then makes no second dashboard. Empty: the server picks one. The server writes `id` and `rev` into the document itself. An id that was deleted once is a 410.
- `base`: the `n` this page has, 0 for a new one. `car`: only for a new one with several cars; else the car that drove last.

A draft is kept also when the checker is against it (the owner is in the middle of drawing); it only cannot be sent. Answers, JSON:

| status | body |
|---|---|
| 200 | `{"ok":true,"id","car","n","at","check"}` |
| 400 | `{"ok":false,"error":"bad_request","text"}`: a field is missing or malformed |
| 403 | the page «Запрос отклонён» or `{"ok":false,"error":"csrf","text"}` |
| 409 | `{"ok":false,"error":"newer","n","at","text"}`: another tab saved after this one opened. Saving the very same document again is a 200, whatever the `base`: a page that got no answer sends that document once more before a newer one |
| 410 | `{"ok":false,"error":"gone","text"}`: deleted meanwhile; save it under a new `id` to keep it |
| 413 | `{"ok":false,"error":"too_large","text"}` |
| 422 | `{"ok":false,"error":"bad_document","detail","text"}`: not a document at all (`detail`: `json`, `type`, `format`, `depth`, `values`, `key`, `number`); `{"ok":false,"error":"full","text"}`: there are 30 already |
| 507 | `{"ok":false,"error":"storage","text"}`: the disk is full or the folder has no rights; what was saved before is untouched |

### POST /dash/send, /dash/copy, /dash/rename, /dash/delete

Forms as everywhere on the site: `id`; `send` may carry `n` (the draft the page shows: another one is `e_newer`), `rename` carries `name` (1-24
characters). The answer is a 303 to `/dash/<id>?m=<code>` (`copy`: the new id; `delete`: `/dash?m=deleted`); the words of a code come with the next
`GET /ui/api/dash...?m=<code>` as `message`.

| code | when |
|---|---|
| `sent`, `same` | the car will take it at its next question; nothing changed since the last time |
| `copied`, `renamed`, `deleted` | |
| `e_check` | the checker is against it: open it |
| `e_newer` | the draft is not the one the page showed |
| `e_nocar` | no paired car |
| `e_car_full` | 12 were sent already: delete one (a copy stays a draft) |
| `e_full` | there are 30 already |
| `e_name`, `e_gone`, `e_rev`, `e_storage`, `e_bad` | a bad name; deleted; 999 versions; the disk; anything else |

A name is 1-24 letters and digits as the checker takes them: the same rule as in the document. Drawing goes on whatever these say: a draft is a draft.

## Which car

A dashboard belongs to one car: it is in that car's folder and only that car's key gets it. The page shows the car that was heard last, and lets him choose when there
are several. While no car is paired the drafts are in the folder `_`; the first look at the page after a car was paired moves them to it. A car whose key was taken
away keeps its dashboards, they only cannot be sent.

The version of the car's Cat Clusters (`app`) is read off the `User-Agent` of any of its requests (`cat-clusters/0.40.0 node/v8.16.2`), so it is known before the car ever
asked for a dashboard. A car with Cat Link has a second key: its requests count by the Cat Clusters they name (`cat-link/0.1.0 (cat-clusters/0.46.0)`), never by Cat Link's own number (0.49.0). Sending to an app that is too old is allowed: the card says what to update, and the car takes the file after that.

## The files

```
RECV_DATA/dash/<car>/<id>.json             the draft: { v: 1, n, at, doc }
RECV_DATA/dash/<car>/<id>.sent.json        what was sent: the very bytes the car gets
RECV_DATA/dash/<car>/old/<id>.<rev>.json   what was sent before, all of it (a dashboard has at most 999 revs)
RECV_DATA/dash/<car>/index.json            { v: 1, asked, h, gone, sent }: what the car said last (of a refused file also why), the ids deleted, and of each sent file its rev, sum, name and time
RECV_DATA/dash/_/                          drafts of a time when no car was paired
```

Each file is written whole (tmp, fsync, rename), one change at a time. `index.json` is only a record: without it everything is found again in the files. What a power
cut leaves, by the order of the writes:

- «Отправить»: the version before goes to `old/`, then the new bytes take its place, then the record. Cut in between, the car has either the old version or the new one, whole.
- «Удалить»: the sent file first, then the draft, then the older ones, then the record. Cut in between, it is gone for the car and either still a draft here or gone altogether. Nothing is
  written before the files are away, so a full disk can be emptied from the page.
- A sent file that is damaged: the car's list still names it as it was, so the car keeps its copy; the file itself is a 404 until «Отправить» is pressed again, and the page says so.
- A draft that is damaged: what was sent becomes the draft again; when that is damaged too, the newest good one of `old/`. A damaged file is set aside as `<name>.broken`.

A backup is a copy of the folder, made at any time. One dashboard comes back by itself when its files are put into the folder and the receiver is restarted, also a deleted one. A server restored from an older one never repeats a `rev`: it goes on above the one the car reports.

## Off, and back to an older server

`RECV_DASH=off` (`.env`): the car's requests are 404 `not_found` like any unknown path, the pages and their data do not exist, the menu has no «Приборы»; the files stay. The same happens,
with a line in the log, when the image has no `shared/dash/`. The car keeps what it has: a 404 takes nothing away. Receiver 0.43.0 does not know the folder and leaves it alone.

## The log

`dash_open` (`n`), `dash_save` (`bytes`, `n` errors, `result`), `dash_action` (`name` of the button, `result`, `rev`), `dash_car` (`car`, `have`, `result`, `reason`), `dash_index`, `dash_file` (`car`, `status`,
`bytes`), `dash_adopt`, `dash_dir`, `dash_broken`, `dash_check`, `dash_compile`, `dash_load`. Never a dashboard's name, its id or a word of it.
