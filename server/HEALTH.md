# The car's technical state as one table

Since receiver 0.43.0. What was done and when, what is due: `GET /api/app/v1/health` (the phone app; its answer: APP.md «The table of the car's state») and «Техсостояние» on the site, `/car/health`. It fills itself from the papers, BMW and the trips; the
owner only corrects. The table is **counted anew each time** and kept nowhere, so a corrected, joined or deleted paper takes its work back by itself. Only the owner's own marks and
the reminders that went are kept: `papers/marks.json`.

| part | file |
|---|---|
| the rows, their names and default terms, which cars have them, what the words of a paper and BMW's list mean for them | `lib/health_rows.js` (pure, needs nothing) |
| the table, what a paper changed, the marks, the reminders, the sheet | `lib/health.js` (pure: today and the hour come in) |
| in the receiver: what goes in, the marks, the line of a paper's answer, the reminders | `lib/report_health.js` |
| the pages | `web/src/pages/car-health.tsx`, the old look in `lib/report_pages.js` |
| the checks | `node tools/health_check.js` (the counting; `--answers=FILE` writes the answers the app is built against), `node tools/health_web_check.js` (the real receiver) |

## Who is believed

The first that says something: **1.** the owner (a mark; the works he typed in a paper), **2.** a paper, **3.** BMW, **4.** our default. The table shows the one of higher trust and quotes BMW beside
it when it says something else (`also`).

- Our default is «обычно», never a prescription and never BMW's. When only the default says «пора» and BMW has time, the row is «скоро» with both terms in words (`soft`: no reminder).
- For a work that BMW counts but does not name, BMW's nearest service of any kind (`serviceDistance.next`, the earliest month of its list) is a lower bound: it softens our default too. It is
  never put on a row: nobody knows which work it is.
- BMW's word is left out when it was said on the day of the last change or before. When its end lies within 1 000 km / 45 days of the last change it is the end of the former period: the counter was not
  reset. The row then goes by the paper and says so.
- The owner's interval stands as he said it: «каждые 7 500» has no months. A mark with its own end («Действует до») beats his interval.
- The next service written on a paper with an oil change is that of the oil alone (as «Обслуживание» has it). Without one it is a row's only when that was the paper's single work and the term is at least half of what is usual
  for it; else it is nobody's and is said once above the table (`visit`), until the oil is changed or two months after its day. An end that lies before the work is misread.
- A paper that names only kilometres, when our months are over: «скоро» with both in words (`soft`).

## What a paper says (`reads`)

Each work has a kind; only `done` moves the last time:

| kind | when |
|---|---|
| `done` | a work named by `services` that neither a line nor the title contradicts; a line «замена …»; a part or a fluid on a workshop's paper |
| `part` | a top-up («долив»), the oil's filter without the oil |
| `bought` | goods on a receipt. It joins the work when that comes within 120 days. For 180 days the table asks «Уже поставили?» |
| `advised` | «рекомендуется», «предложена», «отказ клиента», «перенесено», «при следующем визите», everything in an offer («смета», Kostenvoranschlag): a row without a term becomes «скоро», no reminder. A later look that finds it good ends it, or the owner's «Проверили, ещё ходит»; after 18 months it is a note |
| `checked` | «проверка тормозов», «остаток 4 мм», «течь», «не производилась», «снятие и установка»: also when Claude named the work in `services` |
| `unsure` | a remark after the work that the lists do not know («на усмотрение»), or it is not said which axle, belt, tyres. The table asks |

A line is read clause by clause: «Замена передних колодок, проверка задних» is a change in front and a look at the rear. A verb goes to the things beside it; when two could be meant, the weaker one counts.

«Промывка двигателя перед заменой масла»: what stands behind «перед заменой», «до замены», «vor dem Ölwechsel», «pre zamene» is what another work was the occasion of, and says nothing of it being done; when `services` names it and nothing else on the paper does, the table asks.
What was given back («возврат», refund, Gutschrift, povrat) is neither bought nor done: as a line the line is left out, as the title the whole paper says nothing, but for works the owner chose himself.

A paper is a workshop's when a line of work names something done to the car (a delivery is none), when its title is a kind of document («заказ-наряд», «акт выполненных работ», «radni nalog») or when the title begins with the work
itself. Everything else with goods is a receipt, also «Набор для ТО», and a shop's word wins over a mileage: in doubt it is bought and asked about. In a record made by voice a part without its work is bought.
Works the owner chose himself are done, whatever the lines look like.
Front or rear, summer or winter, coupling or axle are read from the lines and the title, in Russian, English, German and Serbian. Not said: **no row claims it**; the table asks (`asks`), and
the answer is a mark on that paper. `sum` is of the work's own lines; a line that names two works counts for both rows.

## Time and kilometres

- An odometer that nobody has seen for 60 days says nothing on what is left: the date alone counts, and without a date the row has no state («Пробег неизвестен»). What an old odometer proves to be over stays over.
- Two papers of a work within 7 days (and 500 printed km) are one visit: the owner's values first, then the printed mileage, then the earlier day. Of two sums the larger; the part bought before is added.
- No odometer: from the trips of that day, «≈». No trips near: the date alone counts. No date: by the mileage. Neither: the work stands behind every dated one and has no term.
- A mileage that does not fit the trips (the rule of `report_papers.js`, and never less than before or more than after) is not used and is said. Of papers that contradict each other without trips
  the one with more against it is wrong; one against one, neither counts. Under 300 km it is a rounded number.
- The trips' odometer that falls by over 300 km is a changed cluster: everything is counted on one growing line, and shown by today's cluster.
- «скоро»: 1 000 km or 30 days before (a fifth of the interval when that is less; a vignette 3 days). «пора»: no kilometre left, or the day is over. BMW's month counts to its last day.
- Kilometres become a month by the last 180 days of trips (at least 14), standing days included; shown only when that comes before the date.
- What ends on a day: a mark replaces all before it. Of an inspection and a registration a car has one, so the newest paper counts. Policies and vignettes run side by side (ОСАГО and КАСКО, two countries), and **of several the nearest end counts**: a newer one takes the place
  of an older one only when it covers the same thing by its words (`which`), and, when one of the two does not say what it is, from 60 days before the older one's end (a vignette 3), or with the same title and no other seller. Two that should have been one show the earlier end: a word too many, not a month of silence.
  One that ended over 30 days ago is given up when another still runs. A newer paper that names no day changes nothing until the known one is near its end. A vignette asks for nothing a week after its end.

## Where the defaults come from

Public advice for ordinary cars, looked up in December 2026, on the cautious side. They are not BMW's numbers, and the row says «обычно».

| row | default | source |
|---|---|---|
| oil and filter | 10 000 km / 12 months | [motor1](https://de.motor1.com/news/713133/reifen-bremsen-ol-ubersicht-wechselintervalle/): every 1-2 years; the kilometres are our cautious choice |
| air filter | 30 000 km / 36 months | makers' plans of ordinary cars: [Kia](https://kia.com/sg/owners/owner-resources/quick-tips/car-care/parts-replacement-interval.html) 20 000 km, [Mazda](https://owners-manual.mazda.com/gen/en/cx-9/cx-9_8hb5ee18g/contents/07020101.html) 60 000 km or 3 years |
| spark plugs | 60 000 km | motor1 15 000-60 000; [Mazda](https://www.mazdausa.com/static/manuals/2025/cx-5/contents/07020801.html) 64 000 (turbo) to 120 000 |
| coolant | 60 months | between a yearly check with a change after 3 years (VW's finance house, as quoted by a search) and [Mazda](https://www.mazdausa.com/static/manuals/2017/mazda3/contents/07020301.html): 10 years, then every 5 |
| timing belt and rollers (the accessory belt is a row without a term; a seat belt is none) | 90 000 km / 72 months | [ADAC](https://www.adac.de/rund-ums-fahrzeug/ausstattung-technik-zubehoer/zahnriemenwechsel/): 60 000-240 000 km, 6-10 years. Early on purpose: a torn belt ruins the engine. Shown only when a paper or a mark speaks of it |
| fuel filter | 30 000 km diesel, 50 000 km petrol | motor1 |
| gearbox oil | 80 000 km / 96 months | what workshops pass on of ZF's advice: [Dietrich](https://kfz-dietrich.com/blog/getriebe-biz-automatik-oelwechsel-intervalle/) 80 000 km or 8 years; other pages say up to 150 000 |
| brake fluid | 24 months | motor1: 2 years |
| cabin filter | 20 000 km / 12 months | motor1; [ADAC](https://www.adac.de/rund-ums-fahrzeug/reparatur-pflege-wartung/klimaanlage-desinfizieren/): once a year |
| wipers | 12 months | motor1 |
| air conditioning | 24 months | motoring magazines: every 2 to 3 years |
| insurance | 12 months from the paper | the usual length of a policy, until the paper or the owner gives the day |

No number, only the age: pads, discs, tyres, battery (wear decides), oil of the coupling, the transfer case and the axle (no source we could stand on), alignment, inspection and registration (the country decides).

## In the receiver

What goes into a count (`report_health.js`):

| | from |
|---|---|
| the papers | the car's records of `papers/index.json` as they stand; `chosen`: he ticked the works himself; `sure`: the mileage is his word (typed, or «Всё верно») and is not judged by the trips |
| the odometer | both ends of every trip in the car's history (`reports/<car>/health.json`); BMW's when it is newer |
| BMW | `out/state.json` of the helper, read member by member (`bmw_state.js`), for the car that drove last alone: `odo_km`, `service_km`, `service_ym` and `cbs`, its services one by one (CARDATA.md) |
| what the car runs on | `powerOf`: the newest receipt that names its fuel; else a known fuel level: it burns something; **electric** only when everything says so (BMW tells a range and no fuel, three trips came without a fuel level, no paper speaks of fuel or an engine), for that puts the oil away. All-wheel drive: nothing tells it, so those rows come with the first paper about them |
| today, the hour | `RECV_TZ` |

The table is counted once and kept in memory until one of these changes. 300 papers take some 40 ms, a paper's line needs it twice.

- **A paper's line.** Whatever changes the papers (one that was read, a correction, «удали», a change or a deletion in the app or on the site) is compared before and after: «Обновил: масло. Дальше: масло обычно через 9 000 км или до
  01.12.2027». It stands in the answer in Telegram above «Не так?», in the app's answers of `paper/set` and `paper/delete` (`health`) and, for the card of a paper that was read later, in its record (`table`). A table that cannot be counted
  holds no paper up: there is no line then.
- **The oil** on «Состояние» and `oil` of the app's first screen are the row of the oil, so that the two never differ, nor does how long ago it was. The usual interval is not told there: those places have no word for it. The other works stand on
  «Техсостояние» alone; the old look of «Состояние» still lists them («Обслуживание», PAPERS.md).
- **Something said** (VOICE.md) is a paper like any other here (`spoken`): its record has the `line` in his tone and beside it `table`, what it changed.
- **The reminders** go at the end of the sweep, after BMW's, for the car that drove last and for any other that he has marked something of: `tg/queue/health-<car>-<when the last one was told>.json`, then `told` into the marks. After a crash
  in between the message is found in the queue or among the sent ones and does not go twice. Without a chat, or with the bridge off, nothing is noted: it goes once there is somebody to tell. `RECV_HEALTH_REMIND=off`: none at all.
- **Papers of before 0.43.0** are not read again: that costs money. They count by their works and lines. The last day of an old policy can be typed in the app (`until`).
- **Back to 0.42.0**: it reads all of this. It passes over `papers/marks.json`, `cbs` and the last days; works that it has no word for (`belt`, `transfer_oil`, `axle_oil`, `coupling_oil`, `registration`, `vignette`, `insurance`) are not in
  the `services` of a record on the disk but in the whole list beside it, `works` (`paper.js stored`), because its answer to the phone app would break on them. What he changes there stays when the server goes forward again: works that it showed him are as he left them,
  those that it could not show, and a last day that he had typed, are put back (`restored`). A paper that is read by Claude again there, by a correction in words, has what 0.42.0 reads: no last day, none of those works.

## The car's fault memory

An entry of the memory (CARDATA.md «The saved faults») can be about a work of this table: the wear sensors of the pads, a worn battery (`row` in `lib/fault_table.js`). The two must not contradict each other, so each is told of the other: `count()` gets those entries
(`faults.js entriesOf`: our own table's meanings alone, never Claude's), and its `done` goes back into the list (`faults.js answer`).

| the work was done | the table | the list of the faults |
|---|---|---|
| not known, or before the entry came | at least «скоро» (`soft`, so no reminder: an entry is no term), the first note says what the memory asks for and since when it was seen | as it is: «не откладывать», «показать мастеру» |
| on the day it came or later, by a paper, his words or his mark | by its own terms; a fact «Память машины» that the entry is still there | says that it was done on that day and that the entry may be left over; «не откладывать» becomes «показать мастеру» |
| at most 180 days before the car's **first** list (nobody knows since when the entries of that one are there) | the same as after it | the same |

An entry that comes back after the work asks again. With nothing due the head says «Ничего не просрочено»; beside an entry that should not be put off and has no row (misfires), or whose row he has put away, it says that the terms are in order but there are faults not to be put off.
All of it for the car that drove last alone, as everything of BMW's. A list that cannot be read, or BMW disconnected: the table without it.

## Reminders

`remind()` gives one message with all that became due, between 9 and 21 of the server's zone. «Скоро» once, «пора» once; «пора» covers «скоро». **Our own interval is said as ours** here too: «Масло: пора по обычному сроку, …»; a policy whose last day nobody gave has no «срок вышел» but
«Страховка: прошёл год, проверьте дату полиса». What is remembered is the **end** that was told, not the paper:
an end that moves by less than 3 000 km / 90 days, or goes back (a correction, a deletion), is no news. A change of the work moves it further, and it begins anew; so it does when the two ends cannot be compared (BMW's «OVERDUE» without a month then, a month now; kilometres then, a date now) and
the work was done since (`last`). Of two policies each is told (`which`). A message that the bridge gave up because it had lain for over a day (`expired` in `sent.json`) told nothing: it goes once more, under a new number (`no`, `lost`); one that Telegram refused does not. A muted row, a softened «скоро», a
workshop's advice, an entry of the fault memory and the battery's state by BMW send nothing.

## The marks

`papers/marks.json`: `{ v: 1, cars: { <car>: { n, list, seen, gone, told } } }`; read through `cleanMarks`. Nobody can make it again, so it belongs in the backup (`data/`), a broken one is kept as `marks.json.bad`, and one that is there and
cannot be read now is an error (503 or 500), never an empty table that the next mark would write over it. A mark is on the disk before it is answered. `n` is `rev`; `list` at most 1 000; `seen` the last 500 request ids, so a repeated request changes nothing, also
after an «отменить». `rev` refuses only when **the same row** was marked since. A mark on a paper lives as long as the paper. A mark that was undone leaves its former one in force.
Never logged: a row, a date, a mileage, a sum, a seller, a paper's or a mark's id, `said`. A mark's line is `app_health` with `kind` (`done`, `checked`, `interval`, `hide`, `mute`, `undo`), `result` and `reason`; a reminder's is `health_remind` with `result`
(`queued`, `found`, `skip`), `why` and how many things it told in `n`; `health` is an error of the files.

## Bounds

What an unread paper hides, the table cannot know. A paper read before this version is mapped by its works and lines, without asking Claude again; one whose lines Claude shortened («Тормоза») may be asked about. The
words are matched by lists, so a refusal in words nobody thought of is still read as done, and a line in another language counts only by its `services`. A car's fuel and drive must be told by the receiver; without that, rows of the engine appear with the first paper about them.
