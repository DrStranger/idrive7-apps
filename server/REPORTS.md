# Trip reports, records and the Telegram bridge

The receiver turns every finished trip into a short report: distance, time, speeds, the 0-100 and 80-120 runs (the
car's own times since Cat Clusters 0.31, else found in the rows), temperatures, tyres, warnings only when something is
wrong. The owner sees it on the trip page and on
«Рекорды», and gets one Telegram message per trip and one per refuel. «Состояние» (0.35.0) shows the tyres against their own habit and the
fuel from one refuel to the next. This file is for whoever changes that code.

| part | files | runs in |
|---|---|---|
| the receiver's module | `lib/report_web.js` (sweep, queue, actions), `lib/report_calc.js` (runs, tyres, warnings; the runs' search is `../shared/runs.js`, the car's own timer), `lib/car_health.js` (the car's history: tyres at 20 °C, refuels and tanks; pure functions), `lib/report_text.js` (Russian texts), `lib/report_pages.js` (pages), `lib/report_store.js` (files), `lib/report_io.js` (careful file access) | `receiver` (it has the trips; no network) |
| the bridge | `tg/main.js` (loops, binding, commands, sending), `tg/bot.js` (Bot API client) | `tg` (outbound to api.telegram.org only; sees only `data/tg`) |
| tests | `../tools/report_check.js` | Node 20+, offline |

`receiver.js` loads `lib/report_web.js` by itself (`MODULE_FILES`); nothing else in the receiver knows about reports.
The receiver never reads `RECV_TG_TOKEN`: only the bridge does. The two processes talk through files in `data/tg`
only.

## When a trip is done

A trip's view (`trips.js tripView`, from the receiver's in-memory index) is:

- **final**: its last segment by seq says `final: true` (the car writes that at `end`, `sleep`, `provider`, `off`,
  `exit`) and no seq from 0 to the last is missing;
- **partial**: otherwise, once nothing came for `RECV_REPORT_WAIT_H` hours (default 6, 1-72): the car may have lost
  segments (its ring on the flash) or the last one never came.

A report remembers its **basis** `{segs, last_seq, final, missing_n, calc}`. When a later segment changes it, the
report is computed again quietly: there is never a second message. A variant of a seq (same seq, other bytes) does not
change the basis. `calc` is the calculation's version (5 since receiver 0.36.0, the fuel level only while driving; 4 since 0.35.0, the car's history; 3 since 0.34.0, the
drive modes' time; 2 since 0.31.1, the car's own runs; reports of 0.31.0 have none): an older report is computed again once, quietly, three a minute; until then its trip page says «Отчёт
скоро пересчитается по новым правилам». Reports without a `calc` (0.31.0) go before any other trip, oldest first: a
report's records are judged against the earlier trips' runs in `index.json`, and 0.31.0 kept there the rows' estimate
without a source also for a trip the car timed, so a newer trip judged against it would take a slower time of the
car's for a record, for good (review S-1 of 17.12.2026). A trip that ends meanwhile waits for those (its message too:
silent after an hour). Reports of `calc` 2 to 4 have the same runs as 5 (`RUNS_CALC` in `report_web.js`; 3 adds only
`modes`, 4 and 5 only the history), so they wait with the other older trips by their trip's end, and a trip that ends after
the update goes first.

A report made again only because the calculation changed (the same segments) queues **no trip message at all**, also when its
own was held back then (`no_chat`, `old`, ...); only `bridge_off` keeps its way (below). A refuel of the last 14 days that no
message has named is told all the same («The refuel's message», below). What the history says of a trip
needs the trips before it, so while older reports wait for their row in `health.json` (`waiting`: `calc` under
`HEALTH_CALC`, the trip still on the server and not failed twice, an hour apart: once may be a full disk) a newer trip's
report says nothing of refuels or lost pressure, nor does its message (`health_wait` in its index entry); once they are
done its file is corrected (`correctOthers`, no new calculation, no message). «Состояние» says how many are left
(`counting`, without one that failed) and shows nothing of the part that is there.

The sweep is a timer of the module: first after `cfg.reportFirstMs` (120 000 ms), then every `cfg.reportSweepMs`
(60 000), at most `cfg.reportBatch` (3) trips per pass, one at a time. After the reports of an older `calc`, trips
that ended within the last day go first (their message is waiting), then the older ones, each group oldest first. A
first start over old data catches up three trips a minute. The first pass waits so that the start stays light
(`receiver_check` §14 measures the heap of a child receiver in its first seconds; with the delay set to 0 it still
passes, 21.5 MB peak against 21.2: the calculation streams). A report that failed (a disk error) is tried again after
an hour, or when its basis changes.

The calculation streams: segment after segment (`trips.js eachSegment` over `store.readSegGz`); between segments it
keeps a few numbers, the last 30 s of rows' conditions (for the runs), two bounded tyre windows and a median of the fuel
level per two minutes of driving. A 3 h trip (180
segments, 108 000 rows) takes about 0.6 s and about 21 MB of heap at its peak, garbage included (`report_check` §9
runs it under a 40 MB limit).

## Runs

**The car's own** (Cat Clusters 0.31 and later): the app times every 0-100 and 80-120 itself (`shared/runs.js`, on
each speed sample as it arrives) and lists them in the meta of the segment that closes next, `meta.runs` (at most 8,
each checked by `rec_format.cleanRun`). The report takes them as they are: `t`, `q` (`ok` / `low`), the rate, the gears
at start and finish; `source: 'car'`. The rest of a run's conditions (outside, oil, `drive_mode`, `program`, the
largest `g_long`, the utc of its start, the seq) come from the rows at its `m0`..`m1` by `mono_ms`, also when they are
in the segment before (the last 30 s of rows are kept); a run whose rows never came is taken all the same (`drive_mode`
then the car's bucket). A 0.31 segment with an empty list has no run: the car's timer is the word (it aborted or
dropped what the rows might show).

**The server's own search**, for segments without the list (the app 0.30 and older: the meta line has no `runs`,
`trips.js parseSeg`) and for a segment whose list was refused (`rec_format`'s `meta`/`runs` warning: not a list, a bad
run, more than 8; what is good in it is taken too): the very same timer, `shared/runs.js`, fed with the rows (the same
file and `rec_format.RUN` as the car, so the rules are the car's: the pair and the extrapolation at the start, the
wheel sensors' dead zone, the abort when the extrapolation is held at its bound, the cancels, the quality, the
implausible ones). `source: 'rows'`. How the rows feed it:

- a row whose `fresh` bit for the speed is set is a sample at the row's `mono_ms` (an empty cell with the bit: the
  car's "no value"); files without the mask take a change of value as a sample;
- the first row of a stretch gives its held value too: the speed comes on change only, so standing still the last 0
  may be minutes old (or in a segment that was lost);
- the timer's own waits (a finish fixed 300 ms after its sample without the next one, the 500 ms gap) run on a clock
  the rows move;
- rows further apart than 500 ms (the recorder paused), time going back, another boot or a missing segment end the
  stretch: its silence runs out (a finish waiting is fixed, a run open is aborted), and a new timer starts.

A run of the search is kept when the row of its finish is in a segment without the car's list, and when the car has no
run of the same kind in the same boot finishing within 1 s of it (`TH.dedupMs`: the car's list may come with the
segment after the rows that show it). Two boots never match (the mono clock starts again).

Measured on synthetic launches (`report_check` §1, §13): the error is 2-8 ms at 10 Hz with ±30 ms jitter, at 43 Hz,
with the speed on change only, without the mask and with a 3 km/h dead zone (the target: 50 ms at 10 Hz, 20 ms at
43 Hz); the same samples given to `shared/runs.js` directly give the very same runs. Since 0.31.1 a creep under 1 km/h
after standing counts as the launch (the car's rule; 0.31.0's own search refused it), and a launch whose first samples
are lost (the speed reads 0 up to 15 km/h) is no run (0.31.0 went back up to 1 s along the slope).

| rule | value |
|---|---|
| 80-120 | from the last crossing of 80 from below: back under 80 ends the run quietly, so holding 80 adds nothing (review D-2 of 17.12.2026) |
| quality `ok` | the car's (`RUN.OK_HZ`, `RUN.OK_GAP_MS`); `low` is «неточно», never a record |
| kept | 300 runs per trip (the 100 best `ok` of each kind and the latest); `index.json` keeps the 10 best `ok` of each kind and the latest 5 per trip |
| best, records | `ok` before `low`, **the car's own before the rows' search**, then the faster (`cmpRuns`): a trip's best (the message), a report's `records` and the tens of «Рекорды» |
| implausible | the car's `RUN.MIN_S` (0-100 < 3.0 s, 80-120 < 1.5 s): dropped; the search's are counted (`dropped`) |

## The car's history

Each report adds a row to `reports/<car>/health.json` (`car_health.js rowOf`; `report_calc.js` measures it), by the trip's
time, the newest 1000:

```
{ v: 1, trips: [{ trip, sort, start, end, odo0, odo1, fuel0, fuel1, p20: { fl, fr, rl, rr }, n, ups?, climbs? }] }
```

- `p20`: the mean pressure over the rows at more than 20 km/h in which the wheel's pressure and temperature are both
  known, brought to 20 °C: `(mean p + 1) * 293.15 / (mean t + 273.15) - 1`, 3 decimals. Readings outside 0.5..5 bar or
  -40..120 °C are none. `n`: the rows used (the smallest of the known wheels). A wheel with fewer than 600 rows while
  another has them is null: a sensor heard for the last seconds does not take the trip from the others.
- `odo0`, `odo1`: the first and the last known odometer. `fuel0`, `fuel1`: the fuel level at the start and at the end, only
  from rows while the car drives (10 km/h and on), without the first minute of it at the start and after each stand of a
  minute or more: standing, the gauge can be litres off (an F40 awake for two rows read 26 l, and 21 l nine minutes later at
  the same place, which 0.35.0 took for a refuel). `FuelLevel` takes medians per stretch of such driving, 10 to 120 s long and
  never over a stand; `fuel0` and `fuel1` are the medians of the first and the last minute or two. The gauge may still be off
  after that first minute, either way: no car burns 5 l in 8 km (`fuelOffKm`; at most 10 min of driving, `fuelOffMs`, which is
  all there is to go by with the odometer unknown), so a level that far off and back by then was the gauge, and so was a higher
  one at the trip's start or a lower one at its end. Less than a minute of such driving in all: null, and the trip says nothing
  of the level.
- `ups`, only when there is one: the refuels inside the trip (the engine was not switched off, or the recorder went on),
  `[{ from, to, odo, lo, at }]`: the levels, the odometer where the new level was first seen and where the old one was last
  seen, and the ms from the trip's start. From the same stretches: one 5 l or more over the lowest since the last refuel; at
  most 8.
- `climbs: true`, only then: the level went up by 2 l or more within the trip's last stretch. The pump was just before, and the
  trip was over before the gauge was up.
- Unknown: null. A trip computed again replaces its row; a trip deleted from the server keeps its row.

The rows are replayed for every report (`walk`, 1000 trips in a few ms). What a trip says needs only the trips before
it. A trip that comes in between (sent late, or computed again) may change what a later one says: that report and its
index entry (`health`) are corrected quietly. The order of the writes: the row, the message, the report, the corrected
reports, and last the index entry, which is what marks the trip done: a crash or a full disk anywhere before it leaves
the trip to be computed again, and the later ones corrected again.

`health.json` lost, broken or too big: the next report makes it again from the reports (`report_store.js health`; each
keeps its row in `health`), with one line `report_health { why, n }` in the log, and keeps the broken one as
`health.json.bad`. Only the rows of trips deleted from the server are lost then. A file that is there but cannot be read
now (`EACCES`, `EIO`, `EMFILE`) is never written over: that report fails and is tried again after an hour. «Состояние» shows
the same rows and writes nothing.

## Tyres

**Against its own habit** (0.35.0). The pressures come in steps of 0.1 bar and a warm tyre reads 0.1-0.2 more, but the
mean over a trip at 20 °C repeats within 0.012-0.024 bar (measured on 15 real trips), so a loss of 0.15 is seen long
before the car's own warning. A trip counts with `n` >= 600 (a minute at speed). Per wheel:

| what | rule (`car_health.js TH`) |
|---|---|
| habit | the median of the first 5 trips since the tyre was last pumped; from 3 trips on |
| pumped (or another wheel) | the last 2 trips are both 0.12 bar or more over the median of the 3 before them: a new habit from the first of the two. For all four when three or more of them are up by 0.05 like that: a pump around the car gives each only what it lost, or less than the last time. A drop never starts one |
| now, loss | the median of the last 3 trips; the habit minus it. The last trip alone when a wheel is 0.30 under its habit in it (then for all four: like with like), and when it is back within 0.10 while the three are not (just pumped) |
| level | 0 under 0.15 bar, then 1 and one more per 0.10; never back down until pumped |

A wheel is said from 0.15 bar on, and again from 0.10 more than was said, by a trip that heard it; so 0.3 lost overnight is
said on the first trip after it, and the first trip after a pump says nothing:

| what | when |
|---|---|
| `tyre_loss` «ЗЛ потеряла ≈0,2 бара за 9 дней, другие держат — похоже на медленный прокол» | a wheel that lost more than the others did: by 0.10 and by half of the median of their losses. Also while the rest want air: then both are said, the wheel first. «Другие держат» only when all three others are judged and none has lost 0.10 |
| ... «— проверьте колесо сейчас» | 0.30 or more in at most 2 days |
| ... «— проверьте давление» | another wheel is out on its own as well: more likely other wheels or a pump than two holes at once |
| `tyres_all` «Шины ниже на ≈0,15 бара, чем 40 дней назад, сильнее всего ЗЛ — пора подкачать» | the rest, two or more of them 0.05 down: their mean. The one that lost 0.05 more than the others is named. A wheel that only comes to where the lowest was does not say it again |

A change to wheels kept lower on all four is said too, once: they are lower than before. A drop is never taken for a hand:
a car that stood for a month and a nail look the same.

The days: since the last trip that had lost at most a third of what is lost now, not since the habit was measured: 0.2
lost in three days after a steady month is «за 3 дня», and so is a nail after weeks of seepage. The figures so claim a
speed at most half again too high, whatever one trip read. At least 1; the loss to 0.05.

**A warning whose trip had no message** (it came over a day late, was short, no chat yet, the bridge was off or let it
expire: `ok: false` in `sent.json`) is said by the next trip's message while the wheel is still that low
(`car_health.js due`), in that day's figures, once: `index.json` keeps in `tg_tyres` the losses each message said, also for
a trip that comes after the message of a newer one. A message found in the queue again (its report could not be written)
is not counted: better twice than never. The reports keep what they say; only the message has more.

**Within the trip and against the partner.** Per wheel and trip: the median of the fresh pressure samples while driving over 20 km/h (3 at least), `start` (the
median of the first 3 min), `end` (of the wheel's last 3 min), the last value.

Each wheel is compared with **the other wheel of its axle**, not with the median of the other three: the front and rear
pressures differ on purpose (the door sticker: 2.5 front, 2.7 rear gave «ПЛ и ПП ниже» in every message), and an axle
warms evenly (a warmer front axle gave a false «теряет давление» for the rear).

| warning | rule |
|---|---|
| `tyre_slow` «ЗЛ ниже обычного относительно ЗП, три поездки подряд — проверьте давление» | in each of the last 3 trips with tyre data the wheel is 0.15 bar or more under **its own habit** against its partner (the median difference of the trips before those three, 8 at least) **and** under the partner itself, and in the last no better than in the first of them (0.02 bar of reading noise allowed). Not by the habit alone: while the partner leaked, the usual was «0.3 over it», and pumping the partner back made the good wheel «lower than usual» |
| ... «ЗЛ ниже, чем ЗП, три поездки подряд — проверьте давление» | the same with fewer than 8 earlier trips: 0.25 bar or more under the partner. Not 0.15 (until 0.35.0): a car may be set 0.1 bar apart left and right, which the step reads as 0.2 on some trips |
| `tyre_drop` «ПП теряет давление в поездке» | the wheel lost 0.20 bar or more against its partner between `start` and `end` of one trip |

Their history is `reports/<car>/tyres.json` (the last 20 trips with tyre data). Two trips, a recovered wheel or another
wheel: no warning. `tyre_slow` is asked only about a wheel that the car's own history cannot judge (`car_health.js quiet`:
no temperature, a habit not there yet, only trips under a minute at speed): one that `tyre_loss` or `tyres_all` has named
since it was last pumped, or that holds its habit, is left out. Else the same leak was said again in every trip. With
fewer than 8 earlier trips holding its habit is no excuse: a tyre may have been low from the first trip on.

## Fuel

The level comes in whole litres and sloshes by one: a trip says nothing, a tank is good to about 5 %. `walk` goes over the
history by time:

- **a refuel**: the level at a trip's start is 5 l or more over the last known one (the refuel belongs to that trip), or it
  rises by as much inside the trip (`ups`, also when the trip burns it all again; in a trip too short for them its end over
  its start). The litres are the difference, so what the car burned unrecorded in between is missing from them. A trip may
  have several, each with its own tank;
- **a gauge still climbing**: it needs minutes after the pump. A rise within 10 km of it (`sameKm`; 10 min with the odometer
  unknown) with nothing burned in between is still that refuel: in the same trip, and at the start of the next one when the
  first was over before the gauge was up (`climbs`; near is then where that first trip ended, whatever is unrecorded after it).
  Its litres are added to it, in the report of the trip that has it too; a
  message that has gone keeps the fewer. Two real pumps that close to each other in one trip are therefore one refuel, with the
  litres of both;
- **a gauge that is low after a stand**: the next trip begins 5 l or more under the last level and is back at it within 10 km:
  no refuel, the trip began there. Over within 15 km (`lowKm`) without coming back: it says nothing of the level. Not to be
  told from a refuel: a trip that ends, or passes, with the gauge 5 l or more too high;
- **a tank**: from one refuel to the next, or from the first record to the first refuel: the kilometres by the odometer, the
  litres by the level after the refuel and before the next one. l/100 km only from 100 km and 8 l on; the current tank
  («пока») from 50 km and 6 l. An odometer unknown at an end, or going back in between: no number. Nor when 50 km or more
  (`gapKm`) went by unrecorded on less than 4 l/100 km (`gapL100`; the level no lower, or not low enough), or right before
  a refuel on less than was left in the tank for them: a refuel is missing;
- **a trip without a clock** stands where it was received. When its odometer lies wholly behind the tank's, it was driven
  before the last ones, and is left out here: its low level would make a refuel of the next trip.

The kilometres of a closed tank go to the pump: to the odometer of the trip that has the refuel. When 10 km or more of
them (`moreKm`) went by unrecorded right before it, more was burned and filled than was seen (`more`: «не меньше»); its
l/100 km is that of the recorded part. `first`: the tank began with the first record, not at a pump. `gap`: as above, a
refuel is missing in it, so no litres.

The first trip after a refuel has it in its report (`refuels`): «Заправка: ≈25 л. Прошлый бак: 240 км, ≈38 л (≈16 л/100 км)»,
or only «Заправка: ≈25 л» when nothing was driven on the last tank. Telegram gets it as a message of its own (below). The oil level is not used: the car this was made on has
never sent one.

## Warnings

Only when something is wrong; no data, no warning (never «0 °C»). The constants are `TH` in `report_calc.js`.

| code | rule | why |
|---|---|---|
| `oil_hot` | engine oil max >= 135 °C | above what even hard road driving gives; a track session or a fault |
| `coolant_hot` | coolant max >= 115 °C | the map-controlled thermostat keeps it near 90-110 |
| `gearbox_hot` | gearbox oil max >= 120 °C | above normal use; hot gearbox oil ages fast |
| `cold_revs` | >= 3 s in total with rpm >= 4500 while the oil is known and < 60 °C | cold oil does not protect at high revs |
| `tyre_loss`, `tyres_all`, `tyre_slow`, `tyre_drop` | see Tyres | |

## Records

`reports/<car>/records.json` is rebuilt from `index.json` at every report: the ten best 0-100 and 80-120 (`ok` only,
the car's own first: `cmpRuns`) with their conditions, source and trips, the latest 20 runs, the highest speed, the largest lateral `g` (by magnitude), the
hardest braking (`g_long` min), the longest trip (km). A trip deleted by `RECV_ON_FULL=prune` keeps its lines, marked
«поездка удалена» without a link. A report's `records` lists the kinds whose best `ok` run beats every earlier trip's
in that order (so the first car's own time is a record over older estimates of the search). The pages mark the car's
own times «машина».

## «Состояние»

`/car` in both looks (`report_pages.js car`, `web/src/pages/car.tsx`) from the same data, `GET /ui/api/car[?car=<id>]`
(behind the login): the tyres now, their habit, the state in words, the trips' pressures, the current and the closed tanks.
Its shape is at the top of `lib/car_health.js`. The car asked for when it has reports, else the one that drove last. A
trip deleted from the server stays in the table without a link (`tripThere`). A car that never sends the tyres'
temperatures (after 3 trips) or the fuel level is told so (`seen`), not promised a figure after more trips. While old trips
are being counted after an update: «Сервер считает старые поездки: осталось 9», nothing else. The
trip's JSON (`/ui/api/trip`) has them as `report.refuels: [{ text, litres, more, tank }]`; the new warnings are among
`report.warnings`.

## Files

```
data/reports/                          the receiver's alone (no other container mounts it)
  <car>/index.json                     { v, trips: { <trip>: { basis, at, queued, tg_skip, sort, start, end, runs, ... } } }
  <car>/<trip>.json                    the report (below)
  <car>/health.json                    the car's history (above): the newest 1000 trips; health.json.bad: the last broken one
  <car>/records.json, tyres.json, state.json
  tmp/                                 tmp of EVERY file the receiver writes here and in data/tg
data/tg/                               mounted read-write into the tg container
  in/control.json                      R  { bind: { code_sha256, exp, n }, unbind_n, test_n }
  in/answers.json                      R  { v, at, status, last, help }
  queue/<id>.json                      R creates, T deletes   { id, kind: 'trip' | 'fuel' | 'test' | ..., text, silent, created }
  out/status.json                      T  { v, on, why (null | 'connecting' | 'no_token' | 'bad_token'), bot, at, last_ok, last_err, chat (bool), sent_n, failed_n, burned_n }
  out/chat.json                        T  { chat_id | null, bound_at, bind_n }
  out/sent.json                        T  { v, sent: [{ id, at, ok, code? }] } the last 200
  out/state.json                       T  { offset, applied: { bind_n, unbind_n, test_n }, fails_n, fails_for }
  tmp-n/                               T's tmp
```

Every write is atomic (`files.js writeAtomic`: tmp 'wx' 0600, fsync, rename, fsync the folder). One writer per file:
the receiver never writes `tg/out`, the bridge never writes `tg/in` (`report_check` §10 runs each with the other's
folder at 0500).

**The bridge is not trusted with the receiver's files** (`report_io.js`). The tg container runs as the same uid with
`data/tg` writable, so it could put a link, a FIFO or a huge file where the receiver works. So: the receiver's tmp is
`reports/tmp`, never a folder in `data/tg` (a tmp folder swapped for a link to `..` would make a start-up clean-up wipe
`keys.json`); every folder written into is checked to be a real folder first (`unsafe_dir`); files of `tg/out` are
opened `O_NOFOLLOW | O_NONBLOCK`, must be plain files of at most 1 MiB, and broken JSON is null; tmp clean-up removes
only plain files named like our tmp files, never recursively; a queue file is removed with unlink (a link goes, never
its target). The bridge reads `tg/in` and the queue the same way.

The report (`reports/<car>/<trip>.json`):

```
{ v: 1, car, trip, basis, complete: 'final' | 'partial', computed_at,
  start, end, time_known, tz_min, duration_ms, drive_ms (> 3 km/h), dist_km (by the speed; else GPS), dist_src, avg_kmh, max_kmh,
  runs: [{ kind, t_s, at, seq, gear_start, gear_end, ambient_c, oil_c, drive_mode, program, max_g_long, rate_hz, quality,
          source: 'car' | 'rows' }],
  runs_n, dropped, runs_bad (segments whose meta.runs was refused), best: { '0-100': run | null, '80-120': run | null },
  records: ['0-100', ...],
  temps: { oil_max, coolant_max, gearbox_max, intake_max, ambient_min, ambient_max },
  tyres: { start, end, med, delta (against the axle partner), temps_end },
  state_end: { at, tz_min, odo_km, range_km, fuel_l, fuel_pct, tyres },
  cold_ms, modes: [{ mode, ms }], health: { p20, n, odo0, odo1, fuel0, fuel1, ups? },
  warnings: [{ code, value?, wheel?, habit?, loss?, days?, more?, pair?, fast?, worst?, text }], refuels: [{ litres, more, at, odo, lo, tank: { km, litres, l100, from, first, gap, more } | null }],
  lost, missing,
  queued: null | { at, id }, tg_skip: null | 'bridge_off' | 'no_chat' | 'short' | 'old' | 'no_dir' | 'error' }
```

`modes` (since 0.34.0, calculation 3): the time spent in each `drive_mode`, longest first, at most 32 codes; `[]`
when the trip has no such column. Each step between two rows counts for the earlier row's mode; a hole in `seq`,
another boot, time going back or a pause over 5 s (`TH.modeGapMs`) counts for none. The car's numbers 1..28 become
their names (`MODE_CODES`, the same catalogue as the car's), 0 and 61..63 mean no mode. The trip page shows the shares
in Russian («Режимы езды: Спорт индивидуальный 62%, Комфорт 38%»: whole percents summing to 100, «<1%» for a sliver,
names that read the same merged); a report without `modes` shows no line. A run's `drive_mode` shows in Russian on the
trip page and «Рекорды» too.

## The message and the queue

Plain text (no `parse_mode`), at most 1000 characters, never a coordinate, a place or an address:

```
Ср 16.12 18:42 · 23,4 км · 0:41 · Ø 42 км/ч · макс 142
0–100 4,9 с (машина, рекорд) · 80–120 2,8 с (машина)
Масло 108° · антифриз 96° · КПП 84°
⚠ Масло до 137 °C
https://<RECV_DOMAIN>/t/<car>/<trip>
```

The weekday and time are the trip's start in the car's own zone (`tz_min` of its segments, from the car's clock since
0.30.0: right also on a trip to Greece), else in `RECV_TZ`; a `tz_min` of 0 is used only when `RECV_TZ` is UTC (0 is
also what an unset zone looked like). «машина» marks a time the car took itself (the server's search has no word);
«Поездка (время неизвестно)» when the clock was unset; «Часть сегментов не
дошла» for a partial report; the car's id first when there is more than one car; no link without `RECV_DOMAIN`. The
pages keep `RECV_TZ` like the rest of the site.

A trip is queued (`tg/queue/trip-<car>-<trip>.json`) once, when: the bridge says `on: true` (an old pulse does not
matter: the message waits), a chat is bound, the trip is at least 0.5 km or 60 s of driving, and it ended (or, without
a clock, came) within 24 h. `silent: true` when it ended more than an hour ago (the car was offline). At most 50 files
in the queue: the receiver deletes the oldest.

**The refuel's message** (0.36.0, `fuelNotes`): `tg/queue/fuel-<car>-<trip>-<n>.json` (`n` is 1, 2 for the trip's second
refuel), once per refuel, never silent:

```
⛽ Заправка 23.12 18:40: ≈25 л
На прошлом баке: 240 км, ≈38 л (≈16 л/100 км)
https://<RECV_DOMAIN>/car
```

The time is the start of the first trip that has the new level (or when it rose inside a trip). «С начала записи 17.12:»
for a `first` tank. It is apart from the trip's message because the car sends its trips up to days late (half of the
first 20 came more than twelve hours after they ended), when a trip has no message any more, and because the history may know a refuel only after older
trips were counted. At every sweep the refuels without a note in `index.json` (`tg_fuel`, one per refuel of the trip) are
looked at. A note and a refuel are the same one when the ways between the last level before (`lo`) and where the new one was
seen (`odo`) meet, or miss each other by 10 km at most (12 h without an odometer). A refuel's own note, with the same `odo`,
comes first. After 12 notes a trip is told of no more, whatever its data say (an odometer that jumps back):

- not older than 14 days, else `'old'`; the bridge off or no chat bound: it waits;
- every trip before it that is on the server is counted (one still coming in is waited for, at most
  `RECV_REPORT_WAIT_H`; one that failed twice is not); with `more`, the missing trip has as long to come;
- not told already: a trip that comes late may take the refuel over from the one it was told under. That trip has it no
  more, its note is left without a refuel, and the new one is the same: `'same'`, and the note that was left is `gone` (it
  stands for no other one). Two real refuels close together in different trips keep a refuel each, so both are told;
- a message that lay in the queue for a day and expired (`sent.json`: the bridge was stopped, or Telegram out of reach) told
  nobody: its note is `gone`, and the refuel is told again under the next `n` while it is under 14 days old (also when a late
  trip has taken it over by then: `of` in its `'same'` note is that message). Not one that
  Telegram refused (400, 403): it would do so again at every sweep;
- the trip's own message named it: `'before'`. Only receiver 0.35.0 did that, so only a report that it counted last when it made
  the message, with a refuel in it. Any other (of 0.34 or older, short, sent late) is told of now. Two cases are not caught, once,
  at the update from 0.35.0: a refuel it added to a report after the message is not told, and one that 0.35.0 named in a trip that
  has it no more is told again.

A note is `{ at, odo, lo, t, id }`, or with `why` in place of `id`. It is written after the queue file; a crash in between
finds the file, or `sent.json`. The trip's own message leaves the refuel out; `/last` keeps it.

Since 0.34.0 the receiver also queues a note of each new login to the site and of a login storm (receiver.js
`noteMaker`, README «Пароль»), under the same conditions (the bridge on, a chat bound): «Вход на сайт: iPhone · Safari,
19.12 в 03:15. …», the device label and the time, never an address. Their ids are `auth-login-<ms>-<hex>` and
`auth-storm-<ms>-<hex>` (since 0.34.1; the queue takes `trip-`, `fuel-`, `test-` and `auth-`), so «Telegram» lists them as
«вход на сайт» and «попытки входа».

**Once per trip**: the file name is the trip's; before queueing, the receiver looks for that file in the queue and for
its id in the bridge's `sent.json` (the bridge writes `sent.json` before it deletes a file), so a crash between the
queue file and `index.json` never makes a second message; `index.json`'s `queued` mark stops it even when the bridge's
files are gone.

`tg/in/answers.json` is written after every report: `status` («На 16.12 19:23, конец поездки: пробег 12 345 км ·
запас 420 км · бак 38 л · шины, бар: ПЛ 2,4 · ПП 2,4 · ЗЛ 2,3 · ЗП 2,4»), `last` (the latest trip's message), `help`.
No trip yet: «Пока нет поездок».

## The bridge (`tg/main.js`)

- No `RECV_TG_TOKEN` (or a malformed one): `status.json {on: false, why: 'no_token' | 'bad_token'}`, not one request;
  it stays up (a restart loop would be worse) and rewrites `status.json` every 5 min.
- A token: `{on: true, why: 'connecting'}` from the start until `getMe` answers (then `why: null`), so a bridge that
  cannot reach Telegram yet (a boot before DNS, an outage) still gets the messages queued: they wait. /tg says «Мост
  запущен, но связи с Telegram пока нет». Off (`on: false`) only for no token or a refused one (review O-4).
- A report whose message was skipped as `bridge_off` gets it after all once the bridge is on and a chat is bound, while
  the trip is younger than a day (each sweep looks; quietly while there is no chat).
- With a token: `getMe` (the bot's name for the page), then `getUpdates` long polling (`timeout` 50 s, messages only,
  the offset in `state.json`, saved before the batch is handled) and, every 5 s, the queue in name order.
- Its pulse: `status.json` `at` every 5 min; `/tg` says «Мост Telegram не отвечает с …» once it is 15 min old.
- `/start <code>` from any chat (also «1234 5678» as the page shows it): the sha256 of the code against
  `control.json`'s, not expired, not used (`applied.bind_n`), fewer than 5 wrong tries for this `bind.n`. Right: the
  chat goes to `chat.json`, «Готово. Сюда будут приходить отчёты о поездках. Команды: /status, /last.». Wrong: a short
  answer, at most 4 times; the 5th burns the code (`status.burned_n`), then silence until a new code.
- From the bound chat: `/status`, `/last`, `/help` from `answers.json`, anything else: help. Any other chat: no answer
  at all.
- `unbind_n` grew: `chat.json {chat_id: null}`; queued messages wait (and expire after 24 h).
- Sending: `sendMessage` with `link_preview_options: {is_disabled: true}` (else Telegram itself would fetch the trip
  page's address), `disable_notification` from `silent`.

| answer | what the bridge does |
|---|---|
| 200 ok | `sent.json` `ok: true`, then the queue file is deleted |
| 429 | waits `parameters.retry_after` (at most an hour), then the same message again |
| 5xx, network, timeout | pauses 5 s, doubling to 10 min; the file stays |
| 400 | refused: the file deleted, `sent.json` `ok: false, code: 400`, `failed_n` |
| 403 (blocked by the user) | as 400, and `status.last_err = 'blocked'` |
| 401 | `on: false, why: 'bad_token'`; every request stops for an hour, then `getMe` again |
| 409 on `getUpdates` | `deleteWebhook` once, then 60 s pauses |
| a message over 24 h old in the queue | refused `expired`, not sent (a refuel's is queued again, see above) |

The token lives in the bridge's memory only: it is in the request path (`/bot<token>/<method>`) and nowhere else; a
network error gives its code, never its message; there is no URL, text or chat id in any log line.

## Logs

One JSON line per event (`lib/log.js`), the modules' own field names added with `Log.allow` (none refused, none of
`Log.NEVER`). Receiver: `report` (car, trip, result, complete, ms, segs, rows, runs, runs_car, warn_n),
`report_runs` (a warning: car, trip, seq of the first segment whose meta.runs was refused, n of them, why
`meta_runs`), `report_health` (a warning: car, why, n of the rows made again), `report_queue` (car, trip, kind, result, why, silent, removed_n), `report_sweep`, `report_dir` (with «на сервере: sudo chown -R 1000:1000 data»),
`tg_action` (kind, n). Bridge: `tg_start`, `tg_on`, `tg_api` (method, status, code, ms), `tg_bind` (result, n),
`tg_unbind`, `tg_cmd` (kind), `tg_send` (kind, result, status), `tg_dir`, `tg_file`.

## Tests

`node tools/report_check.js [--verbose] [--only=1,2]` from the repo root, offline: the real receiver with the module
on 127.0.0.1, segments made by `shared/rec_format.js`, a fake Bot API on 127.0.0.1, a network fuse that fails any other
host or DNS lookup; a virtual clock for the receiver and for the bridge. Sections: 1 runs, 2 reports through the
receiver, 3 warnings, 4 tyres, 5 records and pages, 6 queue and answers, 7 the bridge, 8 canaries (token, chat id,
code), 9 memory, 10 one writer, 11 files from the bridge's side, 12 log fields and the fuse, 13 the car's own runs
(meta.runs taken, the search's fallback, no doubles across segment borders and boots, bad lists, the order, the
words, a report of 0.31.0 computed again; after the update the reports of 0.31.0 before any newer trip, oldest
first), 14 the drive modes, 15 the car's history (the row, the habit, refuels and tanks, the words, «Состояние», the update
from calculation 3 without a message or a changed record, late and deleted trips, 1000 trips), 16 the refuel's own message.
