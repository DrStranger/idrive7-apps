# The car between trips, from BMW CarData

The car sends its trips when it has internet, and says nothing while it stands. BMW knows how it was left: locked or not, what is open, the fuel, the tyres. Since
receiver 0.41.0 a small helper asks BMW for that with the owner's own CarData client. «Состояние» has the block «По данным BMW», and Telegram gets a message when the car was
left unlocked or with something open. Where the car is, is never asked. Without a Client ID all of this is off and nothing is asked of BMW.
This file is for whoever changes that code; how the owner connects BMW is in README.md, «Данные BMW».

| part | files | runs in |
|---|---|---|
| the helper | `cardata/main.js` (settings, the login, the state machine, the loops, the two files), `cardata/bmw.js` (the only HTTPS client), `cardata/keys.js` (BMW's keys to our fields), `cardata/plan.js` (the quota and the schedule, pure), `cardata/mqtt.js` (one MQTT session over a socket it is given) | `cardata` (outbound to BMW only; sees `data/cardata` and `bmw-keys`) |
| the receiver's half | `lib/report_bmw.js` (reads the files, the block, the buttons, the warnings), `lib/bmw_state.js` (what of the files is believed; the decisions, pure), `lib/bmw_text.js` (every word the owner reads), `lib/faults.js` and `lib/fault_table.js` (what the saved faults are); made by `lib/report_web.js` | `receiver` (no request to BMW; never holds a token) |
| the page | `web/src/pages/car-bmw.tsx`, `car-faults.tsx`; the old look: `report_bmw.js html` | the browser |

```
customer.bmwgroup.com       <- https --+                 bmw-keys/keep.json            tokens, VIN, the ledger of requests: the helper's alone
api-cardata.bmwgroup.com    <- https --+-- cardata ----- data/cardata/out/status.json  how the connection is            --+
the stream, MQTT over TLS   <----------+           |     data/cardata/out/state.json   the car's values, BMW's times      |
                                                   +---- data/cardata/in/control.json  three counters: his buttons  <--+  |
                                                                                                                       |  v
                            «Состояние», the app  <---------------------------------------------------------------  receiver
                            Telegram  <-- tg <-- data/tg/queue/bmw-*.json  <------------------- a look every 60 s ------+
```

## Settings

All in `.env`.

| variable | default | read by | meaning |
|---|---|---|---|
| `RECV_BMW_CLIENT_ID` | (empty) | `cardata` only (compose empties it for the receiver, as it does the bot's token) | the Client ID of the owner's CarData client, 8 to 64 letters, digits and hyphens. Empty: off, not one request. Of another form: off too, the page says so, the value goes nowhere |
| `RECV_BMW_STREAM_HOST` | `customer.streaming-cardata.bmwgroup.com` | `cardata` | the stream's host as BMW's portal shows it. It must end in `.bmwgroup.com`: the ID token goes there. Anything else: the default, and `cardata_setting` in the log |
| `RECV_BMW_STREAM_PORT` | `9000` | `cardata` | its port, the same rule |
| `RECV_BMW_SERIES` | (empty) | the receiver | the car's series, `F40`, `G20`: goes with the question about codes that our table does not know («The saved faults»). Of another form: the receiver does not start and says so |
| `RECV_DTC` | (empty) | the receiver | the folder with the owner's own files of BMW's texts («The owner's own texts»). Empty: `data/dtc`; without the files nothing changes. `off`: not looked at. Anything else must be a whole path as the container sees it, or the receiver does not start |
| `RECV_FAULT_PACK` | (empty) | the receiver | `on`: the car's app «Ошибки» gets those texts for its own units as one file and keeps it («The private pack»). Anything else: off |
| `RECV_BMW_WARN_LOCK`, `RECV_BMW_WARN_OPEN` | `on` | the receiver | `off`: no «Машина не закрыта», no «Открыто: …» |
| `CARDATA_DATA`, `CARDATA_KEYS` | `/data/cardata`, `/keys` | `cardata` | set by compose |

A setting never stops the helper: a container that exits is started again for ever.

## What leaves the server

To BMW, over https and TLS with the usual certificate check, and to nobody else: the Client ID, the tokens BMW gave, the VIN (BMW told it to us) in the address of a poll, the id and the
name of our container of keys, and the 31 names below. Never a trip, a place, the site's address or anything the receiver knows.

**Never asked: where the car is.** No key under `currentLocation` is in the list; one that comes all the same, by an answer or by the stream, is dropped unseen, because only our own 31 names are
looked up. Nor are the texts of the services or BMW's picture of the car kept. Of the fault memory the addresses of the control units and the codes are (since 0.43.0, «The saved faults»), and nothing else of its text.

**What car it is** (since 0.45.0): one request more to `GET /customers/vehicles/{vin}/basicData`, two minutes after the first good poll, when no poll is due; again after 180 days, after 30 when BMW refused or knew nothing, after a day when nothing came of it. It counts against the quota and stands in the ledger like every
other. Of the answer the brand, the model's name, the body's and the engine's code, the drive train and the year of building are read (`lib/car_card.js` `ofBasic`), never the VIN, the options, the colour or the country. `out/basic.json`: `{ v, at, next, car, card }`, `car` the first 16 digits of a hash as in `faults.json`,
`card` the ten values of HEALTH.md «The car» or null. Which of the cars here it is, the receiver finds out by the odometer (HEALTH.md «Whose card is BMW's?»), and keeps in `reports/bmw_car.json`. Another VIN, or «Отключить BMW»: the file goes. The gearbox and the power are not in BMW's answer, `propulsionType` says nothing (`BE` on petrol cars), `driveTrain` is not the driven wheels but `CONV`, `PHEV` or `BEV`. A refusal or an odd answer changes nothing else: the
polls, the stream and the login go on.

## Authorization

OAuth's device flow with PKCE. «Подключить BMW» asks `customer.bmwgroup.com` for a code (`/gcdm/oauth/device/code`, scope `authenticate_user openid cardata:api:read cardata:streaming:read`); the page shows
the code and BMW's link; the owner confirms it at BMW under his own login. Meanwhile the helper asks `/gcdm/oauth/token` at the pace BMW named, until he confirms, declines or the code runs out. We never see his password.

- **The link** is shown only when it is https under `bmwgroup.com`, with no user, port or fragment, and holds neither the Client ID nor the device code. Else the page has the code alone and says where to look for the address.
- **The bounds**: 6 codes an hour, 20 s apart; 48 refreshes in 24 hours. Both are counted on the disk before the request.
- **The tokens**: access and ID token live an hour, the refresh token two weeks, and every refresh gives a new set. The new set is on the disk (fsync) before anything uses it. One refresh at a time, whoever asks: an API request that
  finds less than a minute left, or the stream when the tokens are 45 minutes old. A start asks for none while the ones on the disk are good.
- **The login is lost** (`lost`) when BMW refuses a refresh with one of OAuth's words (`invalid_grant`, `invalid_client`, `unauthorized_client`, `invalid_token`, `access_denied`), or with another word of OAuth's five times in a row
  (10 min, 1, 2, 3 h between them). A 4xx without such a word (a proxy's page), or with `temporarily_unavailable`, `server_error`, `slow_down`, is tried again every 3 h and is a loss only when the tokens are two days old. Telegram says it once. Silence, a 5xx, a 429, a page instead of JSON are never a loss: again after 5 s, 30 s, 2, 5, 15 min, then every 30 min (after a 429 as BMW says, 60 s to 6 h).
- **Another Client ID in `.env`**: the login belonged to the old one, it is forgotten at the start (`ready`, `changed`).
- **«Отключить BMW»**: the stream is closed, our container of keys deleted at BMW (once, best effort), then the tokens, the VIN and the container's id go from the disk in one write, and every broken copy (`keep.json.bad*`) with them. The ledger stays: BMW's day does not begin
  anew because we forgot. No request is known that takes the grant itself back; the owner deletes the client in BMW's portal.

| state | what it does | `why` |
|---|---|---|
| `off` | the pulse alone; with `kept: true` (a login of an earlier connection, or a broken copy of one, is still in the keys folder) it looks at the buttons like the others, and «Отключить BMW» takes the login off the disk; BMW is not asked, so the access itself he takes back in BMW's portal | `no_id`, `bad_id`, `keys_dir` |
| `ready` | waits for «Подключить BMW» | null, `expired`, `denied`, `refused`, `net`, `often`, `changed` |
| `wait` | the owner has a code to confirm | null |
| `on` | the start-up calls, the polls, the stream | null, `setup`, `no_car`, `many`, `denied`, `full`, `limit`, `net`, `quota` |
| `lost` | the pulse; the last values stay on the page, dimmed | null |

## The quota

BMW gives 50 requests a day. When its day turns, and whether a refused request counts, is not known, so the helper counts **any 24 hours** and never sends the fiftieth: all classes together at most 49, in a ledger on the disk
(`calls`), written before the request and never taken back. A count that cannot be saved is a request that is not sent.

| class | what | when | at most in 24 h |
|---|---|---|---|
| `p` | a regular poll of the values | every 36 minutes; every 3 hours with a proved stream; after a failure 5, 10, 20 minutes, then the regular pace | `p` and `e` together 44 |
| `e` | a poll because something happened: ten and a half minutes after the car was left open (never two within 30 minutes), or the proved stream fell silent for ten minutes after a trip | instead of waiting for the regular one | 3; 35 with a proved stream |
| `m` | «Обновить» | not within 2 minutes of a poll | 3 |
| `s` | the start-up calls: which car, our container of keys (found by its name, else made), a deletion | after a connect; again after a refusal | the rest |

Without the stream a day is 41 regular polls and 3 events, 44; with it 9 and 35, 44 again. The numbers hold across restarts, kills and a clock that is set.

| BMW's answer | then |
|---|---|
| 200 with `telematicData` | taken (the list of containers: also a bare list; `null`, `{}` or a 204 for «none») |
| 401 | one refresh, the same request once more (counted), then `denied` |
| 429, or `CU-429` with any status | `limit`: nothing before the next 00:05 UTC, an hour at least, 24 at most, or as `Retry-After` says |
| another 4xx | `denied`: 1, 2, 4, then every 6 hours, beginning with the container of keys (its id is kept, so that «Отключить BMW» can still delete it); «Обновить» tries at once |
| no answer, 5xx, a redirect (none is followed), over 1 MiB, not JSON | `net`: 5, 10, 20 minutes, then the regular pace; the values stay |

**The container of keys** is BMW's word for a list of keys. Ours is `catrec-state-1`; the number is `KEYS_V` and goes up with the list. Only names of exactly that pattern are ever deleted. BMW allows ten
(`full` when they are taken). **The car**: the one of which the account is the PRIMARY user. None: `no_car`; several: `many`, and no data at all, because the wrong car's «не закрыта» is worse than none.

## The stream

BMW pushes what the owner ticked in the portal over MQTT. `cardata/mqtt.js` is a small client of our own (no package): MQTT 3.1.1, clean session, TLS 1.3 only, one subscription.
`session(o)` is one socket from connect to close; its `done` resolves only after the socket's `close`, and the next one starts only then: so never two connections.

What BMW's documentation says: MQTT over TLS, the account's number as the user, the ID token as the password, the topic `<account>/<vin>`, one connection an account, a new one when the token has run out. What is **assumed** from how other
programs do it, and not confirmed: the host and port, version 3.1.1, the account's number as the client id, the message's JSON. Each has a way down: `.env`, the constant `PROTO`, two forms read in `keys.js fromStream`, and the polls,
which give everything the page shows without any stream.

- **The hour**: when the tokens are 45 minutes old, they are refreshed first, then the connection is changed. A refresh that fails leaves the old one up.
- **Proved.** A connection that is up proves nothing: the owner may have ticked the fuel alone. Only when it brought a lock, a door, a window or a lid does the pace go down to 3 hours. A poll that finds such a value changed while the stream was up and
  silent takes that back (`deaf`), and so does one that finds more kilometres when the stream has said nothing since the poll before. A value that we cannot read proves nothing.
- **What the page says of it** comes from two times in `status.json`: `msg`, a message of a form we know, though perhaps with none of our keys; `odd`, one that we could not read (`drop`, `json` or `shape`).
- **The waits.** A line that broke: 10 s doubling to 10 minutes, never two starts within 10 s; ten minutes up end the count, also when we changed the connection ourselves, and so does a new «Подключить BMW», which tries at once. «Not authorized» (CONNACK 4, 5), or thrown out six times shortly after it was let in: 60 s, 10, 30 minutes, 1, 2, 4,
  then every 6 hours, with one refresh at the first. Another refusal: the same from 10 minutes on. The first connection comes 30 s after a start.
- **The bounds**: a message over 256 KiB is counted off and never kept; 600 messages and 8 MiB a minute; a topic that is not our car is dropped.

## The keys and fields

A value without a usable time of BMW's (since 2020, at most 10 minutes ahead) does not exist. The newest time of a field wins, whichever way it came; an equal one changes nothing.

| BMW's key | field | taken as |
|---|---|---|
| `vehicle.cabin.door.lock.status` | `lock` | `SECURED`, `LOCKED`: `locked`; `UNLOCKED`: `unlocked`; `SELECTIVELOCKED`, `PARTIALLYLOCKED`, `PARTIALLOCKED`: `partly` |
| `vehicle.cabin.door.row1.driver.isOpen`, `vehicle.cabin.door.row1.passenger.isOpen`, `vehicle.cabin.door.row2.driver.isOpen`, `vehicle.cabin.door.row2.passenger.isOpen` | `door_fd`, `door_fp`, `door_rd`, `door_rp` | `CLOSED`, `FALSE`: `closed`; `OPEN`, `OPENED`, `TRUE`, `INTERMEDIATE`, `TILT`, `TILTED`, `OPENTILT`, `AJAR`: `open` |
| `vehicle.cabin.window.row1.driver.status`, `vehicle.cabin.window.row1.passenger.status`, `vehicle.cabin.window.row2.driver.status`, `vehicle.cabin.window.row2.passenger.status` | `win_fd`, `win_fp`, `win_rd`, `win_rp` | the same |
| `vehicle.body.trunk.isOpen`, `vehicle.body.trunk.door.isOpen` | `boot` | the same; the newer of the two |
| `vehicle.body.hood.isOpen` | `hood` | the same |
| `vehicle.isMoving`, `vehicle.drivetrain.engine.isIgnitionOn`, `vehicle.drivetrain.engine.isActive` | `moving`, `ignition`, `engine` | true or false; they only hold a warning back |
| `vehicle.drivetrain.fuelSystem.remainingFuel`, `vehicle.drivetrain.fuelSystem.level` | `fuel_l`, `fuel_pct` | 0..200 litres, 0..100 % |
| `vehicle.drivetrain.lastRemainingRange`, `vehicle.vehicle.travelledDistance` | `range_km`, `odo_km` | whole kilometres, 0..3000 and 0..2000000; miles are turned into them |
| `vehicle.chassis.axle.row1.wheel.left.tire.pressure`, `vehicle.chassis.axle.row1.wheel.right.tire.pressure`, `vehicle.chassis.axle.row2.wheel.left.tire.pressure`, `vehicle.chassis.axle.row2.wheel.right.tire.pressure` | `tyre_fl`, `tyre_fr`, `tyre_rl`, `tyre_rr` | bar, 0.5..5; from kPa or psi |
| the same four with `pressureTarget` in the place of `pressure` | `tyre_fl_t`, `tyre_fr_t`, `tyre_rl_t`, `tyre_rr_t` | the same: what the car itself wants there |
| `vehicle.electricalSystem.battery.voltage` | `volt` | 5..20 V |
| `vehicle.status.serviceDistance.next` | `service_km` | -100000..100000; below 0: overdue |
| `vehicle.status.conditionBasedServices` | `service_ym`, `cbs` | the earliest `YYYY-MM` of its list; and (0.43.0) its services one by one, at most 40: `{ id, code, ym, km, status }`, `code` our row of the table of the car's state (HEALTH.md) or null, `km` what is left, `status` `OK`, `PENDING`, `OVERDUE` or null. No description, title or text is kept |
| `vehicle.electronicControlUnit.diagnosticTroubleCodes.raw` | `dtc_n` | the count in its first tag, 0..999; its entries: «The saved faults» |

A word that is not known, or none: the field becomes null with BMW's time («BMW no longer knows», it can cause no warning), and the word itself is logged once a day when it is only capitals. A number with another unit or out of its range is dropped, the older one stays.
The same table of the 31 fields is in `lib/bmw_state.js`: the receiver believes no more than its own copy says, and `cardata_e2e_check` §2 holds the two together.

What the owner ticks for the stream: the lock, the doors, the windows, the boot and the bonnet for the warnings; `isMoving`, the ignition, the engine and the odometer so that none comes while he is in the car; the rest if he likes. **Never** a key with `currentLocation`.

## The files

```
data/cardata/                 the receiver's folder, mounted into cardata
  in/control.json             R  { v, at, connect_n, disconnect_n, refresh_n }: how often each button was pressed. in/ is mounted read-only
  out/status.json             C  { v, at, state, why, code, lost_n, applied, api, stream: { state, proved, since, msg, odd, next } }: at every change and every 5 minutes, also when off
  out/state.json              C  { v, at, polled, f: { <field>: { v, t } } }: t is BMW's time, polled when the last poll left
  out/heard.json              C  { v, since, at, msgs, more, forms: { <form>: n }, keys: { <BMW's key>: { n, first, last } } }: which keys the stream brings
  out/faults.json             C  { v, at, n, whole, car, list: [[<address>, '<CODE>'], ...] }: the entries of the fault memory («The saved faults»)
  tmp-c/                      C  its tmp
data/reports/bmw_said.json    R  what Telegram was told last of each kind, and at which odometer the car was last seen locked, or with nothing open
data/reports/bmw_car.json     R  { v, mark, car }: which of the cars here is the one that BMW tells of (HEALTH.md «Whose card is BMW's?»)
data/reports/bmw_faults.json  R  { v, car, at, n, whole, base, seen: { '<address>:<CODE>': { first, last, gone, old?, back?, backs? } } }: since when each entry is there
data/faults/<car>.json        R  the same as the car read it itself, with the units that answered and the last clear («What the car reads itself»). Both: a clock of ours that is
                                 behind drops nothing of them (0.50.0), a broken one is kept as <file>.bad
data/dtc/in/                  O  the owner's: dtc_db.pack, diagnostic-full.ru.json («The owner's own texts»); data/dtc/ru.idx is ours, made from them
bmw-keys/                     mounted into cardata alone, as /keys; not under data/: neither the receiver nor the backup has it
  keep.json                   C  0600: the tokens, the account's number, the VIN, our container's id, the pending code, the ledgers. keep.json.bad: a broken one, until «Отключить BMW»
  tmp/                        C
```

R: the receiver writes; C: the helper; O: the owner. Every write is atomic (tmp, fsync, rename, fsync of the folder), and nobody writes in the other's folder (`cardata_e2e_check` §4 runs each with the other's at 0500).

- **A button** makes its counter one more; the helper does it once and says so in `applied`. The receiver takes no second press while one is not applied. A first start without `keep.json` takes the counters as history.
- **`status.json`** is refused as a whole when its version, state, `why`, times or counters do not fit; older than 15 minutes it is «Модуль BMW не отвечает»: the values are dimmed, no button works, no warning is decided.
- **`state.json`** is looked up by our 31 names, each with its type and range; what does not fit is dropped alone. 8 KiB and 16 KiB at most, no link is followed.
- **`heard.json`** (0.41.1) is for choosing what to show next: the names of the keys that came by the stream, ours or not, how often, first and last by our clock, and what a message is made of
  (`data:map vin:text / timestamp:text value:text`). Never a value; a key about the car's place is not even named; a member whose name has a digit is only `other`. There after the first message, written once a minute at most and at a stop, 400 names
  at most (the rest is counted in `more`), gone with «Отключить BMW». The receiver does not read it. To look: `docker compose exec cardata cat /data/cardata/out/heard.json`.
- **`keep.json`** that cannot be read now is never written over and no login is started meanwhile. The Client ID itself is in no file: only the first 16 hex digits of its SHA-256, to notice another one.

## The saved faults

Since 0.43.0 «Сохранённых ошибок» has the list behind the number. BMW gives, in one text of up to 64 KiB, `<dtcData dtcCount="17" countEcuWithErrors="24">` and then `<dtc ecuAddress="24">CF3862</dtc>` for each entry: the control
unit's address (decimal), a code of six hex digits, and nothing more. **No text, no date, no word on whether it is there now**: so nothing of ours says «active» by it, and the times are those of BMW's readings. Whether an entry is there now is what the car itself can say (below).
`countEcuWithErrors` is not the number of units with entries: it is not used.

**The helper** (`keys.js faultsOf`) takes by a pattern the address (0..255) and the code, 300 at most, each once, and writes `out/faults.json`: `at` BMW's time, `n` the first tag's count, `whole` when the text was closed and as many entries were
read as it counts, `car` a mark of the car. The newest wins, by either way; at the same time one that came whole over one that did not. `state.json` is as it was, and so is a receiver or a helper of 0.42.0 beside a new one. The mark is an HMAC of the VIN with the
Client ID, which only the helper has, for a key: the same for the same car, of no use to anybody else. Another car, another account or «Отключить BMW» take the file away.

**The receiver** (`lib/faults.js`) checks the file again and keeps `data/reports/bmw_faults.json`:

- `first` is BMW's time of the reading that brought an entry. Those that came up to the car's first whole reading are `old`: nobody knows since when they are there, so they are never «новая». A new one is for 7 days.
- An entry is gone only by a reading that came **whole**. One that BMW cut off adds and removes nothing. Gone ones are shown for 30 days, then forgotten. One that comes back within them keeps its `first` and gets
  `back`, the time of that reading, and `backs`, how often: that a fault returns is what a mechanic wants to know.
- Another mark begins anew. After «Отключить BMW» nothing is shown, and 30 days later the file is removed.
- The page and the app put the newest reading in while answering; the file is written by the sweep, only when something changed.

**What an entry means**, the first that knows:

1. `lib/fault_table.js`: our own words for the codes that public pages explain, with the pages and how sure it is (`known`: two agree, `likely`: one), and for some `care` (`show`, `soon`: our judgement). `soon` only where the pages' own conclusion bears it; a code that BMW's bulletins call
   a false record says so in its words, and the low oil pressure (`1C0102`), which may be either, is `likely` and `show`. By unit **and** code. Made in December 2026; a wrong line is corrected there.
2. BMW's own words, where the owner has put his files on his server («The owner's own texts», `by: 'bmw'`): always `likely` for the apps before 0.46.0, with `exact` true for this very unit and false by the code alone. They say what, never how urgent: no `care`, but `show` for the units of 3.
3. The bridge's dictionary, `data/tg/out/faults.json` (`tg/faults.js`, PAPERS.md «The codes of faults»): what Claude found on the web, asked twice a year at most. It is only ever `likely`, never `soon`, always `show` for the airbags, the brakes, the steering and the engine
   (units 1, 41, 48, 18, 19), and needs an https page to show for it. Its words are strangers': one with a telephone number, an @name, any address of the web, a verdict («исправны», «бояться нечего») or a call («проверьте») is no meaning
   (`faults.js odd`). Every member is checked again here.
   An entry that is about a work of «Техсостояние» (the pads' wear sensors, the battery) has its `row` in our table: HEALTH.md «The car's fault memory». Once the work was done after it, `text` says so and `soon` becomes `show`.
4. Nothing: `title` null. For some families of codes there is a line of what kind of entry it is (a message that did not come over the bus, ...): that is `text`, never a title. It plays nothing down, and for the
   airbags, the brakes, the steering, the engine, the all-wheel drive and the chassis (units 1, 41, 48, 18, 19, 25, 28, 118) a lost message is for a mechanic to read.

The receiver asks by `data/tg/in/faults.json`: the codes that are there now, by BMW or by any car's own reading, and that neither our table nor BMW's own words explain, 60 at most (those nobody has looked at first), and `RECV_BMW_SERIES`. Without a Claude key, a Telegram token or money the list is there all the same, with the reason in `why`.

A list that did not come whole says so on both pages, in the app and in the copied text, with the numbers. `bmw.car.faults_care` is the most that an entry asks for: the closed list and the app's first screen say «не откладывать» before anything is opened.

`GET /api/app/v1/faults` is in APP.md; `/ui/api/car` has the same object as `bmw.faults`, and the old page shows it folded.

**Going back to 0.42.0** needs nothing: it opens none of the three new files and finds the count where it was. After a new update the history goes on: `keep.json` holds nothing of it that an older helper would drop.

## What the car reads itself

Since 0.46.0 (`lib/faults_car.js`). The Store's app «Ошибки» asks the control units over the car's own network, on the owner's tap; Cat Clusters brings the list here (`POST /api/v1/faults`, API.md) and takes back what the codes mean. It knows what BMW's list does not: **whether an entry is
there now** (bit 0 of its status), which units answered, and what was cleared. The way is one-way for data: there is no request, button or answer here that could make the car read or clear.

`data/faults/<car>.json`, one a car: per unit its type, the time of its last answer and which reading that was, per entry `first`, `last`, `gone`, `back` as in BMW's ledger and `now`, the last clear, the units that did not answer the last reading, and the names of the last 20 readings (one sent again changes nothing). 30 days, 1500 entries.

**The two lists are one** (`faults.js join`), decided entry by entry, by what is later:

| BMW's list | the car | shown |
|---|---|---|
| has it | read its unit later: not there | not there (`gone`): BMW's list is of before. So a memory that was cleared is empty at once and not when BMW gets round to it |
| has it | read earlier, or that unit was silent, refused or was not asked | there, as BMW's word (`now` null) |
| does not name it | has it | there, by the car. BMW does not name everything, so that alone is no word against it |
| dropped it in a later whole list | had it | gone |
| has it | has it | there, `now` by the car |

- **A unit that did not answer proves nothing**: its entries stay, but no longer as «есть сейчас»: «видели в машине 24 декабря». The page names it: «Не ответил: Тормоза и стабилизация. Что в нём, неизвестно.»
  With one of them, whichever it is, the memory is never said to be empty: «прочитано не всё», also beside the number; the airbags, the brakes and the steering (`car_units.grave`) are named in the closed line already.
- **«Есть сейчас» holds for a week** after the reading; then nobody can say it any more.
- **What a unit names is there**, whatever its status byte says; gone is only what it no longer names.
- **The airbags, the brakes, the steering**: an entry that is there now is `care` `soon`, whatever is known of its code.
- **A clear takes nothing away by itself**; the reading after it does. «Вернулось» counts what the car itself has seen again, not what BMW goes on naming.
- Once the car's reading is the later one, «Сохранённых ошибок» is the length of this list and not BMW's number.
- **The car's clock** may be wrong: API.md. A reading whose time nobody can tell never overrules BMW.
- Without BMW, or for another car than BMW's, the list stands by itself on «Состояние» («Память ошибок»), and `/api/app/v1/faults` has it with `at` null. «Отключить BMW» takes BMW's part away and leaves the car's.

## The owner's own texts

BMW's own words for some 87 000 fault texts are in files that others have published. They are BMW's, so none of them is in this repository, the image, the documentation or a test. An owner who has them may put them on his own server for himself; without them nothing changes.

`data/dtc/in/dtc_db.pack` and `data/dtc/in/diagnostic-full.ru.json` (`apps/dtc_scanner/` and `kit/localization/` of idrive7-apps), readable for user 1000. Either copy them there, or let `server/tools/dtc_private.js` do it, where Node is: `node server/tools/dtc_private.js <the clone or a folder with both> [<data>]`
(reads both through first, 0600, its folders 0700, prints numbers alone, no network); `--check` says whether what lies there is whole. The image does not have the tool.

- **By itself**: the receiver looks once a minute. A new or changed file: it makes `data/dtc/ru.idx` (where in the Russian file each text stands; atomic, with a check sum) and goes on answering meanwhile. The file itself is never read whole into memory.
- **Which text**: that of the unit's own type (the car tells the type; BMW's list does not), else the one of its address: `exact` true. Else by the code alone: `exact` false, with a word that it is another unit's. A code with several and nothing to choose by gets no title, and is asked of Claude as before.
- No Russian for a text: BMW's English. Only the first 300 characters of a text are used.
- **They stay his**: the pages and the app are behind his login; to a car its key gives them only for its own entries, 500 different codes in a day at most (API.md), so that a key in the wrong hands does not read the files out.
- **Half a file, another file, a link**: the texts are off, `dtc_texts` in the log says why, nothing else suffers; put right, they are back within a minute.
- To be rid of them: remove `data/dtc`. `RECV_DTC=off` leaves them unread. Leave the folder out of a backup that others can see.

### Why a code has no words

Since 0.48.0 the answer to the car says so for every code without a text (`none`, API.md), and the app shows it in a line. From the car to the words there are these places where nothing would come: Cat Clusters is not there or not started; no server is linked; the car has no internet; the server is older, down or refuses the list;
the table of that very unit has no such code, or BMW has several texts for it; the files have no table for that unit; Claude has not looked yet; the day's 500 codes or the 60 KiB are used up. For the last three but one the car asks again by itself.

### The private pack

Off. With `RECV_FAULT_PACK=on` the server offers the car all of BMW's texts for its own control units as one file, so that the app «Ошибки» has the words of a new entry at once, also without internet (since 0.48.0, Cat Clusters 0.45.1, Faults 0.2.0).

- **What is in it**: for each unit whose type the car has told (it tells it for units that have had an entry) the table of that very type, in Russian where there is Russian. Nothing by the address or by the code alone: those go one entry at a time as before. For 24 units it is 0.2 to 0.3 MB, made in a quarter of a second.
- **Its way**: the answer to a list names the pack by a tag, which changes only with the units, their types or the owner's files. Cat Clusters fetches it when the app has another one or none, and hands it over; the app checks it and keeps it in its own data folder. Then it lies nowhere else in the car.
- **Its end**: switched off, the owner's files removed or the car unpaired: the app throws it away the next time its page is open.
- **What it costs in safety, and why it is off**: BMW's words then lie in the car; and a car's key in the wrong hands reads out more than 500 codes in a day, by naming units that it does not have. The bound is 6 packs and 96 different types in a day. While it waits for the app, the file can be read by the other apps of the head unit.
- It is in no package, no log and no backup of ours: `car_faults` in the log says `pack`, the number of texts and of units.

Measured on a Mac with the real files (3.5 MB, 13.6 MB, 58 887 texts in Russian): the index 0.25 s, once, 17 MB of memory more at the peak, nothing waits longer than 21 ms; a start with it 12 ms; one entry 3 to 6 ms, 300 entries of 29 units up to 0.23 s the first time and nothing after. A small server is slower, by how much is not known.

## The warnings

`report_bmw.js step`, at the end of every sweep (60 s). For the lock («Машина не закрыта», «Машина закрыта не полностью») and for the ten parts («Открыто: …») alike:

- **Ten minutes, by BMW's times, seen by a poll.** The minutes count from the latest of BMW's times of the bad state, of the odometer and of the last word on moving, the ignition or the engine. A poll that left at the tenth minute or after must still have shown it, and be no older than 45 minutes. A
  look at the third minute says nothing about the tenth. The helper makes exactly that poll (class `e`).
- **Once a parking.** The key is the odometer reading, and with it the message's id, `bmw-lock-o<km>`: a crash, a lost ledger or a second look make no second message. Without an odometer: the UTC day.
- **Held back** (`why` in the log): `off` the switch · `said` told already · `old` over 12 hours · `use` moving, ignition or engine is on, said not before the state and within 3 hours · `blind` opened where it had stood shut, or over 5 minutes after the odometer's time, while BMW has never said a word of moving, ignition or engine: he may be driving off · `trip` a trip is coming in · `stale` BMW's picture is older than the last trip ·
  `stand` no poll at its tenth minute yet · `look` that poll is old · `gap` within 30 minutes of the last message of the kind · `cap` four of the kind in 24 hours · `no_dir`, `bridge_off`, `no_chat` nobody to send it: looked at again at each sweep.
- **An hour in the queue** at most: when Telegram cannot be reached for longer, the bridge drops the two warnings (`expired`), because the car may be locked by then. That parking is not told again; the page still shows it.
- **A lost login** is told once a loss (`bmw-lost-<n>`), never two within 24 hours, never for «Отключить BMW».

**The timing.** With a proved stream the message comes 10 to 12 minutes after the car said it. By polls alone usually within 45: the first poll that sees the state ten minutes old, 36 minutes at most, a little more when the day's three `e` polls are used up.
What it cannot know: whether he sits in the car with the ignition off, whether he stands at a pump while BMW does not send the ignition, and what happened where the car had no connection. So every message has BMW's time in it.

## Pages and API

- `/ui/api/car` and `/api/app/v1/car` have `bmw` (`Bmw` in `web/src/lib/types.ts`): `state`, `first` (the block stands first; else one quiet line at the bottom), `busy` (read again in 2 s), `note`, `code`, `can` (which buttons work), `car`, `foot` (lines for the bottom).
  `faults` is the list behind `car.faults` as `GET /api/app/v1/faults` has it (APP.md), null while there is no car or it cannot be read.
  Every word in it is the receiver's; the helper sends states, numbers, times and codes. It is null on the page of another car than the one that drove last: nothing says which of the receiver's cars is BMW's.
- `/api/app/v1/state` has `bmw`: the `car` of the above alone, or null (APP.md). No code, no link, no button.
- `POST /bmw/connect`, `/bmw/disconnect` (also «Отменить»), `/bmw/refresh`: no field, the site's session and CSRF token; back to `/car?m=<code>`: `bmw_connect`, `bmw_cancel`, `bmw_disconnect`, `bmw_refresh`, or why not: `bmw_fresh`,
  `bmw_often`, `bmw_limit`, `bmw_busy`, `bmw_no`, `bmw_noid`, `bmw_down`, `bmw_nodir`.
- The figures are the car's own, as of BMW's time. They do not touch the trips' fuel, tyres and odometer, the reports, `/status` or the summaries: those stay «at the end of the last trip».

## What a crash leaves

| killed | what is there | after the start |
|---|---|---|
| after a code, before it was saved | nothing of it | he presses again |
| while he confirms | the code | the same code goes on |
| between BMW's «approved» and the write | a code that BMW has used up | «Код не подтвердили вовремя», he connects again |
| after a request was counted | the count | that poll's values come with the next one; a start polls nothing before its time |
| after our container was made, before its id was saved | it is at BMW | found by its name, never made twice |
| **between a refresh's answer and the write** | the old tokens | the old refresh token once more. If BMW does not forgive that: `lost`, one message, one press. This window (a SIGKILL, the power) cannot be closed from our side; a normal stop waits for the answer and saves it |
| during a stream message | the values before | the next poll brings them |
| during «Отключить BMW» | everything, or nothing | done again; BMW then answers 404 |
| between a warning's queue file and `bmw_said.json` | the queue file | found by its id, nothing twice |

A restart loop costs no request: tokens that are good are used, polls keep their time from the disk, the stream waits 30 s.

## Logs

One JSON line an event. The helper (`docker compose logs cardata`):

| event | fields |
|---|---|
| `cardata_start`, `cardata_stop` | `version`, `result` (the state), `why` |
| `cardata_setting` | `name`: a bad host or port, the default is used |
| `cardata_dir`, `cardata_file` | `name`, `reason`, `msg` (the owner's command); once a minute at most |
| `cardata_ctl` | a button: `kind`, `n`, `result` (`ok`, `skip`), `why` |
| `cardata_auth` | `kind` (`code`, `token`, `refresh`), `result`, `status`, `why` (OAuth's word, `shape`, `no_link`), `code` (an errno), `ms` |
| `cardata_api` | `kind` (`mappings`, `containers`, `create`, `delete`, `poll`, `basic`), `result` (`ok`, `token`, `limit`, `denied`, `again`, `skip`), `status`, `code` (`CU-nnn` or an errno), `why` (the class; for `skip` the reason), `n` (fields changed), `used` (of the 24 hours), `ms`, `wait_s` |
| `cardata_stream` | `result` (`up`, `proved`, `deaf`, `drop`, `renew`, `stop`, `unauthorized`, `refused`, `closed`, `net`, `timeout`, `proto`, `flood`, `bad_arg`), `status` (CONNACK's code), `code`, `n`, `ms`, `wait_s`; `drop`: `why` (`car`, `json`, `shape`, `big`, `rate`) |
| `cardata_seen` | the lock or a part changed: `name`, `via` (`stream`, `poll`), `lag_s` (how long after BMW's time it came). `name` `cbs`: BMW's list has services that we have no row for, `detail`: their numbers and nothing else, once |
| `cardata_faults` | a new list of the fault memory: `n` entries, `result` (`ok`, or `cut`: it did not come whole) |
| `cardata_value` | something not understood: `name` (our field), `why` (`word`, `unit`, `range`, `time`, `long`), `detail` (BMW's word, capitals only; a unit, letters only); once a day each |
| `cardata_main` | `name`, `msg` (a code): something that should not happen |

The receiver: `bmw_action` (`kind`, `n`, `result`, `reason`), `bmw_warn` (`kind`, `result` `queued`, `found`, `skip`, `error`, `why` above; only when it changes), `bmw_file` (`name`, `why`; once in 10 minutes), `bmw_faults` (`n` there now, `left` gone, `result` `ok` or `cut`; when the ledger is written),
`car_faults` (a reading of the car: `car`, `result` `new`, `same`, `older`, `bad`, `often`, `later`, `file`, and `pack`, `pack_often`: the private pack was given, or asked for too often; `n` entries sent, `used` units that answered, `kind` `cleared`, `why` `clock`: its time cannot be told, `detail` the member that did not fit, `reason` an errno),
`dtc_texts` (`result` `ok`, `n` texts in Russian, `why` `made`, `kept`, `no_ru`; or `off`: `name` `pack`, `ru`, `index`, `why` `cut`, `shape`, `link`, `too_big`, `changed`, an errno; one line in 10 minutes a reason).

Never in a line of either: the VIN, the account's number, the Client ID, a token, a code, a link, a host, a container's id, BMW's error text, a value of the car, a fault code, its unit, the unit's type, or a word of BMW's texts.

## Tests

From the repo root, offline (a network fuse), Node 20 or later; every value is made up.

- `node tools/cardata_check.js`: the helper with a fake BMW (`tools/lib/fake_bmw.js`), a virtual clock (ten days) and a scripted stream: the login, the quota, every answer, kills at chosen moments, the secrets.
- `node tools/cardata_mqtt_check.js`: `mqtt.js` against a fake broker (`tools/lib/mqtt_broker.js`), and over TLS where `openssl` is there.
- `node tools/cardata_web_check.js`: the receiver with made files: hostile ones, every state of the block, the buttons, each clause of the warnings.
- `node tools/faults_check.js`: the saved faults: BMW's text, the table, the ledger, the receiver with made files, the bridge with a fake Claude; the car's own readings and both lists as one; the owner's texts with a small pack of invented ones; the private pack: off by itself, what is in it, how much one key can have.
- `node tools/cardata_e2e_check.js`: the real three processes together, from «Подключить BMW» to one message in Telegram and «Отключить BMW».
- `node server/web/dev/seed.cjs --bmw[=SCENE]`: a demo server with the block in one of its states, to look at the page; `--read`: the car has read its memory too, and cleared it.

## Not known yet

Seen on a real account (December 2026): the login, a refresh a day later, the list of cars (a bare list), the list of containers (under `containers`), the values of 28 of our 31 keys (not `isMoving`, `isIgnitionOn`, `isActive`: those can only come by the stream).

Nobody has seen these yet. The log answers most of them in the first days.

1. Whether a parked car reports a lock, a door or a window at all, and how fast: `cardata_seen`, its `via` and `lag_s`. One look through the API found only the values of the moment the car was shut.
2. Whether it reports anything while it is driven (the odometer, the ignition). If it reports the unlocking and then nothing, only `blind` keeps «Машина не закрыта» from coming ten minutes into a drive: `bmw_warn`.
3. The stream: the message's JSON and which keys this car streams (`heard.json`; `cardata_stream` `drop`, `why` `shape`), what BMW answers when it is not set up (`unauthorized`, `refused`).
4. The words of the lock and the windows beyond the shut ones: `cardata_value`.
5. When BMW's day turns and what counts against the 50; whether a repeated refresh with the old token is forgiven; the form of the link and of a Client ID; the wording of BMW's portal.

6. The saved faults: whether an entry goes away by itself, how often BMW reads them, whether the list is ever cut (`cardata_faults`, `result`); how good Claude's search for these codes is and what it costs (`tg_faults`; no request was ever made).
7. `basicData` of this account: which members come, and what BMW answers for a car it knows nothing of (`cardata_api`, `kind` `basic`).

8. The car's own reading: whether BMW's list drops what was cleared in the car, and when; whether a later list of BMW's may still be the old memory (then an entry stands again, «только по данным BMW»).

Left out of this version: several BMW cars or accounts, a history of the values, warnings by the numbers (a tyre, the 12 V), quiet hours, an «all clear», a line in the phone app.
