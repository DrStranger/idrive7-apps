# Receiver HTTP API v1

Cat Clusters 0.29.0 «Самописец» (trip recorder): what the car (`shared/rec_upload.js`) and the receiver
(`server/receiver.js`) agree on. The segment format itself is `shared/rec_format.js`, the same file on both sides.
Receiver 0.31.0 adds the camera packs (`/api/v1/cams*`, the pack format `shared/cams_pack.js`, server/CAMS.md); the car
reads them from Cat Clusters 0.33 on.
The owner's phone app has paths of its own with keys of its own (`/api/app/v1/*`, receiver 0.39.0): server/APP.md. Since
0.40.0 it can send a paper there (two POSTs, their words and bounds: APP.md «Sending a paper»); the rules of this
page about errors, bodies and addresses hold for them too.
Receiver 0.44.0 adds the owner's own dashboards (`/api/v1/dash*`, server/DASH.md); the car reads them from Cat Clusters 0.40.0 on.
Receiver 0.46.0 adds what the car reads out of its own fault memory (`/api/v1/faults`, server/CARDATA.md «What the car reads itself»); 0.48.0 adds to its answer why a code has no words,
and, only where the owner has switched it on, `/api/v1/faults/pack` (CARDATA.md «The private pack»).
Receiver 0.49.0 knows Cat Link beside Cat Clusters («Two apps in one car»), names what it has in the ping (`features`) and gives the cameras of a bought base
only to a car marked «моя машина» (`/api/v1/cams`). No answer lost a field or a status; a car that was paired before the update gets what it got.
Receiver 0.50.0 bounds what one key, one address or one stranger can take from the others. New for a car are only 503 `busy` and `keys_unread` and a 507 for its part of the space, all with words it knows.

## Two apps in one car

A car may have two apps that talk to the server, Cat Clusters and Cat Link. Each pairs by itself, with a key of its own and the same `car`; the owner sees both keys on
the car's page, each with its app's name and version. They come from the `User-Agent` of any request with the key, also of `/api/v1/pair`, the last one heard:

    cat-clusters/0.46.0 node/v8.16.2
    cat-link/0.1.0 (cat-clusters/0.46.0)

In Cat Link's the part in brackets is the Cat Clusters of that car, when there is one: «Приборы» goes by it (DASH.md «Which car»). Any other `User-Agent` works too and changes nothing. A
key of a server before 0.49.0 counts as Cat Clusters' until its app says otherwise.

**Copies.** Both apps may record one drive. A trip is a copy when at least 80 % of what it recorded, by `boot` and `mono_ms`, was recorded by longer trips of the same car too (longer: more minutes recorded, a hole
is not counted); that their wall clocks (`off_ms`) differ by more than 10 minutes at one moment of one boot cannot be, so such two are not. Two that share less both count: no minute that only one of them has is
lost, those that both have are counted twice. The longer one counts, the shorter is «копия»: it stays where it is, can be
opened, downloaded and deleted, and is in no sum, no record, no history, no report and no message. A segment without a `boot` is never compared and counts as the trip's own. It is worked out from what is there and written nowhere: when the longer trip
is deleted, the shorter one counts. The answer to an upload does not depend on it.

## Common rules

**Base URL.** `https://host[:port][prefix]`, for example `https://rec.example.com`. Always HTTPS, never a raw IP address.
The car runs Node 8.16.2 (OpenSSL 1.0.2): the server must offer TLS 1.2 with ECDHE-AES-GCM ciphers and a certificate
chain that ends at ISRG Root X1 (server/Caddyfile does this).

**Errors** are JSON: `{"ok":false,"error":"<code>","retry":"never|later|backoff"}`, sometimes with `detail`, `line` or
`field`. With `later` and `backoff` there is a `Retry-After` header in seconds. The car obeys `retry`:

| retry | the car |
|---|---|
| `never` | the segment is refused for good: `markBad`, go on with the next one |
| `later` | pause all uploads for Retry-After (default 1800 s); keep the segment |
| `backoff` | keep the segment, back off 5 s doubling to 300 s, at least Retry-After (capped at 3600 s) |

An answer without JSON (an error page of a proxy in front) is judged by its status: 2xx success; 400, 411, 413, 415,
422 never; 401, 403 later; anything else backoff.

**Auth.** `Authorization: Bearer <key>`. The car's key is 32 random bytes in base64url without padding (43 characters);
the server accepts 16-256 characters of `[A-Za-z0-9_-]`. The server never sees the key before it is used: pairing
sends only `key_sha256`, the **lower-case hex SHA-256 of the key's 43 ASCII characters** (the text in the header, not
the 32 raw bytes). The server keeps only that hash.

**Bodies.** An error found before the body is read (a bad key, a bad header, a limit) still reads and drops a body of
at most the cap (1 MiB) before answering, so the car sees the status rather than a reset connection, and the
keep-alive socket stays usable. A `Content-Length` over the cap is answered at once with 413 and `Connection: close`.

**A key that ends meanwhile.** A key is asked again when the body has come in (since 0.50.0): one that was ended while its body was on the way gets the
401 of a key that is not known, and nothing is stored or changed.

**Client address.** The address used by the limits is the peer's, or, with `RECV_TRUST_PROXY=1` and a private peer
(Caddy or nginx on the same host or Docker network), the **rightmost** `X-Forwarded-For` entry: the one our own proxy
added. Entries a client puts in front of it are ignored.

**Failure limiter.** Per address (kind `bearer`): 20 *different* wrong keys within 10 min block the API for that
address for 15 min: `429 too_many_failures` (backoff, Retry-After = the seconds left). A key that is known is not held up by it (since 0.50.0; also one
that waits for the owner's yes): only wrong ones and requests without one. The same
stale key asked again and again counts once; a request without a key is not a failure. The web page's login counts
its own failures apart (below, «Login»), so the car's stale key never locks the owner's phone out of the page (they
share the hotspot's address), and the other way round. `/api/*` never reads a cookie.

## POST /api/v1/segments

One closed segment, the file exactly as stored on the car (`NNNNNNNN_<trip>_SSSSSS.csv.gz`).

| header | value |
|---|---|
| `Authorization` | `Bearer <key>` |
| `Content-Type` | `application/gzip` (`application/x-gzip` also taken) |
| `Content-Length` | 1..1048576 (`RECV_MAX_BODY`); no chunked bodies |
| `X-Car-Id` | `^[a-z0-9][a-z0-9-]{0,31}$`, the key's own car |
| `X-Trip-Id` | `^[A-Za-z0-9][A-Za-z0-9-]{5,63}$`; since 0.49.0 not `prices`, `wheels`, `health` or `records`, capitals or not (KEEP.md) |
| `X-Seq` | `^(0|[1-9]\d{0,5})$` |
| `X-Sha256` | 64 hex characters: the SHA-256 of the body |
| `X-Rec-Format` | `1` |
| `User-Agent` | `cat-clusters/<app version> node/<node version>` or `cat-link/<app version> (cat-clusters/<its version>)` («Two apps in one car»; optional, logged nowhere) |

What the server does, in order: the key; the headers; the car's limits; the disk; the body, read with its cap and
hashed on the way; the sha; its turn (one body is unpacked at a time, those of the logs too); gunzip with a 16 MiB cap; the cells counted, at most a million; `rec_format.parseSegment`; the meta's `car`, `trip` and `seq`
must equal the headers; the data file is written atomically, then its summary, then the trip's `trip.json`; the answer.

| status | body | retry | the car |
|---|---|---|---|
| 201 | `{"ok":true,"stored":"new","rows":600,"warnings":[...]}` | | markSent |
| 200 | `{"ok":true,"stored":"duplicate"}`: the same seq with the same sha (or the same as a kept variant) | | markSent |
| 201 | `{"ok":true,"stored":"variant","rows":..,"warnings":[...]}`: the same seq, other bytes, kept as `SSSSSS~<sha8>` | | markSent |
| 400 | `bad_header` (`detail`: the header, or `content-length` for 0) | never | markBad |
| 401 | `no_token` / `bad_token` | later, 1800 | pause, state `refused` |
| 503 | `keys_unread` (0.50.0: `keys.json` is there and cannot be read now, so nobody can say whether the key is good; every request with a car's key, and `/api/v1/pair`) | backoff, 300 | wait |
| 403 | `wrong_car` (X-Car-Id is not the key's car) | later, 1800 | pause |
| 403 | `pending` (the key waits for «Принять») | later, 60 | pause |
| 409 | `too_many_variants` (3 other versions of this seq are kept already) | never | markBad |
| 411 | `length_required` | never | markBad |
| 413 | `too_large` (`maxBody`), `Connection: close` | never | markBad |
| 415 | `bad_content_type` | never | markBad |
| 422 | `bad_checksum` | never | markBad |
| 422 | `not_gzip` | never | markBad |
| 422 | `bad_csv` (`detail`: rec_format's error code, `meta_mismatch`, or `too_big` over 16 MiB unpacked or, since 0.50.0, over a million cells, rows x columns; `line`, `field`) | never | markBad |
| 422 | `format_unsupported` (X-Rec-Format or the meta's `v` is newer than this server) | later, 86400 | keep |
| 429 | `rate_limited` (the car's limits) | backoff, Retry-After | wait |
| 429 | `too_many_failures` (the failure limiter) | backoff, Retry-After | wait |
| 507 | `storage_full` (`RECV_MAX_BYTES` reached, since 0.50.0 also this car's part of it, «Limits»; or less than `RECV_MIN_FREE` on the disk) | later, 3600 | keep, state `full` |
| 500 | `internal` | backoff, 30 | keep |
| 503 | `shutting_down` (the receiver is stopping) | backoff, 5 | keep |
| 503 | `busy` (since 0.50.0: two bodies of this car, or eight of all cars, are being unpacked or wait for it) | backoff, 5 | keep |
| network, TLS, timeout | | backoff 5 to 300 s | keep |

`warnings` are rec_format's: `[{code, col?, n, row?}]`, codes only (`cell`, `meta`, `rows`, `cols`, `crlf`,
`mono_order`), never a cell's text. A malformed cell is kept empty; the segment is still taken.

Since app 0.31.0 the meta may carry `runs`, the car's own finished 0-100 and 80-120 since the segment before (at most
8, each `{k, t, m0, m1, n, hz, gap, q, mode, g0, g1}`, checked by `rec_format.cleanRun` against `rec_format.RUN`; `m0`
may lie in an earlier segment of the same boot). The stored `.csv.gz` keeps them as sent; read back
(`rec_format.parseSegment`), a bad run, or `runs` that is not a list, is left out with a `meta` warning
(`col: "runs"`), and the upload is still 201. Format 1 stays 1, and a receiver older than 0.31 drops the field. The
segment's summary `.json` does not list them; the trip report takes them since receiver 0.31.1 (server/REPORTS.md
«Runs»).

## POST /api/v1/pair (no auth)

Pairing works **only while the owner has opened it**: «Открыть сопряжение на 10 минут» on `/cars`. The window closes
after 10 min or at the first «Принять».

Body, `Content-Type: application/json`, at most 4 KiB:

```json
{"car":"car-3f9a2c","key_sha256":"<64 lower-case hex>","app":"0.29.0"}
```

`car` matches `X-Car-Id`'s pattern, `app` is `^[0-9.]{1,16}$`. Anything else is `400 bad_pair` and nothing is stored.

| status | body | retry | the car |
|---|---|---|---|
| 201 | `{"ok":true,"code":"482193","ttl_s":600}` | | shows the code as «482 193», state `pairing`; asking again with the same key gives the same code and the time left |
| 200 | `{"ok":true,"approved":true}`: this key is already approved for this car | | paired |
| 400 | `bad_pair` | never | (a bug) |
| 403 | `pairing_closed`: the owner has not opened pairing | later, 10 | ask again in 10 s while the car's page is open |
| 403 | `pairing_off`: `RECV_PAIR=off` | later, 3600 | |
| 403 | `wrong_car`: the key is approved for another car id | later, 1800 | |
| 411 / 413 / 415 | `length_required` / `too_large` / `bad_content_type` | never | |
| 429 | `too_many_pending`: 30 pairings already wait | backoff, 60 | |
| 429 | `rate_limited`: 10 new codes from this address in 10 min | backoff, 60 | |

Only a request that would make a new code counts against the address: asking while pairing is closed, or for the code
the key already has, is never limited, so a car that keeps asking gets its code as soon as the owner opens pairing.
One pairing waits per address (an IPv4 address, an IPv6 /64): a new key from the same address replaces the one it had,
so whoever polls `/pair` holds one place at most and the owner's car, from another address, still gets its code. When all 30 wait and one network (an IPv4 /24, an IPv6 /48) has at least two more of them than the
network of a new one, its newest goes and the new one is taken (since 0.50.0); else 429.

Then the car asks `GET /api/v1/ping` every 10 s while its page is open, else every 60 s: 403 `pending` while it waits,
200 once the owner pressed «Принять», 401 when the code ran out (10 min) or was rejected: pair again, only while the
page is open.

**A car id the server knows already** (the car's data/ was wiped: same id from /etc/machine-id, new key) gets the new
key added to it, so its trips stay together. Its old keys stay until the owner presses «Отключить ключ».

## GET /api/v1/ping (Bearer)

- 200 `{"ok":true,"time":<server ms>,"car":"car-3f9a2c","format":1,"maxBody":1048576,"features":["trips.1","logs.1","cams.1","faults.1","dash.1"]}`; `features`
  (0.49.0): what this server has, each name with the version of its requests: segments, logs, the camera base, the car's faults, its own dashboards. What is
  switched off (`RECV_CAMS`, `RECV_DASH`) is not named; an older server sends no `features`; a name a car does not know means nothing to it
- 403 `pending` (later, 60) while the key waits for approval
- 401 `no_token` / `bad_token` (later, 1800)
- 429 `too_many_failures`

## POST /api/v1/logs (Bearer)

The car's app log, gzip: after a trip, one request per log (`cat_clusters.log`, `maps.log`), each with the part written since
the last one; an older app sends the whole file. Headers: `Authorization`, `Content-Type: application/gzip`,
`Content-Length` ≤ 1 MiB, `X-Car-Id` (the key's car), `X-Sha256` of the body, `X-Log-Name` matching
`^[A-Za-z0-9._-]{1,64}$`.

- 201 `{"ok":true,"stored":"20261215T083012345Z_cat_clusters.log.gz"}`; kept as
  `cars/<car>/logs/<utc>_<name>.gz` (`<utc>`: when it came); the newest five are on `/cars` for download. Kept per car: 60 MB
  in at most 2000 files. Only when that room is full the oldest go, at a new one or at the start; no log goes for its age (0.50.0; before:
  30 days by the server's clock). A file with another name is never touched.
- 400 `bad_header` (`detail`: the header), 401, 403 `wrong_car` / `pending`, 411, 413, 415, 422 `bad_checksum` /
  `not_gzip`, 429, 503 `busy`, 507: as for segments.

## GET /api/v1/cams/index (Bearer)

The camera packs the server has (server/CAMS.md). Counts against the car's limits like an upload.

- 200 `{"ok":true,"format":1,"on":true,"sets":[{"set":"balkans","serial":57,"etag":"\"57-1a2b3c4d\"","count":5120,"bytes":29657,"built":"2026-12-16T02:41:12.000Z"},...],"cc":{"RS":["warn",0],"FR":["zone",0],"NO":["warn",1],"DE":["off",0],...}}`.
  `cc`: every country's mode (`warn`, `zone`, `off`) and flags (bit 0: mobile zones may not be warned about there), as
  the owner set them on `/cams`. With `RECV_CAMS=off`: `"on":false` and no sets.
- Since 0.49.0 the sets are those of the car that asks. A car marked «моя машина» on `/cars` gets the packs with the cameras of the bases the owner bought; any other gets packs made
  without them (CAMS.md "Packs without the bought bases"), of the same names and shape, with `serial` and `etag` of their own. Not made yet: no sets, as on a server that has no base; the car keeps what it has.
- 401 `no_token` / `bad_token` (later, 1800), 403 `pending` (later, 60), 429 `too_many_failures` / `rate_limited`
  (backoff), 405 `method_not_allowed` (Allow: GET).

## GET /api/v1/cams?set=<set>&f=1 (Bearer)

One pack: `set` is a country in lower case (`rs`, `hr`, ...), `balkans` or `europe`; `f` the pack format the car reads
(1; missing means 1). Send `If-None-Match` with the ETag you have.

- 200: the body is the pack's gzip as stored (`Content-Type: application/gzip`), with `ETag: "<serial>-<sha8>"`,
  `X-Sha256` (hex SHA-256 of the body: check it before you keep the pack), `X-Cams-Serial`, `X-Cams-Count`,
  `Content-Length`. Unpack with a cap (`shared/cams_pack.js` `gunzipCapped`; 16 MiB, the format's 400 000 rows:
  `europe` of 12.2026 is about 0.5 MiB gzipped and 1.6 MiB unpacked) and read it with `decode()`. A country that is
  `off` is never in a pack; a `zone` country (France) has zones, never exact places. South Tyrol's checks of the day
  (`it_bz`, off by default) come only as `mobile_zone` rows of a `warn` country while the owner has them on, never as
  zones; `lic` names `it_bz` only in a pack that has them.
- 304 with the same `ETag`: `If-None-Match` names the current ETag (`W/"..."` and lists are accepted).
- 400 `bad_set` (never): `set` is not `^[a-z]{2}$`, `balkans` or `europe`; 400 `bad_request` (never): `f` is not a
  number.
- 404 `none_yet` (later, 3600): no such pack yet (the builder has not built it, the country has no data or is off),
  or `RECV_CAMS=off`; to a car without «моя машина» also while its packs are not made yet.
- 422 `format_unsupported` (later, 86400): `f` is newer than the server's packs.
- 401 / 403 `pending` / 429 / 405 (Allow: GET) as above.

## POST /api/v1/cams/marks (Bearer)

The driver's marks: «здесь камера», «камеры нет», «мобильный пост». They wait on `/cams` until the owner accepts or
rejects them; nothing is ever sent to OpenStreetMap. `Content-Type: application/json`, `Content-Length` ≤ 16 KiB (not
chunked), at most 50 marks:

```
{"marks":[{"id":"m-20261216-0001","t":1765880520000,"lat":44.814935,"lon":20.45028,"hdg":86,"kmh":52.3,
           "kind":"camera","k":123456789,"trip":"20261216-034500-ab12"}]}
```
`id` `^[a-z0-9-]{8,40}$`, unique for the car (sending the same id again is not an error); `t` UTC ms; `lat`, `lon`
degrees (kept to 6 decimals); `hdg` 0..359 or null; `kmh` 0..400; `kind` `camera` | `not_here` | `mobile`; `k`
(optional) the camera key `k` of the pack row the warning was about (for `not_here`); `trip` (optional) the trip id.

- 201 `{"ok":true,"stored":1,"dup":0}`.
- 400 `bad_marks` (never), `detail` names the field: `marks` (not JSON, no array, 0 or more than 50), `id`, `t`, `lat`,
  `lon`, `hdg`, `kmh`, `kind`, `k`, `trip`.
- 411 `length_required` (never), 413 `too_large` (never, `Connection: close`), 415 `bad_content_type` (never).
- 507 `marks_full` (later, 86400): the list holds 15 000 marks, or 2 000 marks already wait for the owner's decision and more than 200 of them are this car's
  (no car shuts the others out). A mark is named by its car and its `id`: two cars may use one id.
- 404 `none_yet` (later, 3600) with `RECV_CAMS=off`, and while the server cannot read the marks that it has (0.50.0): nothing is written over them, the car keeps its own.
- 401 / 403 `pending` / 429 `too_many_failures` / `rate_limited` / 405 (Allow: POST) as above.

## GET /api/v1/dash/index?f=1&h=<state>&e=<fault> (Bearer)

The dashboards the owner drew and sent to this car (server/DASH.md, since 0.44.0). Counts against the car's limits like an upload.

- 200 `{"ok":true,"format":1,"items":[{"id":"u_7k2m9q","rev":3,"sha":"<64 hex>","bytes":2006,"need":[],"name":"Ночная"}]}`, at most 12. The list is whole: what is
  not in it was deleted, and leaves the car at its next stop.
- `h` (optional): what the car has, `<6 characters of the id><o|s|r><rev>` joined by dots, at most 12 (`o` in the car, `s` chosen and past the trial, `r` refused); empty:
  none; missing: the last report stands. `e` (optional): the latest refusal, `<id>.<code>`. Neither changes the answer; a malformed one is dropped.
- 404 `none_yet` (later, 3600): the list cannot be given whole now; the car keeps what it has. 404 `not_found` (later, 3600): `RECV_DASH=off` or an older receiver.
- 400 `bad_request` (never): `f` is not a number; 422 `format_unsupported` (later, 86400): it is newer than 1.
- 401 / 403 `pending` / 429 / 405 (Allow: GET) as above.

## GET /api/v1/dash?id=u_xxxxxx (Bearer)

One of them: the bytes that were checked when it was sent.

- 200: `Content-Type: application/json`, `ETag: "<sha>"`, `X-Sha256` (the `sha` of the list: check it before you keep the file), `Content-Length` (at most 64 KiB).
- 304 with the same `ETag`: `If-None-Match` names it.
- 400 `bad_id` (never): not `u_` and 6 of `a-z0-9`.
- 404 `none_yet` (later, 3600): this car has no such dashboard, or its file is damaged on the server.
- 422 / 401 / 403 `pending` / 429 / 405 (Allow: GET) as above.

## POST /api/v1/faults (Bearer)

What the car's app «Ошибки» read out of the control units (since 0.46.0; `server/lib/faults_car.js`). Data comes in and words go back: no answer of the server can make the car read or clear anything. Counts against the car's limits like an upload.

Headers: `X-Car-Id` as for a segment; `Content-Type: application/json`; `Content-Length` 1 to 65536; `X-Car-Now` (optional), the car's clock in ms when this is sent. One object, all of these members and no others:

```json
{"v":1,"at":1766692800000,"scope":"stored","units":[[18,"0A0B0C","ok"],[41,null,"refused"],[99,null,"silent"]],"list":[[18,"ABC001",9]],
 "cleared":{"at":1766692700000,"units":[18]}}
```

- `at`: the car's clock when the reading ended; the name of the reading. `scope`: `stored`, or `all` with the entries that were never stored.
- `units`: 1 to 128, each address (0-255) once: `[address, type, how]`. `type`: six hex digits in capitals (the unit's answer to `22 F1 50`) or null. `how`: `ok` answered (perhaps with nothing in it), `refused`, `silent`; at least one is `ok`.
- `list`: at most 1000, `[address, code, status]`, the address one of the `ok` units, the code six hex digits in capitals, each pair once; `status` the standard status byte. An entry named with any of bits 0-3, 5 or 7 stands in the memory, there now by bit 0; one that is only «not tested» (`0x50`) does not. It is gone when its unit answered and does not name it; in a `stored` reading that goes only for those that were pending or confirmed (bits 2, 3) before.
- `cleared`: null, or the last clear that the car remembers: when (not after `at`), and the units that confirmed it. Told again it is the same one.

- 200 `{"ok":true,"v":1,"stored":"new","texts":{"18:ABC001":{"ru":"…","sure":"known","care":"show","by":"table"}}}`. `stored`: `new`; `same`, this `at` is known; `older`, a later one is here: nothing was written then. `texts`: what the codes sent mean, only those that somebody has explained:
  `ru` one line of 300 characters at most, `sure` `known` or `likely`, `care` `soon`, `show` or null, `by` as in APP.md. The answer is at most 60 KiB: the entries that are there now go first, and `cut` says how many were left out.
  No dictionary to ask: with `same` and `older` there are words only for the codes that the car's memory here has already, and BMW's own words (`by` `bmw`) go out for 500 different codes of a car in a day; what is over that is in `cut`.
- Since 0.48.0 also `none`: `{"18:ABC001":"bmw"}`, the codes sent that got no text, and why: `bmw` the table of that very unit's type is in the owner's files and has no such code; `many` it has several texts and nothing to choose by; `soon` nobody knows it yet and the server is looking; `held` it has one, and there is no room for it in this
  answer or today; `server` it does not know (also when the files have no table for that unit). Absent when every code has its text. Asking again later is worth it for `soon` and `held` (Cat Clusters does so after 20 minutes, 2 and 12 hours).
- Since 0.48.0 also `pack`, only with `RECV_FAULT_PACK=on`: the tag of the private pack for this car's units, 16 hex digits, or `true`: it cannot be told now, keep what you have. Absent: none is offered, and the car throws away the one it has.
- 400 `bad_header` (never) with `detail`; 411, 413 `too_large` (64 KiB), 415 as above. 422 `bad_faults` (never): `detail` names the member that does not fit (`json`, `keys`, `v`, `at`, `scope`, `units`, `list`, `cleared`); a list that is wrong in one place is refused whole.
- 403 `wrong_car` (later, 1800): `X-Car-Id` is not the key's car. 401 / 403 `pending` / 405 (Allow: POST) as above.
- 404 `none_yet` (later, 3600): it cannot be written now. Not a 5xx, which would hold the car's trips back too.
- 429 `rate_limited` (backoff): the car's limits, or 30 new readings in 10 minutes.

## GET /api/v1/faults/pack (Bearer)

The private pack (since 0.48.0; off unless `RECV_FAULT_PACK=on`, CARDATA.md «The private pack»): BMW's texts, from the owner's own files, for the very types of unit that this car has told. Counts against the car's limits like an upload.

- 200 `application/octet-stream`, 3 MiB at most, `ETag: "<tag>"`: the form is in `shared/faults_pack.js`. 304 with `If-None-Match: "<tag>"`.
- 404 `none_yet` (later): switched off, no files, no unit told yet, or the car has had 6 packs or 96 different types of unit in a day (86400); or it cannot be made now (3600). 401 / 403 / 405 (Allow: GET) / 429 as above.

**The car's clock may be wrong** (`POST /api/v1/faults`). With `X-Car-Now` the time of the reading is ours less what lay between the two; without it `at` is taken when it can be true (not before 2026, not after now). When neither can be, the reading counts from the moment it came and never overrules BMW's list.

## GET /healthz (no auth)

`{"ok":true}`, or 503 `{"ok":false}` when the data folder cannot be written or the disk has less than
`RECV_MIN_FREE`. Nothing else is told. Refreshed every 30 s, so it is cheap. Docker's HEALTHCHECK uses it, and **the
car uses it as its keep-alive** (an iPhone hotspot drops a client after 90 s without traffic): every 60 s or less
while it has a lease, a server and an open trip, whatever its upload state. It is never limited or counted.

## Other answers

| status | body | retry |
|---|---|---|
| 404 | `not_found`: an unknown `/api/` path (a wrong prefix must never make the car drop segments) | later, 3600 |
| 405 | `method_not_allowed`, with `Allow` | later, 3600 |
| 400 | `bad_request`: a URL that cannot be parsed | never |

## Limits

| what | default |
|---|---|
| body | 1 MiB (`RECV_MAX_BODY`); unpacked 16 MiB; 36000 rows, 128 columns, lines ≤ 8 KiB (rec_format); since 0.50.0 a million cells, rows x columns (a car's minute has 77 000 at the most). A stored segment with more stays: the trip's table has it, the reports leave it out, and a summary of it that is missing is not made (`lib/trips.js` `parseWhole`) |
| per car | 4 uploads in flight; 20 requests/s, burst 200 (`rate_limited`); the camera routes, the dashboards and the fault memory count too |
| camera marks | 16 KiB and 50 marks a request; 2 000 waiting for the owner, 200 of a car beyond that (`marks_full`) |
| the car's fault memory | 64 KiB, 128 units and 1000 entries a reading; 30 new readings in 10 minutes a car; 1500 entries kept |
| all cars | 32 uploads in flight |
| unpacking | one body at a time, the segments that a report or a download reads again included, and one big answer or the work on a RaceBox file beside it (else two of these, `lib/turn.js` `memory`); 2 of a car and 8 of all cars there or waiting, then 503 `busy` |
| the space | `RECV_MAX_BYTES` for all; with several cars that have a key and something here the last tenth is not for one that has used more than its equal part while another has some of its own left; below 90 % nobody is refused, and one alone has all of it (since 0.50.0) |
| a segment's summary | a bucket a second up to 16384 buckets x columns (a car's minute has 7500 at most), longer buckets above; 2000 GPS points of each source |
| dashboards | 30 a car, 12 of them sent, 20 older versions each; a document 64 KiB, its form 96 KiB (server/DASH.md) |
| pairing | 30 pending, one per address (IPv6: per /64), shared by networks when full, 10 new codes per address per 10 min, a code lives 10 min, the window 10 min |
| variants | 3 per seq |
| the phone app (APP.md) | its key reads without a rate limit of its own; 20 different wrong keys from an address block it there for 15 min (kind `app`), but not a phone that is in |
| a paper from the phone app | a page 4 MiB (JPEG) or 15 MiB (one PDF), 10 pages, streamed to the disk; one page in flight a phone, two in all; 30 papers in 24 h for all phones; 20 not read yet; `tg/in/up` 256 MiB and 400 files, a part of each kept for every other phone (APP.md «Several phones»); free disk `RECV_MIN_FREE` + 512 MiB; read only while the month is under 80 % of `RECV_CLAUDE_USD` (APP.md «Bounds») |
| the proxy in front | 2 MB a body; 50 MB for `/racebox/upload`, 16 MB for `/api/app/v1/upload/page` (`Caddyfile`, README's nginx example) |
| Node | headers 20 s, a request 120 s, keep-alive 65 s |

## What the server keeps

```
RECV_DATA/keys.json                                    cars, sha256 of each key with its app and version, pending pairings (0600)
RECV_DATA/mine.json                                    the cars marked «моя машина» (0.49.0); none yet: made at the start, with every car the server knows
RECV_DATA/auth/owner.json                              the page's login and the password's scrypt hash, its generation (0600)
RECV_DATA/password_set.json                            a password was set by passwd.js once: the one in .env is not taken any more
RECV_DATA/auth/sessions.json                           the page's sessions: sha256 of each id, times, a device label (0600)
RECV_DATA/auth/close.json, closing.json                 only until the receiver has done it: passwd.js asks to end the phones, the chat (and the cars' keys), lib/logins.js
RECV_DATA/auth/lock                                    only while owner.json is written (passwd.js, a rehash): one writer at a time
RECV_DATA/cars/<car>/trips/<trip>/seg/SSSSSS.csv.gz    the segment exactly as uploaded, never changed
RECV_DATA/cars/<car>/trips/<trip>/seg/SSSSSS.json      its summary: meta, sha, per-column n/min/max/last, distance,
                                                       1 s min/max series (`step`: another length of a bucket in s,
                                                       only in one far longer than a car's), GPS points (1/s, real
                                                       samples only), G-G
RECV_DATA/cars/<car>/trips/<trip>/seg/SSSSSS~xxxxxxxx.*  another version of the same seq
RECV_DATA/cars/<car>/trips/<trip>/trip.json            derived, rebuilt from seg/*.json when missing
RECV_DATA/cars/<car>/logs/<utc>_<name>.gz              app logs: 60 MB and 2000 files a car, the oldest go when it is full
RECV_DATA/tmp/                                         writes in progress, emptied at start
RECV_DATA/cams/in/, cams/tmp-r/                        the receiver's: the owner's camera settings, own records, the car's marks
RECV_DATA/cams/out/                                    the camera builder's (cams container): caches, the base, the packs, status
RECV_DATA/reports/<car>/                               the receiver's: a report per trip, index, records, tyres, the last state
RECV_DATA/reports/tmp/                                 tmp of what the receiver writes in reports/ and tg/
RECV_DATA/phones.json                                  the phones of the app: sha256 of each key, a name, times (0600; 0.39.0, server/APP.md)
RECV_DATA/tg/in/, tg/queue/                            the receiver's: the binding code's hash, /status and /last texts, messages to send
RECV_DATA/tg/in/up/                                    the receiver's: the papers sent from the phone app, and what is said of them there (0.42.0), until the bridge has it (0.40.0); what is said instead of a paper (0.43.0, server/VOICE.md), until it is read; the bridge only reads here
RECV_DATA/tg/out/                                      the Telegram bridge's (tg container): status, the bound chat, what was sent, what was read of the owner's papers
RECV_DATA/papers/index.json, papers/files/             the owner's receipts and work orders: what was read, and the photos (0.38.0, server/PAPERS.md)
RECV_DATA/reports/bmw_said.json                        the receiver's: what Telegram was told last of the car left open (0.41.0, server/CARDATA.md)
RECV_DATA/cardata/in/                                  the receiver's: how often each of the owner's three BMW buttons was pressed; the helper only reads here
RECV_DATA/cardata/out/, cardata/tmp-c/                 BMW's helper's (cardata container): how the connection is, the car's values with BMW's times, the codes of its fault memory, what car it is (basic.json, 0.45.0); no VIN, no token
RECV_DATA/papers/marks.json                            what he marked himself in the table of the car's state, and the reminders told (0.43.0, server/HEALTH.md)
RECV_DATA/papers/cards.json                            what he said of the car itself: make, model, gearbox, … (0.45.0, server/HEALTH.md)
RECV_DATA/papers/up_by.json                            which phone sent a paper that is on its way or counts for the day
RECV_DATA/papers/uploads.json                          the ids of the app's papers that were handed to the bridge, 60 days: one sent again is known
RECV_DATA/dash/<car>/                                  the receiver's: the dashboards the owner drew (drafts, what was sent, older versions, what the car said of them; 0.44.0, server/DASH.md)
RECV_DATA/faults/<car>.json                            the receiver's: what the car read out of its own fault memory, which units answered, and its last clear (0.46.0, server/CARDATA.md)
RECV_DATA/dtc/in/, dtc/ru.idx                          the owner's own files with BMW's texts for the codes, when he has put them there, and our index of them (0.46.0, server/CARDATA.md); never in git, an image or a log
RECV_DATA/papers/me.json                               how the owner is talked to and at most 12 short lines that are remembered of him (0.43.0, server/VOICE.md)
```

Every file is written tmp (`wx`, 0600) → fsync → rename → fsync of the folder; folders are 0700. The trip pages read
only the summaries, and the CSV and GPX are streamed segment by segment, so a 3 h trip needs no more memory than a short
one. Derived views use each seq's first version; variants are kept and counted.

- `cams/` — the camera base. `cams/in/` is written by the receiver: `settings.json` (the owner's modes, sources,
  decisions), `manual.json` (own records), `marks.json` (the car's marks with the car id, time, place, heading, speed,
  and the owner's decisions; none of them goes by itself, a rejected or a returned one neither; at most 2 000 waiting and 15 000 in all, then the car keeps its new ones). `cams/out/` is
  written by the builder (`cams` container): per-source caches, the merged base per country, the packs (5 newest per
  set), status and summaries for `/cams`. No key, no trip, no password is in `cams/`.
- `reports/` — the receiver's alone (server/REPORTS.md): per car `index.json`, `<trip>.json` (distance, times, speeds,
  the runs with their conditions, temperatures, tyre pressures, warnings; no coordinates), `records.json`,
  `tyres.json` (the last 20 trips), `state.json` (odometer, range, fuel, tyres at the last switch-off). A report is
  made again from the segments whenever they change.
- `papers/` — the receiver's alone (server/PAPERS.md): `index.json` (the records: kind, date, seller, sums, works, the refuel a receipt belongs to) and
  `files/<n>-<i>.<ext>`, the photos and PDFs, until the owner deletes the paper. `uploads.json`: ids and times only, of the papers that came from the phone app and of what was said there. `me.json` (server/VOICE.md): the tone,
  the remembered lines, salted hashes of what was said once; none of his sentences.
  `marks.json`: the owner's own marks in «Техсостояние» per car; the table itself is counted anew each time and kept nowhere (server/HEALTH.md).
- `dash/` — the receiver's alone (server/DASH.md): per car the drafts, the sent files byte for byte as the car gets them, up to 20 older versions of each, and `index.json` with
  what the car said last (ids, revs, a code of a refusal). Only what the owner drew and named himself.
- `tg/` — the Telegram bridge's exchange with the receiver: `in/control.json` (the SHA-256 of the binding code, never
  the code), `in/answers.json` (the texts of /status and /last), `queue/` (messages waiting, deleted once sent or
  refused), `out/` (written by the bridge: its status, the bound chat's id, the last 200 sends without their text, `papers.json` and `papers/` with the
  owner's photos and what Claude read there, 60 days). The bot's token and the Claude key are in no file. `in/up/` (written by the receiver): the pages and
  the manifest of a paper sent from the phone app (server/APP.md), as the phone sent them, from «send» until the bridge's job has its own copies or has
  ended; the bridge reads it and deletes nothing there. Pages that no «send» followed go after 24 hours when they take half of the room, a paper or words that the bridge never took stay.
  Something said is there too, in his own words and nowhere else, until it is read (server/VOICE.md): leave `tg/in/up` out of a backup.
- `cardata/` — BMW's helper's exchange with the receiver (server/CARDATA.md): `in/control.json` (three counters), `out/status.json` (the state of the connection, its times, BMW's
  code for the owner while he is asked to approve), `out/state.json` (31 values at most, each with BMW's time; never a place). BMW's tokens are in `bmw-keys/`, outside `RECV_DATA`: the receiver cannot read them.

**utc back-fill:** a segment written before the car's clock was set (meta `clock` `unset`), or by a clock that was more than a day
ahead of the moment it came here (since 0.50.0), takes `off_ms` from the nearest segment (by seq) of the same trip and boot whose clock was set; with none, the trip's time is unknown.

## The web page (login page and session cookie, since 0.34.0)

`/` trips, `/t/<car>/<trip>` a trip, `/t/<car>/<trip>.csv` (`?excel=1`: `;`, decimal commas, BOM, CRLF, and
`fresh` as `0x<hex>`: bare, Excel would read a mask like `00000000000000e5` as a number and lose its bits),
`/t/<car>/<trip>.gpx`, `/cars` pairing and keys, `/cars/<car>/logs/<file>`, `/cams` the camera base, `/car` the tyres
and the fuel (0.35.0), `/papers` the receipts and work orders (0.38.0; a page of one: `/ui/papers/<file>`), `/records` the records, `/tg` Telegram, `/dash` the owner's own dashboards (0.44.0). Its POSTs (`/cars/open`, `close`, `approve`, `reject`, `revoke`; `/cams/modes`,
`sources`, `refresh`, `accept_held`, `manual_add`, `manual_del`, `mark_accept`, `mark_reject`, `unhide` (each with `car` beside the mark's `id`), `marks_reject` (`car`: all that wait from it); `/car/wheels` (`car`, `before`), `/car/wheels-undo` (`car`, `set`), `/bmw/connect`, `/bmw/disconnect`, `/bmw/refresh` (no field; back to `/car`), `/papers/delete` (`id`), `/dash/send`, `copy`, `rename`, `delete` (`id`; DASH.md), `/tg/code`,
`unbind`, `test`) must come from the page itself: `Sec-Fetch-Site: same-origin`, or an `Origin` naming this host,
else 403; a module's form is `application/x-www-form-urlencoded` of at most 4096 bytes (`/dash/save`, a draft from the page: `multipart/form-data` of at most 96 KiB, answered with JSON, DASH.md). Every one also carries the
session's CSRF token (below), else 403 and nothing is done. Two take and answer JSON alone, at most 4096 bytes, with the token in `x-csrf-token`: `/ui/api/health/mark` and `/ui/api/car/card` (0.45.0), the app's bodies and
answers (APP.md), `health` with `cars` as its GET has it; no `?car=` while two cars or more are known 422 `bad_value` with `field: "car"`; another type 415, too long 413, no login 401. `/ui/api/keep/delete` and `/ui/api/keep/export` (0.49.0) are such ones too, and `/data/import` takes an archive: «All of it» below. The merged CSV's header is `utc_ms,time,mono_ms,fresh,` then every format-1 column in order, then
later columns sorted by name; `fresh` is re-numbered for that header.

### Login

The password is set on the server (README «Пароль»: `node server/lib/passwd.js`, or `RECV_UI_USER` / `RECV_UI_PASS`
read once, on the first start without `RECV_DATA/auth/owner.json`). A Basic `Authorization` header is never read.
While `RECV_DATA/auth` or a file in it cannot be read (a folder root owns after a restore), the form says «Нет доступа
к файлам пароля», every login is 401 and no session is honoured or ended; the receiver tries again by itself (every
2 s at most), so a `chown` needs no restart and the sessions are kept.

| Path | What |
|---|---|
| `GET /healthz`, `/api/*`, `GET /robots.txt` | public as before (`robots.txt`: `Disallow: /`) |
| `GET /login?next=` | the form (the site's look when built: `dist/login.html`, no script; else a plain one), and a cookie `__Host-cc_pre` (1 h) with the form's token; with a live session 303 to `next`. `?m=out`, `expired`, `changed` add a line |
| `POST /login` | `application/x-www-form-urlencoded`, at most 4096 bytes: `user`, `pass`, `_csrf` (the `__Host-cc_pre` cookie's value), `next`; same origin only. Right: 303 to `next` with `__Host-cc_sid`, the pre cookie cleared. Wrong: 401 and the form again; 429 with `Retry-After` when blocked or more than 10 a minute; 403 for a stale form or another site; 503 `Retry-After: 2` when the checks queue is full |
| `POST /logins/others` | `_csrf` or `x-csrf-token`, same origin (0.50.0): every session but this one ends, 303 to `/cars?m=others`. `GET /ui/api/logins`: `{ message, logins: [{ ua, created, seen, me }] }`, a coarse device, never an address |
| `POST /logout` | `_csrf` in the form (or `x-csrf-token`), same origin: that session ends, 303 to `/login?m=out` with `Clear-Site-Data: "cache"`; `GET` is 405 |
| `GET /ui/assets/*`, `/ui/<icon>.svg` (`.png`, `.ico`) | the built page's files and icons, public (the login page needs them; no data) |

`next` is a path on this site only (no `//`, no `/login`, at most 512 characters), else `/`.

**The session.** `__Host-cc_sid`: 32 random bytes in base64url; `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`,
`Max-Age` the shorter of 30 days and what is left of 90. The server keeps only its SHA-256 (`auth/sessions.json`). A
visit after 24 h gets a new id on whatever answer it gets (the old one works 120 s more, and each answer to it sets
the new id again, so one lost answer does not end the session). A replaced id that comes after its 120 s is a copy of the cookie: since
0.50.0 it ends that session, for both, with a note in Telegram; the answer is that of an id nobody knows. A visit renews the 30 days;
after 90 days a new login. A new password (or `passwd.js --logout-all`) ends every session, and since 0.50.0
every phone, the Telegram chat and the codes that wait, with `--cars` the keys of the cars too (lib/logins.js, within 2 s or before the first
request of the next start); at most 20 sessions are kept.

**Without a session:**

| request | answer |
|---|---|
| `GET` of a page or a download | 303 to `/login?next=<the path>` (`&m=expired` or `m=changed` when the cookie's session ended that way; that cookie cleared) |
| `GET /ui/api/*` | 401 `{"error":"login"}` (the new page then goes to `/login?next=`) |
| a link from another site (`Sec-Fetch-Site: cross-site`, no cookie sent by `SameSite=Strict`) | 200, a one-hop page that opens the same address from this site, so a live session's cookie goes along |
| `POST` of a form | 401, the page «Нужен вход» with a link to log in and come back |
| `POST /racebox/upload`, `POST /dash/save`, `POST /data/import` | 401 at once, `Connection: close`, the file never read |

**CSRF.** Every POST behind the login carries the session's token: the `x-csrf-token` header (the new page; it reads
the token from `/ui/api/app` and, on a 403, reads it again and retries once) or the form's `_csrf` field (the old
pages: the server puts it in every `<form method="post">` it sends; a RaceBox upload as the first part, read before
the file's first byte). Missing or wrong: 403, nothing done, the file never read. The token lives as long as its
session.

**Login limiter** (its own, apart from the car's): 10 *different* wrong logins from one address (IPv6: its /64) within
15 min block that address for 15 min, the right password included; at most 10 `POST /login` a minute per address and
20 per IPv6 /48, and after 1000 wrong ones of a /48 in a day one every 3 min till the day is over; a login already found wrong in the last 15 min is refused without checking. `passwd.js --unlock`
clears the blocks. More than 200 wrong logins in an hour, each held against the password (an empty or a refused one is
no guess), are logged (`login_storm`) and told in Telegram at most once a day; there is no
global lock. A new login is told in Telegram too (the device and the time, never the address). The log names the
events (`login_ok`, `login_failed`, `blocked`, `logout`, `csrf_refused`) with the address, never the password, a
cookie, a session id, a token or `next`. What anybody can cause without a key (`auth_failed`, `csrf_refused`, a refused
`phone_pair`, the car's `blocked`) is one line a minute per address with the count of the others (`n`), and at most 30 lines a
minute in all; those past it are one line, `refused_more` (lib/log.js).

### The new look (same login)

The page in `server/web` (React, Tailwind, shadcn/ui), built into `server/web/dist` and served by `lib/ui_web.js` on
the old pages' paths: `/`, `/t/<car>/<trip>`, `/car`, `/papers`, `/cars`, `/records`, `/tg`, `/cams`, `/racebox`, `/racebox/<car>/<id>`, `/car/health`, `/dash`, `/dash/<id>`
answer its `index.html` with its own CSP (scripts, fonts and `fetch` from this site only, no inline script, never
framed); `/ui/assets/<file>` are its hashed files, cached for a year; `/ui/<screen>` redirects to `/<screen>`. The old
pages answer instead with `?old=1` (a cookie `cc_view=old` keeps the wish until `?old=0`) and whenever there is no
build: `dist/` is `RECV_WEB_DIR`, else `server/web/dist` under `NODE_ENV=production` (the image); without it `/ui/`
answers 503 saying how to build it. The downloads (`.csv`, `.gpx`, `.vbo`, logs) and every POST are the old pages'.

It reads JSON, GET only:

| Path | What |
|---|---|
| `/ui/api/app` | version, `RECV_TZ`, which modules there are, pairings waiting, the session's CSRF token (`csrf`) and the login name (`user`) |
| `/ui/api/trips?p=N` | the trips page by page, newest first (`copy`, only on a copy: the trip that is counted instead); disk use; `total`, the month and the km per day for 14 days, without the copies |
| `/ui/api/trip?car=&trip=[&more=1]` | one trip (`copies`: the other app's recordings of the same drive that are not counted because this one is): its figures, the charts' 600 columns, G-G, the report (with `modes`: the drive modes' shares, or null; `refuels`: each with its words and the tank that ended there, often none), the RaceBox files that cover it, the track (`pts` in metres from its own corner for the drawing without a map, `ll` the same points' latitude and longitude for the map, `osm` the first point for «на карте»), `copy` (the trip that is counted instead, or null; a copy's `report` is null), `view.by` (the app that recorded it); `more=1`: the other sensors' charts |
| `/ui/api/thumbs?car=&trips=a,b` | the list's pictures, up to 50 trips: 48 speeds and the track's shape in 0..100 (no coordinates) |
| `/ui/api/cars?m=`, `/ui/api/tg?m=` | pairing and keys, `message` and `warn` (it says that something went wrong; that the keys cannot be read is said whatever `m` is), `rest`: cars without a key and a trip of which something else lies here (each key's app `name`, its version `app`, and `cc`, the Cat Clusters that Cat Link names; a car's `mine`: «моя машина», set by the form `/cars/mine` with `car` and `on` 1 or 0); Telegram (`papers`: whether photos are read, as `state` of `/ui/api/papers`); `m`: the message code a button's redirect carries |
| `/ui/api/car[?car=][&m=]` | «Состояние»: the tyres at 20 °C against their own habit, the trips' pressures, the fuel level, the current and the closed tanks, `counting`: the old trips still to be counted after an update, `service`: the last works by the papers and when the next are due, or null (its shape: PAPERS.md «Pages and API»; the rest: the top of `lib/car_health.js`), `bmw`: the block «По данным BMW», null on the page of another car than the one that drove last (its shape: CARDATA.md «Pages and API»); without `car`, or with one that has no reports, the car that drove last |
| `/ui/api/health[?car=]` | «Техсостояние» (0.43.0): what was done to the car and what is due: the app's `GET /api/app/v1/health` (APP.md «The table of the car's state») and `cars`, the cars to choose from. It is only read here; he marks in the phone app. 404 `no_reports`: the reports module is not there |
| `/ui/api/papers[?m=]` | «Документы»: `state` (is it on, why not, the month's cost), `totals` per year and kind, `papers` newest first with their pages' links, `message` (the shape: PAPERS.md «Pages and API») |
| `/ui/papers/<n>-<i>.<ext>` | a photo or PDF of a paper: `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `private, no-store`, a PDF as an attachment; 404 for any other name |
| `/ui/api/records` | the records |
| `/ui/api/cams?m=` | «Камеры»: the old page's words (state, «Внимание», the file lines, the footer), every country and source, the marks with what their form offers, the owner's records, the hidden cameras, the packs |
| `/ui/api/dash[?car=][&m=]`, `/ui/api/dash/<id>[?rev=][&m=]` | «Приборы» (0.44.0): the cars to choose from and the dashboards of one with the state of each; one of them with its document and the checker's answer (DASH.md). 404 with `RECV_DASH=off` |
| `/ui/api/racebox?m=`, `/ui/api/racebox/file?car=&id=&m=` | «RaceBox»: the files; one file: its figures, the match in words, the charts' columns, its track in metres |
| `/ui/api/keep` | «Данные» (0.49.0): `n` (how many of what), `bytes`, `cars`, `phones`, `empty` and `why` (what there is), `unknown` (files no one knows: not in the archive), `aside` (broken files that were put aside: not in it either), `unread` (`{ n, list: [{ path, text }], text, checking }`: files that would go into the archive's folder `unread/`, the first 100; `text`: why there would be no archive at all, or null; `checking`: not all is looked at yet, ask again; `cut`: `{ n, names }`, recordings that end in the middle: they go along as they are; `name` in a row: the file in words), `names` (`{ unknown, aside, kept, left }`: those lists in words), `counting` (how many trips the reports still count), `kept` (names in `unread/` here), `waiting` (papers and things said that are not read yet: nor those), `broke` (null, or `{ at, text }`: why the last download was cut off), `last` (null, or what the last job could not do: `{ v, at, kind, what, left, n, undone }`, KEEP.md), `connected`, `room` |
| `/ui/tiles/<z>/<x>/<y>.png` | the map's tiles (OpenStreetMap, `RECV_TILES_URL`) through the receiver and its cache in `data/tiles` (`RECV_TILES_MAX_MB`): the provider asked with `catrec-tiles/<version> (+RECV_TILES_CONTACT or the site)` and the site's Referer, its cache headers honoured (7 days when none, an hour at least), an expired tile with `If-None-Match`; a 403/418/429 stops the asking for an hour. 404 for a tile that does not exist or `RECV_TILES=off`, 502/503 when the provider fails and nothing is cached (the page then draws the track alone) |

Its buttons post the very forms above (same checks, the CSRF token as `x-csrf-token`); the page reads the `m` code
from where the answer redirects. Without a session every `/ui/api/*` answers 401 `{"error":"login"}`, and
`/ui/tiles/*` and `/ui/papers/*` 303 to the login like a page.

## All of it: out, in, away

Since 0.49.0, behind the owner's login alone (KEEP.md: what is in the archive, what stays). A refusal is JSON `{"ok":false,"error":"<code>","text":"<for him>"}`.

| request | answer |
|---|---|
| `POST /ui/api/keep/export` | JSON `{ pass, keys: true \| false }`. 200 `{ ok, path, unread: { n, list } }`: `/data/export?t=<ticket>`, for one download within a minute; `keys`: with the hashes of the keys. 422 `wrong_pass`; 429 `too_fast`, `blocked` (`after`, seconds); 503 `no_pass`, `busy`; 409 `busy`, `too_many`; 500 `unreadable` (`text` names the file) |
| `GET /data/export?t=<ticket>` | 200 `application/x-tar`, `catkeep-<date>.tar`, no `Content-Length`; cut off when a file cannot be read. 403 a page without a good ticket; 409 a page, while another of the three runs; 303 to `/data` for a link on another site |
| `POST /data/import[?keys=1]` | the archive as `application/x-tar`, the token in `x-csrf-token`. 200 `{ ok, files, bytes, n, unread, keys, settings, here }` (`unread`: how many files it keeps in `unread/`). 409 `not_empty` (`why`: what there is), `busy`; 415 `bad_content_type`; 422 `archive` (`file`: which one, or absent; `why`: `format`, `newer`, `kind`, `name`, `twice`, `big`, `cut`, `sum`, `list`, `content`, `slow`); 507 `no_room`; 500 `internal`; 403 `csrf` |
| `POST /ui/api/keep/delete` | JSON `{ what: "all" \| "car" \| "trip", car, trip, pass, word: "УДАЛИТЬ" }`. 200 `{ ok, what, files, bytes, left }`; `left`: the names of what could not be removed. 422 `bad_word`, `wrong_pass`; 429 `too_fast`, `blocked` (`after`, seconds); 503 `no_pass`, `busy`; 404 `no_trip`, `no_car`; 409 `busy`; 400 `bad_request` |

While an import or a deletion is put in its place every other request gets 503 `shutting_down` (`backoff`, 5), as from a server that restarts.
