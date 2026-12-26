# The car's technical state as one table

Since receiver 0.43.0. What was done and when, what is due: `GET /api/app/v1/health` (the phone app; its answer: APP.md «The table of the car's state») and «Техсостояние» on the site, `/car/health`. It fills itself from the papers, BMW and the trips; the
owner only corrects. The table is **counted anew each time** and kept nowhere, so a corrected, joined or deleted paper takes its work back by itself. Only the owner's own marks and
the reminders that went are kept (`papers/marks.json`), and what he said of the car itself (`papers/cards.json`, since 0.45.0).

| part | file |
|---|---|
| the rows, their names and default terms, which cars have them, what the words of a paper and BMW's list mean for them | `lib/health_rows.js` (pure, needs nothing) |
| the table, what a paper changed, the marks, the reminders, the sheet | `lib/health.js` (pure: today and the hour come in) |
| what car it is: the ten values, where each is from, what its names prove | `lib/car_card.js` (pure) |
| how often a work is due on this very car, how it is driven, the bounds of what Claude may say | `lib/intervals.js` (pure) |
| in the receiver: what goes in, the marks, the line of a paper's answer, the reminders | `lib/report_health.js` |
| the pages | `web/src/pages/car-health.tsx`, the old look in `lib/report_pages.js` |
| the checks | `node tools/health_check.js` (the counting; `--answers=FILE` writes the answers the app is built against), `node tools/intervals_check.js` (the card, the rules, whose word counts; `--answers=FILE` too), `node tools/health_web_check.js` (the real receiver) |

## Who is believed

**When was it done:** the first that says something: the owner (a mark; the works he typed in a paper), a paper, BMW.

**When is it due next** (`termOf`):

1. the owner's own interval or end, whatever the others say;
2. else, when the car is known («Intervals for the car»), **the earliest** of the end on the paper, BMW's and the one counted for the car. The others are quoted when they say something else: «Сервис написал: через 11 800 км», «BMW считает: …» (`also`).
   A workshop that writes «следующее через 15 000» does not know that the engine has a turbo; BMW's counter does not know that he means to keep the car;
3. else a paper, then BMW, then our default, with BMW quoted: as it was before 0.45.0, to the letter.

What stands below of `soft`, of a counter that was not reset and of whose term a paper's end is holds in each case.

- Our default is «обычно», never a prescription and never BMW's. When only the default says «пора» and BMW has time, the row is «скоро» with both terms in words (`soft`: no reminder).
- For a work that BMW counts but does not name, BMW's nearest service of any kind (`serviceDistance.next`, the earliest month of its list) is a lower bound: it softens our default too. It is
  never put on a row: nobody knows which work it is.
- BMW's word is left out when it was said on the day of the last change or before. When its end lies within 1 000 km / 45 days of the last change it is the end of the former period: the counter was not
  reset. The row then goes by the paper and says so.
- **BMW's «OVERDUE» without a month or kilometres** makes a row due again («Машина сама просит это сделать»), unless the work is newer than BMW's word or less than half of the interval has passed since it: then the counter was not reset, and it is said so. Against the owner's own term it is only quoted.
- **A workshop's advice or the car's fault memory** that makes a row «скоро» comes first: `notes[0]` says it, `next` is null and the term that would have stood there goes into `also`, so that no «через 15 071 км» stands beside «скоро».
- The owner's interval stands as he said it: «каждые 7 500» has no months. But the years are not forgotten: once those of the count (or the usual ones) are over since the work, the row is «скоро» (`soft`, no reminder), and says that his term is of kilometres alone. A mark with its own end («Действует до») beats his interval.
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

## The car (`car_card.js`)

Ten values, each may be unknown: `make`, `model`, `series` (the body's code), `engine`, `year`, `power` (petrol, diesel, hybrid, electric), `turbo`, `gear` (auto, dct, cvt, manual, none), `awd`, `kw`. For any car; nothing in it is of one car or one owner.

- **Whose word**, value by value: 1. the owner (`POST car/card`, or the site); 2. BMW's `basicData` (CARDATA.md; only when the make and model he typed do not say another car); 3. what the papers and the trips prove (the fuel of a receipt, «масло АКПП» on a work order).
- **What the names prove**, for what is still unknown: xDrive, quattro, 4MATIC and the like: all wheels; TSI, TFSI, TDI, «320d»: a turbo and the fuel; DSG, PDK, CVT: the gearbox; BMW's engine codes from a list. What only looks so proves nothing: «M Sport» and «AMG Line» are trims, a `Taycan Turbo` has no turbo,
  a Lexus `RS 350` is no Audi RS, a BMW without «xDrive» in its name may still have it. Unknown stays unknown, and the row keeps the usual interval.
- **A sporty engine**: the maker's own word for one (M135i, M3, AMG 63, RS 6, Golf R, GT3, Type R, …) or 220 kW and more. The border is ours.
- **The question**: at most one at a time, only one that changes a term: the fuel, the turbo, the gearbox, all-wheel drive. «Не знаю» puts it away for good.
- **Whose card is BMW's?** It names no car. BMW's odometer is held against that of each car's trips **at BMW's own time** (300 km under to 3 000 over). The car that fits is kept with the mark of `basic.json` in `reports/bmw_car.json`, and card, terms and fault memory stay with it, also while BMW is silent for weeks or another car drives.
  It moves only when another car fits a trip and this one does not. With one car here it is that one's, unless the odometer speaks against it. Two that fit: undecided, no card of BMW's; its terms are then shown at the car that drove last, as before 0.45.0.
- **«Electric»** is only what is sure: BMW's `BEV` without a combustion engine's code, a name that is sold as nothing else (`i4`, `eDrive40`, `Q4 e-tron`; not `e-tron` or `eDrive` alone: plug-in hybrids have them too). Fuel that was filled in, a fuel level or work on an engine turn it into a hybrid, unless he said «электро» himself: an electric car has no oil row, and a hybrid must not lose its own.
- `papers/cards.json`: `{ v: 1, cars: { <car>: { n, set, revs, skip, seen } } }`: his words alone. As `marks.json`: in the backup, a broken one kept as `cards.json.bad`, one that cannot be read now is an error and is never written over.

## Intervals for the car (`intervals.js`)

For the person who wants the car to last. Never looser than the usual interval below, never called the maker's: the row says «посчитали для вашей машины» and why («спортивный мотор с турбиной, ездите активно»). Without a value that a rule needs the rule says nothing.

| work | ordinary | turbo or direct injection | sporty engine | driven hard | what makers say |
|---|---|---|---|---|---|
| oil and filter | 10 000 km / 12 mo | 7 000 / 12 | 5 000 / 12 | one step less, 4 000 at the least; short trips too, both together one step | 16 000 [VW][vw], 10 000 and 5 000 in severe use [Honda][honda], 7 500 [Toyota GR][gr], 5 000 severe for a 3.3 turbo [Kia][kia], 4 800 severe [Subaru][subaru]. **4 000 is ours, stricter than any maker's** |
| automatic, dual clutch, CVT | 60 000 / 72 | the same | 40 000 / 60 | 40 000 / 60 | severe 40 000-45 000 [Mitsubishi][mitsu], AMG 48 000 [Mercedes][mb], a wet dual clutch 60 000 [VW][vw], CVT 40 000 [Honda][honda]; [ZF][zf] up to 150 000, sooner with hard use |
| manual gearbox | 80 000 / 72 | the same | 60 000 / 72 | 60 000 / 72 | 120 000, severe 60 000 [Honda][honda]; 90 000 [Toyota][gr] |
| transfer case, rear axle | 60 000 / 72 | the same | 40 000 / 60 | 40 000 / 60 | severe 30 000 [Mitsubishi][mitsu19]; 45 000 [Toyota][td]; AMG's axles 32 000-48 000 [Mercedes][mb]; 60 000 Golf R [VW][vw] |
| all-wheel-drive coupling | 60 000 / 36 | the same | 40 000 / 36 | 40 000 / 36 | every 36 months [VW][vw]; 64 000 [Audi][audi] |
| spark plugs, petrol and hybrid | usual | 50 000 km | 40 000 km | | 45 000 Panamera Turbo [Porsche][porsche] and TT RS [Audi][audi]; 60 000 Golf R [VW][vw] |
| brake fluid | usual (24 mo) | usual | 12 mo | 12 mo | 24 everywhere; 15 in damp or mountain areas [Subaru][subaru]. 12 is ours |
| air filter | usual | usual | 20 000 / 24 | | 16 000 for the CLA 45 AMG [Mercedes][mb] |
| cabin filter | usual | usual | 15 000 / 12 | | 15 000 / 12 [Mitsubishi][mitsu]; nobody ties it to the engine, so that is ours |

[vw]: https://ownersliterature.vw.com/owners-literature-service/v1/document/b84f4eef-af10-494e-9115-309968da22d7
[honda]: https://apps.honda.com.pk/mws/assets/maintenance/CR-V%20Maintenance%20Schedule%20for%20Normal%20and%20Severe%20Conditions%20-%20General%20Countries%209580.pdf
[gr]: https://www.toyota.co.nz/globalassets/owners/servicing-your-toyota/gr-yaris-gr-corolla-gr86-service-requirements.pdf
[td]: https://www.toyota.co.nz/globalassets/owners/servicing-your-toyota/toyota-diesel-service-requirements.pdf
[kia]: https://ownersmanual.kia.com/full_webhelp/CK/2021/en_US/topics/chapter7_4.html
[subaru]: https://techinfo.subaru.com/stis/doc/warrantyBooklet/2022_war_and_maint_120721.PDF
[mitsu]: https://media.adtorqueedge.com/mitsubishi-au/maintenance-schedule/pdfs/22MY-ZM-Outlander-service-schedule.pdf
[mitsu19]: https://media.adtorqueedge.com/mitsubishi-au/maintenance-schedule/pdfs/OUTLANDER-MY19_Maintenance-Schedule.pdf
[mb]: https://www.mbusa.com/vcm/MB/DigitalAssets/pdfmb/Model_PPM/PPM_Coverage_Chart.pdf
[audi]: https://static.nhtsa.gov/odi/tsbs/2017/MC-10153106-9999.pdf
[porsche]: https://pictures.dealer.com/porscheofarlington/a4d93f6a0a0e09a7404529c2ceef0087.pdf
[zf]: https://aftermarket.zf.com/lubricants-datasheets/lifeguardfluid-8/pds_zf_lifeguardfluid_8_en_20170920.pdf

Looked up on 25 December 2026 (miles made kilometres). Coolant, the belt and the fuel filter keep the usual interval: makers differ too much from engine to engine (belts 160 000 to 300 000 km) to guess. An electric car's gear oil has no term: no maker gives one for every car.

- **All-wheel drive.** The oils of the transfer case, the axle and the coupling have rows when all wheels are driven **and** the car burns petrol or diesel. An electric car has none of them, and a hybrid may drive its rear wheels by a motor alone: there they come with the first paper or mark, as they do when nobody knows
  the drive. No coupling for a BMW with a lengthwise engine (a list of bodies). 180 kW and more with all-wheel drive counts as a sporty engine for these oils and the gearbox's.
- **How it is driven** (`use`), by the trips of the last 365 days up to the first of this month, so that a term does not move with every trip; from 20 trips over 30 days. Short: half of them or more under 5 km (makers say 8). Hard: a third or more with a measured run, 160 km/h or 0.8 g sideways or in braking.
  Dust and town traffic are makers' «severe use» too; no value of ours tells them.
- **Counted from new.** A term with kilometres and no record at all is counted from the factory: 0 km, 31 December of the car's year (`fromNew`, «Записей о замене нет, считаю с завода»). A work that a paper has keeps its row, whatever the card says of the car. Over: only «скоро» and `soft`, with no lateness and no reminder: a car bought used may have had it done. Then the table asks,
  the weightiest rows first, three questions at most: «Масло в коробке: записей о замене нет. Меняли?» «Менял» takes a date or a mileage; «Не менял» makes it «пора» by his word; «Не знаю» puts the question away. The app 0.5.0 sends «Менял» without a date: nothing is kept, the answer says where the date goes, and the question stays.

### Claude's word (`RECV_CLAUDE_CARS`, off by default)

With `on` the receiver writes each card that was never answered to `tg/in/cars.json`, `{ v, ask: [{ key, card }] }`: the ten values and nothing else, only with a make from our list and Latin words, so that nothing personal he typed goes out. The key is a hash of make, model, series, engine and year: what he adds later (the gearbox, the power) is no new question. Only when it contradicts what the answer was given for (`of`) is there a second one, and the first answer serves until it is there. The bridge asks once and keeps the answer in `tg/out/cars.json`
for good (PAPERS.md). It is read through `cleanSaid`: ten rows, each number within bounds. It can only make a term stricter, give one where there is none, or say that this car has no such part, and that not against a paper or a mark, nor of the plugs of a petrol engine or the transfer case and the axle of a car with all wheels driven. `off`: neither asked nor read.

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

For a car of which nothing is known, and for the works no rule above speaks of. Public advice for ordinary cars, looked up in December 2026, on the cautious side. They are not BMW's numbers, and the row says «обычно».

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

No number, only the age: pads, discs, tyres, battery (wear decides), oil of the coupling, the transfer case and the axle (unless the car is known, above), alignment, inspection and registration (the country decides).

## In the receiver

What goes into a count (`report_health.js`):

| | from |
|---|---|
| the papers | the car's records of `papers/index.json` as they stand; `chosen`: he ticked the works himself; `sure`: the mileage is his word (typed, or «Всё верно») and is not judged by the trips |
| the odometer | both ends of every trip in the car's history (`reports/<car>/health.json`); BMW's when it is newer |
| BMW | `out/state.json` of the helper, read member by member (`bmw_state.js`), for the car that drove last alone: `odo_km`, `service_km`, `service_ym` and `cbs`, its services one by one (CARDATA.md) |
| what the car runs on | `powerOf`: the newest receipt that names its fuel; else a known fuel level: it burns something; **electric** only when everything says so (BMW tells a range and no fuel, three trips came without a fuel level, no paper speaks of fuel or an engine), for that puts the oil away. Only where the card does not say it |
| the car | `papers/cards.json`, `cardata/out/basic.json`, the papers; how it is driven: the trips' index |
| today, the hour | `RECV_TZ` |

The table is counted once and kept in memory until one of these changes. 300 papers take some 40 ms, a paper's line needs it twice.

- **A paper's line.** Whatever changes the papers (one that was read, a correction, «удали», a change or a deletion in the app or on the site) is compared before and after: «Обновил: масло. Дальше: масло обычно через 9 000 км или до
  01.12.2027». It stands in the answer in Telegram above «Не так?», in the app's answers of `paper/set` and `paper/delete` (`health`) and, for the card of a paper that was read later, in its record (`table`). A table that cannot be counted
  holds no paper up: there is no line then.
- **The oil** on «Состояние» and `oil` of the app's first screen are the row of the oil, so that the two never differ, nor does how long ago it was. The usual interval is not told there: those places have no word for it. The other works stand on
  «Техсостояние» alone; the old look of «Состояние» still lists them («Обслуживание», PAPERS.md).
- **Something said** (VOICE.md) is a paper like any other here (`spoken`): its record has the `line` in his tone and beside it `table`, what it changed. Intervals said aloud are his marks, no paper: `intervals()` of `report_health.js`, all of one saying or none, the same `id` once.
- **The reminders** go at the end of the sweep, after BMW's, for the car that drove last and for any other that he has marked something of: `tg/queue/health-<car>-<when the last one was told>.json`, then `told` into the marks. After a crash
  in between the message is found in the queue or among the sent ones and does not go twice. Without a chat, or with the bridge off, nothing is noted: it goes once there is somebody to tell. `RECV_HEALTH_REMIND=off`: none at all.
- **Papers of before 0.43.0** are not read again: that costs money. They count by their works and lines. The last day of an old policy can be typed in the app (`until`).
- **Back to 0.44.0** and forward again: it does not read `papers/cards.json` and leaves it alone, so the card is there again. It takes at most four rows in a mark and drops longer ones: an interval of five to eight rows is stored as several marks. What one request made has one `n`, and «отменить» with the first one's id
  takes all of it back. The interval by which a reminder was told (`every`) is lost there; nothing is told twice for it.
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
BMW's list is of the car that drove last alone, as everything of BMW's; what a car read itself (0.46.0) is of that car, with BMW or without. An entry that was cleared in the car and has not come back asks for nothing any more. A list that cannot be read: the table without it.

## Reminders

`remind()` gives one message with all that became due, between 9 and 21 of the server's zone. «Скоро» once, «пора» once; «пора» covers «скоро». **Our own interval is said as ours** here too: «Масло: пора по обычному сроку, …»; a policy whose last day nobody gave has no «срок вышел» but
«Страховка: прошёл год, проверьте дату полиса». What is remembered is the **end** that was told, not the paper:
an end that moves by less than 3 000 km / 90 days, or goes back (a correction, a deletion), is no news. A change of the work moves it further, and it begins anew; so it does when the two ends cannot be compared (BMW's «OVERDUE» without a month then, a month now; kilometres then, a date now) and
the work was done since (`last`). Of two policies each is told (`which`). A message that the bridge gave up because it had lain for over a day (`expired` in `sent.json`) told nothing: it goes once more, under a new number (`no`, `lost`); one that Telegram refused does not. A muted row, a softened «скоро», a
workshop's advice, an entry of the fault memory and the battery's state by BMW send nothing.

When the car becomes known, or its card changes, many terms move at once. What was «скоро» or «пора» by the same work stays told while the end moves back or stays; one that moves on by more than the bounds above begins anew, so nothing falls silent. A term counted for the car waits 20 hours after any message (`held`): the first
day after the update brings one message at most. What is only counted from new sends none.

## The marks

`papers/marks.json`: `{ v: 1, cars: { <car>: { n, list, seen, gone, told } } }`; read through `cleanMarks`. Nobody can make it again, so it belongs in the backup (`data/`), a broken one is kept as `marks.json.bad`, and one that is there and
cannot be read now is an error (503 or 500), never an empty table that the next mark would write over it. A mark is on the disk before it is answered. `n` is `rev`; `interval` takes up to eight rows (`keep`: the kilometres or the months that he left alone stay each row's own); `said`: when he said it, for those by voice; `list` at most 1 000; `seen` the last 500 request ids, so a repeated request changes nothing, also
after an «отменить». `rev` refuses only when **the same row** was marked since. A mark on a paper lives as long as the paper. A mark that was undone leaves its former one in force.
Never logged: a row, a date, a mileage, a sum, a seller, a paper's or a mark's id, `said`. A mark's line is `app_health` with `kind` (`done`, `checked`, `interval`, `hide`, `mute`, `undo`; `card`: something said of the car), `result` and `reason`, from the site `ui_health` (`kind` `mark` or `card`); never a make, a model or an engine; a reminder's is `health_remind` with `result`
(`queued`, `found`, `skip`), `why` and how many things it told in `n`; `health` is an error of the files.

## Bounds

What an unread paper hides, the table cannot know. A paper read before this version is mapped by its works and lines, without asking Claude again; one whose lines Claude shortened («Тормоза») may be asked about. The
words are matched by lists, so a refusal in words nobody thought of is still read as done, and a line in another language counts only by its `services`. A car's fuel and drive must be told by the receiver; without that, rows of the engine appear with the first paper about them.
A rear-wheel-drive car has oil in its axle too; with `awd` false that row comes with the first paper or mark, not by itself. `dct` does not tell a wet clutch from a dry one, whose maker names no change.
