# Trip reports, records and the Telegram bridge

The receiver turns every finished trip into a short report: distance, time, speeds, the 0-100 and 80-120 runs (the
car's own times since Cat Clusters 0.31, else found in the rows), temperatures, tyres, warnings only when something is
wrong. The owner sees it on the trip page and on
«Рекорды», and gets one Telegram message per trip and one per refuel; answered with a price, that one says what the last
tank and a kilometre cost. A summary of every week and month comes too (0.37.0). A photo of
a receipt or a work order is read by Claude and filed (0.38.0): PAPERS.md; here only what it touches. «Техсостояние» (0.43.0), what was done to the car and what is due, with its reminders (`health-<car>-…`, at the end of a sweep): HEALTH.md. «Состояние» (0.35.0) shows the tyres against their own habit and the
fuel from one refuel to the next. This file is for whoever changes that code.

| part | files | runs in |
|---|---|---|
| the receiver's module | `lib/report_web.js` (sweep, queue, actions), `lib/report_calc.js` (runs, tyres, warnings; the runs' search is `../shared/runs.js`, the car's own timer), `lib/car_health.js` (the car's history: tyres at 20 °C, refuels and tanks; pure functions), `lib/car_sum.js` (the weekly and monthly summary: the calendar, when it is due, its numbers; pure functions), `lib/report_price.js` with `lib/fuel_price.js` (what the owner paid), `lib/report_papers.js` with `lib/paper.js` (his receipts and work orders, PAPERS.md), `lib/report_text.js` (Russian texts), `lib/report_pages.js` (pages), `lib/report_store.js` (files), `lib/report_io.js` (careful file access) | `receiver` (it has the trips; no network) |
| the bridge | `tg/main.js` (loops, binding, commands, sending), `tg/bot.js` (Bot API client), `tg/papers.js` with `tg/claude.js` and `tg/exif.js` (papers) | `tg` (outbound to api.telegram.org, and to api.anthropic.com with a key; sees only `data/tg`) |
| tests | `../tools/report_check.js`; papers: `../tools/papers_check.js`, `../tools/papers_bridge_check.js`, `../tools/papers_e2e_check.js` | Node 20+, offline |

`receiver.js` loads `lib/report_web.js` by itself (`MODULE_FILES`); nothing else in the receiver knows about reports.
The receiver never reads `RECV_TG_TOKEN` or `RECV_CLAUDE_KEY`: only the bridge does. The two processes talk through files in `data/tg`
only.

## When a trip is done

A trip's view (`trips.js tripView`, from the receiver's in-memory index) is:

- **final**: its last segment by seq says `final: true` (the car writes that at `end`, `sleep`, `provider`, `off`,
  `exit`) and no seq from 0 to the last is missing;
- **a copy** (0.49.0; API.md «Two apps in one car»): another app of the car recorded the same drive longer. No report. One that had its report while it was alone loses it at the next sweep:
  its rows leave the history and the tyres, the records are made anew, and what was told of it goes to `copies` in `index.json`, so the longer trip is not told of again;
- **partial**: otherwise, once nothing came for `RECV_REPORT_WAIT_H` hours (default 6, 1-72): the car may have lost
  segments (its ring on the flash) or the last one never came.

A report remembers its **basis** `{segs, last_seq, final, missing_n, calc}`. When a later segment changes it, the
report is computed again quietly: there is never a second message. A variant of a seq (same seq, other bytes) does not
change the basis. `calc` is the calculation's version (6 since receiver 0.37.0, the engine's and the idling time; 5 since 0.36.0, the fuel level only while driving; 4 since 0.35.0, the car's history; 3 since 0.34.0, the
drive modes' time; 2 since 0.31.1, the car's own runs; reports of 0.31.0 have none): an older report is computed again once, quietly, three a minute; until then its trip page says «Отчёт
скоро пересчитается по новым правилам». Reports without a `calc` (0.31.0) go before any other trip, oldest first: a
report's records are judged against the earlier trips' runs in `index.json`, and 0.31.0 kept there the rows' estimate
without a source also for a trip the car timed, so a newer trip judged against it would take a slower time of the
car's for a record, for good (review S-1 of 17.12.2026). A trip that ends meanwhile waits for those (its message too:
silent after an hour). Reports of `calc` 2 to 5 have the same runs as 6 (`RUNS_CALC` in `report_web.js`; 3 adds only
`modes`, 4 and 5 only the history, 6 only `engine_ms` and `idle_ms`), so they wait with the other older trips by their trip's end, and a trip that ends after
the update goes first.

A report made again only because the calculation changed (the same segments) queues **no trip message at all**, also when its
own was held back then (`no_chat`, `old`, ...); only `bridge_off` keeps its way (below). A refuel of the last 14 days that no
message has named is told all the same («The refuel's message», below). What the history says of a trip
needs the trips before it, so while older reports wait for their row in `health.json` (`waiting`: `calc` under
`HEALTH_CALC`, the trip still on the server and not failed twice, an hour apart: once may be a full disk) a newer trip's
report says nothing of refuels or lost pressure, nor does its message (`health_wait` in its index entry); once they are
done its file is corrected (`correctOthers`, no new calculation, no message). «Состояние» says how many are left
(`counting`, without one that failed) and shows nothing of the part that is there. A report of `calc` 5 has its row already
(`HEALTH_CALC` is 5): while those are made again for 6 nothing waits for them but the summary, «Состояние» stays whole, a
new refuel is told at once, and no later report is corrected, for the rows come out the same.

The sweep is a timer of the module: first after `cfg.reportFirstMs` (120 000 ms), then every `cfg.reportSweepMs`
(60 000), one trip at a time. A pass ends after `cfg.reportWorkMs` (20 000) of work; while there are trips left the next one follows at once, else at the timer. After
each trip it rests for half the time that trip took, 5 to 200 ms, so that the pages stay quick (`cfg.reportBatch`, none by default, still limits a pass by their number). After the reports of an older `calc`, trips
that ended within the last day go first (their message is waiting), then the older ones, each group oldest first. A
first start over old data, or an import, catches up some 350 trips a minute on a Mac (until 0.48.0 three trips a minute: 3000 took 17 hours). Meanwhile `counting` (how many are left) is in the
answers of «Данные», «Рекорды», «Техсостояние» and a trip's report, and the pages say it. The first pass waits so that the start stays light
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
reports, `tyres.json`, `records.json`, `state.json`, and last the index entry, which is what marks the trip done: a crash or a
full disk anywhere before it leaves the trip to be computed again, and the later ones corrected again.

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

**Another set of wheels** (0.37.0). A winter set, or a new tyre, set 0.2 lower would be «Шины ниже ... пора подкачать» or a
puncture: the owner says so with «Сменил колёса» on «Состояние», and each wheel's habit starts anew.
`reports/<car>/wheels.json`: `{ v: 1, marks: [{ at, set }], todo? }`, by place, 200 at most: one more is refused, and the page says so.

- `at` (ms) is the place in the history: a trip with `sort` >= `at` was driven on the other set. «Сейчас, после последней
  поездки»: the moment of the press; so a trip driven before it and sent later is still on the old set. «Перед поездкой ...»:
  that trip's `sort`. `set`: when the button was pressed. Two presses with no trip in between are one mark, the later press.
- «Перед поездкой ...» moves the mark pressed last when that one lies after this place and can still be taken back (a week):
  «Сейчас» was pressed before the first trips on the new wheels were here, so they were taken for the old set (and may have had
  their «Шины ниже» in Telegram). The form says so. A mark before this place, or an older press, stays: another change.
- `walk` begins all four wheels anew at a mark: no habit until 3 trips after it, no level, and nothing counts as said, for the
  reports and for the messages. A mark after the last trip changes nothing of that trip's report; «Состояние» (`view`) shows no
  figure and no verdict of the old set then, and says how many trips are to go. The old trips stay in the table and on the
  chart, whose lines break at a change. The partner rule (`tyre_slow`) compares only the trips since the last mark before the
  trip.
- The reports of the trips after the mark are corrected at once, in both directions (`correctWheels`; «Отменить» gives back the
  very words there were): their warnings, `warn_n`, `/last`. Never a message, and none is taken back. The mark is written
  first, with `todo` (from where on the reports are still to be corrected); after a crash or a full disk the next sweep does it.
- «Отменить» takes back the mark pressed last (not the last by place; a moved one goes, it does not move back), and is offered
  for a week. The page sends which one it means (`set`), so a button pressed twice, or on an old page, takes one.
- 3 trips on wheels that send no pressure (a set without sensors): «Машина не передаёт давление», not «нужно ещё 3 поездки» for
  ever.

`POST /car/wheels` (`car`, `before`: empty or a trip's id) and `POST /car/wheels-undo` (`car`, `set`) are forms like those of
`/tg`: the session, the same origin, the CSRF token; the answer is a redirect to `/car?car=<id>&m=<code>` (`wheels`, `undo`,
`notrip`, `nomark`, `nocar`, `norep`, `error`: `report_pages.js CAR_MSG`). They wait for the trip being computed, and the sweep's
next one for them (`report_web.js serial`): both write the index, the history and the reports.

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

Their history is `reports/<car>/tyres.json` (the last 20 trips with tyre data). An older trip than these (it came late, or its
report is made again) is judged by the differences in the reports before it. Two trips, a recovered wheel or another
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

**A period** (`period`, for the summary): the litres and the kilometres from the end of the last trip before it to the end of its last
one, so with what the recorder missed, both alike. `walk` keeps a running total of the litres burned after every trip (the
closed tanks' and the open one's), and a period is the difference of two of them: whole-litre steps cancel out instead
of adding up. No litres when a refuel went by unrecorded in it (as `gap`), or when the level was last known 10 km or more
(`moreKm`) before one of its ends; «не меньше» when 10 km or more went by unrecorded right before a pump, and its l/100 km is
that of the rest. The odometer unknown at an end, or gone back in between: the trips' own kilometres added up, and no
l/100 km. The next period is not harmed by either.

The first trip after a refuel has it in its report (`refuels`): «Заправка: ≈25 л. Прошлый бак: 240 км, ≈38 л (≈16 л/100 км)»,
or only «Заправка: ≈25 л» when nothing was driven on the last tank. Telegram gets it as a message of its own (below). The oil level is not used: the car this was made on has
never sent one.

## The price

The owner answers a refuel's message in Telegram with what he paid (0.37.0): `9500`, `9 500 дин`, `1.629 €/л`, `198 за литр`. A
number, a currency or none, «за литр» or not, and nothing else in the message (`fuel_price.js parse`); anything else gets the help, as
before.

1. **The bridge** keeps Telegram's number of each message it sent (`mid` in `sent.json`), so it knows what a reply is about, and
   appends `{ n, u, at, values, per, cur, re }` to `out/prices.json` (500, 50 before 0.50.0; only those that the receiver has done, `in/prices.json`, make room, and when none has, a new one is refused and he is told): `n` only grows (the last one + 1, at least the
   time in ms, so also when the file was lost), `values`: how the number may be read (`1.629` is 1629 or 1,629), `per`: `'l'` or null, `cur`
   or null, `at`: when he wrote it (Telegram's time, but not before the messages that were sent to him by then), `u`: the update it came in, `re`: the id of the `fuel-` or `price-` message replied to; null: no reply, or one to a
   trip's message or a summary; `fuel-unknown`: a reply to a message that it has no number of (sent before 0.37.0, or over 200 ago) and whose
   time does not say which refuel it was. The prices of a batch are written before the batch's `offset`: after a crash Telegram gives them
   again, and `u` says which are there already. Never the words themselves. It answers nothing
   itself, but «Не получилось записать, попробуйте ещё раз» when the file cannot be written. An edited message is not seen.
2. **The receiver** looks at that file every 3 s (`cfg.reportPriceMs`; an `lstat`, it is read only when it is another one) and at every
   sweep. The sweep and the answers go through one queue (`report_web.js serial`), as the wheels' button does: all write `reports/`.
3. **The refuel.** `re` a refuel's message: its note in `tg_fuel`, or the `'same'` note that stands for it now, then the refuel of
   today's history that is the same one (`car_health.js sameFuel`; of several the nearest by the odometer), so a refuel that went to a late trip is
   found there. `re` an answer `price-<n>`: the refuel that one was put to; if it had no record, what that one replied to. No `re`: the newest
   refuel of all cars that had been told of when he wrote, at most 14 days old by then. None, or `fuel-unknown`: «Не знаю, к какой заправке это.
   Ответьте ценой на сообщение о ней»: a guess would replace the price of another one.
4. **The sum or a litre's price** (`fuel_price.js judge`): by the litres and the currency's plausible price of a litre; no number is
   both. Without a word of the currency: the server's own (`RECV_CURRENCY`; empty: RSD with `RECV_TZ=Europe/Belgrade`, else EUR), and
   where the number makes no sense in it that of the owner's last answer. Neither: «Не похоже на цену», with
   examples of that currency's size, and what was known before stays.
5. **The record** in `reports/<car>/prices.json`: `{ n, id, odo, lo, t, litres, more, value, per, cur, at }`: the refuel's place and time as in
   `tg_fuel`, its litres, the answer. The litres are looked at again at every sweep (`refresh`): the gauge was still climbing when the message
   went, or a trip from before the pump came after the answer; what the answer said stays said. One per refuel: a later answer replaces it. The newest 500, those before them by years (KEEP.md): a paper's row there has the price he had typed in it too, and gives it back when he deletes the paper. Kept when the
   trips go: nobody can type them again, so a file that cannot be read now is never written over, and a broken one is kept
   as `prices.json.bad`.

```
Записал: 9 500 дин за ≈25 л, ≈380 дин/л
Прошлый бак: 240 км, ≈38 л, ≈14 400 дин
Километр: ≈60 дин
```

The last two lines: what it takes to fill back what the tank that ended there burned, at this price; from 50 km on, not after a
`gap`. With `more` (kilometres unrecorded before the pump) the litres filled are not known, so a sum gives no price of a litre and
the answer asks for one; with a litre's price the tank costs «не меньше», and a kilometre is that of the recorded part
(its l/100 km).

**Once each, none lost**: the record is written, then the queue file `price-<n>`, then `n` in `reports/prices_seen.json`; an `n` up to that is done.
A crash in between does the same answer again: the same record, and the message is found in the queue or in `sent.json`. What
fails (a full disk, a file that cannot be read) is tried again at the next sweep. The file is there before the first record is (`n`: 0). Lost: whatever has a
record or a message is done, and so is an answer over a day old. The file is another process's: each field is checked
(`answersOf`), a link is not followed.

The refuel's message says how to answer (`Ответьте ценой, например 9500: посчитаю, во сколько вышел километр`; with `more` a litre's
price) while the car has fewer than 3 prices, with an example for these litres in the server's currency.

**From a receipt** (0.38.0, `report_papers.js follow`): the same list has records `{ id: 'paper-<n>', odo, lo, t, litres, more, value, per: 'l', cur, at, doc: '<the paper's id>', typed? }`,
without `n`. They follow the papers: made anew from `papers/index.json` at every change, gone with the paper (one whose photo nobody knows any more, because that file was lost, stays: PAPERS.md). One per refuel as before: of a typed price and a receipt
the later one counts, and a typed one that a receipt replaced stands again when the paper is deleted (`typed`). A receipt's currency is not «the last answer's». A text that is a reply to a paper's
message is a correction of that paper and never a price.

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
hardest braking (`g_long` min), the longest trip (km). A trip that is not there any more (deleted by a server before 0.50.0 with `RECV_ON_FULL=prune`) keeps its lines, marked
«поездка удалена» without a link. A report's `records` lists the kinds whose best `ok` run beats every earlier trip's
in that order (so the first car's own time is a record over older estimates of the search). The pages mark the car's
own times «машина».

## «Состояние»

`/car` in both looks (`report_pages.js car`, `web/src/pages/car.tsx`) from the same data, `GET /ui/api/car[?car=<id>]`
(behind the login): the tyres now, their habit, the state in words, the trips' pressures, the current and the closed tanks, and
the button «Сменил колёса» («Another set of wheels»).
Its shape is at the top of `lib/car_health.js`. The car asked for when it has reports, else the one that drove last. A
trip deleted from the server stays in the table without a link (`tripThere`). A car that never sends the tyres'
temperatures (after 3 trips) or the fuel level is told so (`seen`), not promised a figure after more trips. While old trips
are being counted after an update: «Сервер считает старые поездки: осталось 9», nothing else. A closed tank has `cost`
(`{ sum, km, cur, text }`, «≈14 400 дин · ≈60 дин/км», `report_price.js costs`) when the refuel that ended it has a price;
`fuel.price` is the last one. `service`: «Обслуживание» from the work orders, null without any (PAPERS.md). The trip's JSON (`/ui/api/trip`) has the refuels as
`report.refuels: [{ text, litres, more, tank }]`; the new warnings are among
`report.warnings`.

## Files

```
data/reports/                          the receiver's alone (no other container mounts it)
  <car>/index.json                     { v, trips: { <trip>: { basis, at, queued, tg_skip, sort, start, end, runs, ... } }, tg_sum?: { week: '20261214', month: '202611' }, copies?: { <trip>: { basis, queued, tg_* } } }
  <car>/<trip>.json                    the report (below)
  <car>/health.json                    the car's history (above): the newest 1000 trips; those before them in health.<year>.json (KEEP.md); health.json.bad: a broken one
  <car>/wheels.json                    { v, marks: [{ at, set }], todo? }: the owner's «Сменил колёса» (above)
  <car>/records.json, tyres.json, state.json
  <car>/prices.json                    { v, prices: [record] } what the owner paid (above), the newest 500; those before them in prices.<year>.json (KEEP.md); prices.json.bad: a broken one
  bmw_said.json                        { v, lock, open: { key, at } | null, lost_n, lost_at, sent }: what Telegram was told last of BMW's data (CARDATA.md «The warnings»)
  prices_seen.json                     { v, n } the last answer of out/prices.json that was done
  tmp/                                 tmp of EVERY file the receiver writes here, in data/papers and in data/tg
data/papers/                           the receiver's alone: index.json, files/ (PAPERS.md «Files»); uploads.json: the papers of the phone app that were handed to the bridge
data/tg/                               mounted read-write into the tg container
  in/control.json                      R  { bind: { code_sha256, exp, n }, unbind_n, unbind_why?, test_n }; unbind_why 'closed': by passwd.js (logins.js), not by «Отвязать»
  in/answers.json                      R  { v, at, status, last, help }
  in/papers.json                       R  { v, seen, gone, kept? } which papers the receiver has, which the owner deleted, which could not be read and lie in papers/unread
  in/prices.json                       R  { v, seen } the last of out/prices.json that is done
  in/up/<id>-<i>.<jpg|pdf>, <id>.json  R  a paper sent from the phone app: its pages, then the manifest { v, id, at, note, pages } (APP.md, PAPERS.md «From the app»);
                                          the bridge reads it and deletes nothing there, the receiver removes it once the bridge's job has the pages
  queue/<id>.json                      R creates, T deletes   { id, kind: 'trip' | 'fuel' | 'sum' | 'test' | 'bmw' | ..., text, silent, created }
  out/status.json                      T  { v, on, why (null | 'connecting' | 'no_token' | 'bad_token'), bot, at, last_ok, last_err, chat (bool), sent_n, failed_n, burned_n, conflict (when the last 409 came | null), papers }
  out/chat.json                        T  { chat_id | null, bound_at, bind_n }
  out/sent.json                        T  { v, sent: [{ id, at, ok, code?, mid?, w? }] } the last 200; mid: Telegram's number of the message, w: of which bot and chat
  out/prices.json                      T  { v, prices: [{ n, at, values, per, cur, re }] } the owner's prices, the newest 500 (above)
  out/papers.json, out/papers/         T  what was read of his photos, and the photos (PAPERS.md); papers.json.bad: the last list that could not be read
  out/state.json                       T  { offset, heard, bot, old, applied: { bind_n, unbind_n, test_n, forget_n }, fails_n, fails_for, fails: { <mark of a chat>: n }, bye }
  tmp-n/                               T's tmp
```

Every write is atomic (`files.js writeAtomic`: tmp 'wx' 0600, fsync, rename, fsync the folder). One writer per file:
the receiver never writes `tg/out`, the bridge never writes `tg/in` (`report_check` §10 runs each with the other's
folder at 0500). That holds for `tg/in/up` too: a page of the phone app's paper is streamed into `reports/tmp` and renamed
into `in/up`, the bridge copies it into its own `out/papers` and leaves the original alone (§10 has the bridge read such a
paper with `in/` and `in/up` at 0500, and the receiver take one with `out/` at 0500).

**What cannot be read is never written over** (0.50.0, `report_io.js readOwn`; `tools/unread_check.js`). A file of his that is about to be changed (`reports/`, `papers/`,
`faults/`, `cams/in/`) is read by one reader: missing is empty; an errno, a link or one that is too long refuses the change (the car's index: its trips wait, the other cars' go on); a
broken one is renamed to `<file>.bad`, or `.bad2` ... `.bad99` when that is taken (no earlier copy is replaced), with one line `file_broken { name }`. An index that could not be
written stays marked and goes to the disk at the next sweep. A broken `reports/<car>/index.json` is made again from the trips that are on the server: a report whose trip is gone
stays on the disk, but the records no longer count it. The bridge does the same with its own `state.json`, `sent.json` and `prices.json`.

**The bridge is not trusted with the receiver's files** (`report_io.js`). The tg container runs as the same uid with
`data/tg` writable, so it could put a link, a FIFO or a huge file where the receiver works. So: the receiver's tmp is
`reports/tmp`, never a folder in `data/tg` (a tmp folder swapped for a link to `..` would make a start-up clean-up wipe
`keys.json`); every folder written into is checked to be a real folder first (`unsafe_dir`); files of `tg/out` are
opened `O_NOFOLLOW | O_NONBLOCK`, must be plain files of at most 1 MiB (`papers.json` 4 MiB, a page of a paper 15 MiB), and broken JSON is null; tmp clean-up removes
only plain files named like our tmp files, never recursively; a queue file is removed with unlink (a link goes, never
its target). The bridge reads `tg/in` and the queue the same way. `tg/in` and `tg/in/up` are checked to be real folders before
every rename and unlink of a paper's page or manifest there, and `in/up` is listed as plain files with names of ours only.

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
  cold_ms, modes: [{ mode, ms }], engine_ms, idle_ms, health: { p20, n, odo0, odo1, fuel0, fuel1, ups? },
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

`engine_ms`, `idle_ms` (since 0.37.0, calculation 6; also in the trip's index entry): the time the engine ran (the held rpm at
300 or more, `TH.engineRpm`) and the part of it in which the car stood (the held speed known and at most 3 km/h,
`TH.idleKmh`), by the same steps as `modes`. Start-stop has the rpm at 0, so it is neither. A trip without a single rpm has
null for both, not 0. Only the summary uses them.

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
Ответьте ценой, например 5000: посчитаю, во сколько вышел километр
https://<RECV_DOMAIN>/car
```

With a receipt already there (the papers are filed before this in the same sweep) it has `По чеку: 45,62 л, 9 170 дин (201 дин/л)`, what the tank and a
kilometre cost, and no question. The time is the start of the first trip that has the new level (or when it rose inside a trip). «С начала записи 17.12:»
for a `first` tank. It is apart from the trip's message because the car sends its trips up to days late (half of the
first 20 came more than twelve hours after they ended), when a trip has no message any more, and because the history may know a refuel only after older
trips were counted. At every sweep the refuels without a note in `index.json` (`tg_fuel`, one per refuel of the trip) are
looked at. A note and a refuel are the same one when the ways between the last level before (`lo`) and where the new one was
seen (`odo`) meet, or miss each other by 10 km at most (12 h without an odometer). A refuel's own note, with the same `odo`,
comes first. After 12 notes a trip is told of no more, whatever its data say (an odometer that jumps back):

- not older than 14 days, else `'old'`; the bridge off or no chat bound: it waits;
- every trip before it that is on the server has its row in the history (one still coming in is waited for, at most
  `RECV_REPORT_WAIT_H`; one that failed twice is not); with `more`, the missing trip has as long to come (`unsettled`: a receipt waits
  for its refuel by the same rule);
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

**The summary** (0.37.0, `lib/car_sum.js`, `report_web.js summaries`): one message for the week (Monday to Sunday) and one for the month that
ended last, in `RECV_TZ`: `tg/queue/sum-<car>-w-20261214.json`, `sum-<car>-m-202611.json`, never silent. `RECV_TG_SUMMARY`:
`week,month` (default), `week`, `month` or `off`; anything else stops the start.

```
📊 Неделя 07.12 – 13.12
121 км · 18 поездок · 3 ч 36 мин за рулём
≈19 л (≈16 л/100 км), ≈3 720 дин
Стоял с заведённым мотором 2 ч 20 мин (39 %), это примерно 2–3 л
Неделей раньше: 98 км, ≈15 л/100 км
Запись идёт с 09.12
https://<RECV_DOMAIN>/car
```

What is not known has no line. A trip belongs to the period it started in. The kilometres and the litres are `period`'s («Fuel»
above), so they may be more than the trips' own together. The money is the litres at the price of the last refuel that has one by
the period's end (`fuel_price.js at`). Standing with the engine on: from 10 minutes, with its share of the engine's time, and
only when the trips that know their rpm have nine tenths of the driving time. Its litres, from half an hour, are **an
estimate, not a measurement**: the car sends no flow, and a warm two-litre petrol engine idles at about 0.8 to 1.2 l/h, more
when cold or with the air conditioning; hence a range in whole litres («около 1 л» when it is one). «Неделей раньше» only
when the history began before that week did; «Запись идёт с …» when it began inside this one.

It goes at the first sweep at which all of this holds:

- between 9:00 and 21:00 local, at most 6 days after the week or 10 days after the month;
- the period's trips are there: one that began after it has been counted (the car sends the oldest first), and none of the period's
  is still coming in; or 48 h have passed since nine o'clock of the day after it. A finished trip that only waits to be counted
  is waited for in any case (not one that failed twice): after an update half of the week's idling would make a wrong sum;
- something was driven in it, the bridge is on, a chat is bound.

Once each: `tg_sum` in `index.json` keeps the last key of each kind; it is written after the queue file, and a crash in between finds
the file, or `sent.json`. One that expired in the queue is not told again: the next one comes. So the update itself sends at
most the last week's and the last month's, once their trips are counted again.

Since 0.34.0 the receiver also queues a note of each new login to the site and, at most once a day, of a login storm (receiver.js
`noteMaker`, README «Пароль»), under the same conditions (the bridge on, a chat bound): «Вход на сайт: iPhone · Safari,
19.12 в 03:15. …», the device label and the time, never an address. Their ids are `auth-login-<ms>-<hex>` and
`auth-storm-<ms>-<hex>` (since 0.34.1; the queue takes `trip-`, `fuel-`, `price-`, `paper-`, `sum-`, `test-`, `auth-` and, since 0.41.0, `bmw-`), so «Telegram» lists them as
«вход на сайт» and «попытки входа» (a paper's answer, `paper-<n>`: «документ»).

**A warning that is not about a trip** (0.41.0, `lib/report_bmw.js`, CARDATA.md «The warnings»): each sweep looks at what BMW's helper left in `data/cardata/out`. A car that BMW says is not locked,
or has a door, a window, the boot or the bonnet open, for ten minutes by BMW's own times, and was seen so by a request made after them, gets `bmw-lock-o<odometer>` or `bmw-open-o<odometer>` («машина не
закрыта», «открыто»): once a parking, because the id is the parking's. A login that BMW refused gets `bmw-lost-<n>` («доступ к BMW»). They wait for the bridge and a chat like the others, but not
longer than twelve hours: old news is not told.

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
  the offset in `state.json`, saved before the batch is handled; at most 20 at once (100 while a broken `chat.json` keeps everything unconfirmed, below), and when the answer is still over 4 MiB, half as many, down to
  one, which is then passed over with a log line: a stranger's long messages must not hide the owner's) and, every 5 s, the queue in name order.
- Its pulse: `status.json` `at` every 5 min; `/tg` says «Мост Telegram не отвечает с …» once it is 15 min old.
- The next offset is the last `update_id` of the batch + 1, **also when that is lower**: after a week of silence Telegram may number the updates anew.
  Two days without an update (`heard`; Telegram keeps them for one) and the bridge asks with offset 0.
- **Numbers of messages** count for one bot and one chat only. `w` beside each number kept is the first 16 characters of the sha256 of the bot's id (it stands before the colon of the token) and the chat's; a
  number with another `w` is not looked at. `old` in `state.json`: the `w` of the numbers written before 0.50.0. Another bot's token (`bot`): offset 0.
- `/start <code>` from any chat (also «1234 5678» as the page shows it): the sha256 of the code against
  `control.json`'s, not expired, not used (`applied.bind_n`), fewer than 5 wrong tries of this chat and 300 of all chats for this `bind.n`. Right: the
  chat goes to `chat.json`, «Готово. Сюда будут приходить отчёты о поездках. Команды: /status, /last.». Wrong: a short
  answer, at most 4 times; the 5th burns the code for that chat, then silence until a new code; the 300th of all burns it for everybody (`status.burned_n`).
- **Private chats only** (0.50.0): any member of a group could command. The right code sent in a group binds nothing and is burned (all there have seen it), with a word why. A group bound earlier still gets the
  reports, also after it became a supergroup (400 with `migrate_to_chat_id`); its commands, photos and prices get a word why not, and «Telegram» on the site says so.
- From the bound chat: `/status`, `/last`, `/help` from `answers.json`; a price goes to `prices.json` (above) without an
  answer of its own; a photo, a file and a reply to a paper's message go to `papers.js` (before the price, PAPERS.md); a video, a voice message, an audio
  file: «Видео и голос не читаю. Чек пришлите фото, поправку напишите текстом»; a sticker, a location, a service message: nothing; any other text: help. Any other chat: no answer
  at all.
- `chat.json` that cannot be read, or is broken, at a start (0.50.0): the bridge does nothing and says so in the log once a minute (`tg_file`); not one update is confirmed to
  Telegram, which keeps them for a day. It goes on by itself once the file can be read. A broken one he lets go of on the site: «Отвязать» or a new code; it is kept as `chat.json.bad`, and
  what he wrote meanwhile is taken as his once he is bound again (not after a restart in between).
- `unbind_n` grew: `chat.json {chat_id: null}`, applied only once that is written (tried at each look at `control.json`, nothing but its farewell is sent meanwhile); queued messages wait (and expire after 24 h).
- A chat that is out, unbound or replaced by another one, is told so (0.50.0): first the notes about logins (`auth-*`) that wait in the queue, then that
  it is out. The change itself does not wait: what is still to be said is `bye` in `state.json` (the last 5 chats, a note at most 1000 letters), tried again for a day, dropped when
  Telegram answers 400 or 403. The same chat bound once more hears nothing of it. A binding that cannot be written to `chat.json` is refused, and the farewell taken back.
- Sending: `sendMessage` with `link_preview_options: {is_disabled: true}` (else Telegram itself would fetch the trip
  page's address), `disable_notification` from `silent`.

| answer | what the bridge does |
|---|---|
| 200 ok | `sent.json` `ok: true`, then the queue file is deleted; one that cannot be deleted is not sent again |
| 429 | waits `parameters.retry_after` (at most an hour), then the same message again |
| 5xx, network, timeout | pauses 5 s, doubling to 10 min; the file stays |
| 400 | refused: the file deleted, `sent.json` `ok: false, code: 400`, `failed_n` |
| 403 (blocked by the user) | as 400, and `status.last_err = 'blocked'` until a message is delivered or the chat changes; never for another chat than the bound one |
| 401 | `on: false, why: 'bad_token'`; every request stops for an hour, then `getMe` again |
| 409 on `getUpdates` | `deleteWebhook` once, then 60 s pauses; again within 10 min: `status.conflict`, and «Telegram» says for an hour that another program reads the bot's messages |
| a message over 24 h old in the queue; one of BMW's two warnings (`bmw-lock-…`, `bmw-open-…`) over 1 h old | refused `expired`, not sent (a refuel's is queued again, see above) |

The token lives in the bridge's memory only: it is in the request path (`/bot<token>/<method>`) and nowhere else; a
network error gives its code, never its message; there is no URL, text or chat id in any log line.

## Logs

One JSON line per event (`lib/log.js`), the modules' own field names added with `Log.allow` (none refused, none of
`Log.NEVER`). Receiver: `report` (car, trip, result, complete, ms, segs, rows, runs, runs_car, warn_n),
`report_runs` (a warning: car, trip, seq of the first segment whose meta.runs was refused, n of them, why
`meta_runs`), `report_health` (a warning: car, why, n of the rows made again), `report_queue` (car, trip, kind: `fuel`, `sum-week`, `sum-month`, none for a trip's; result, why, silent, removed_n), `report_price` (car, trip, n, result `saved`, `not_a_price`, `no_refuel` or `error`; never the money), `report_sweep`, `report_dir` (with «на сервере: sudo chown -R 1000:1000 data»),
`report_papers` (PAPERS.md «Logs»), `bmw_action`, `bmw_warn`, `bmw_file` (CARDATA.md «Logs»), `tg_action` (kind, n), `wheels` (car, kind `now`, `before` or `undo`, result, n of the marks). Bridge: `tg_start`, `tg_on`, `tg_api` (method, status, code, ms), `tg_bind` (result, n),
`tg_unbind`, `tg_bye` (result), `tg_conflict` (another program with the token), `tg_cmd` (kind; `price`, `paper`: one came, not which; `other`: a video or a voice), `tg_paper` (PAPERS.md «Logs»), `tg_send` (kind, result, status), `tg_dir`, `tg_file`, `tg_tone` (n: the server's own examples of a tone, VOICE.md).

## Tests

`node tools/report_check.js [--verbose] [--only=1,2]` from the repo root, offline: the real receiver with the module
on 127.0.0.1, segments made by `shared/rec_format.js`, a fake Bot API on 127.0.0.1, a network fuse that fails any other
host or DNS lookup; a virtual clock for the receiver and for the bridge. Sections: 1 runs, 2 reports through the
receiver, 3 warnings, 4 tyres, 5 records and pages, 6 queue and answers, 7 the bridge, 8 canaries (token, chat id,
code), 9 memory, 10 one writer, 11 files from the bridge's side, 12 log fields and the fuse, 13 the car's own runs
(meta.runs taken, the search's fallback, no doubles across segment borders and boots, bad lists, the order, the
words, a report of 0.31.0 computed again; after the update the reports of 0.31.0 before any newer trip, oldest
first), 14 the drive modes, 15 the car's history (the row, the habit, refuels and tanks, the words, «Состояние», the update
from calculation 3 without a message or a changed record, late and deleted trips, 1000 trips, a crash at each of a trip's last
writes, old reports made again), 16 the refuel's own message, 17 the engine's time, the
periods and the summaries (the other sections run with `RECV_TG_SUMMARY=off`: they count the queue's files),
18 the owner's price (what is one, the refuel it is put to, once over crashes and lost files, the texts, «Состояние», the
bridge, end to end),
19 «Сменил колёса» (the habits anew, the partner rule, the reports corrected and back, a mark moved, refusals, a crash, one queue with the sweep). The papers have checks of their own (PAPERS.md «Tests»).
