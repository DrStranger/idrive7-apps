# The phone app's API

Receiver 0.39.0, `server/lib/app_web.js`. The app reads; nothing of the car can be changed with a phone's key.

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
| 201 | `{"ok":true,"id":"<16 hex>","name":"iPhone","version":"0.39.0"}` | paired, the code is used up; Telegram says so |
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
| `/api/app/v1/papers` | `Papers`; a page's `href` is `/api/app/v1/paper?f=<file>` |
| `/api/app/v1/paper?f=` | that photo or PDF |

```
{ v: 1, now, tz, version, car, cars: [id], counting,
  fuel: { level_l, range_km, at, l100, tank_km }, odo: { km, at } | null,
  tyres: { enough, seen, verdict, wheels: { fl: { bar, raw, level }, fr, rl, rr } },
  oil: { ago, next, left, leftDays } | null,
  last: { car, trip, start, duration_ms, km } | null }
```

Times are ms, UTC. `bar` is at 20 °C, `raw` the car's own last reading. All of it is as of the end of the last trip that reached the server (`fuel.at`), not of now. No places in it: a widget
may show it on a locked phone.

## Never logged

The code, a key, a phone's name.
