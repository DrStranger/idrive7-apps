# Everything out, in and away

The page «Данные» (`/data`, `server/web/src/pages/data.tsx`) and the button «Удалить» on a trip and on a car. Files: `lib/keep_web.js` (the
routes), `keep_map.js` (which file is whose: the one list), `keep_tar.js` (the container), `keep_out.js`, `keep_in.js`, `keep_fit.js` (would
a server take this file: the one judge for both ways), `keep_job.js` (what changes under the whole of `RECV_DATA`). Only behind the owner's login; no key of a car or of a phone opens any of it.

## The archive: `catkeep-export` 1

A plain ustar (`application/x-tar`, not compressed: the trips are gzip already): files only, no folder, no link, no extended header. The names
are those under `RECV_DATA`. It is read from the disk while it is sent; neither the archive nor a trip is ever whole in memory.

| in the archive | what |
|---|---|
| `cars/<car>/trips/<trip>/**`, `cars/<car>/logs/*` | every trip and log, byte for byte |
| `papers/index.json`, `files/*`, `unread/*` (photos that could not be read), `marks.json`, `cards.json`, `me.json` | the papers and their photos, what he marked, the car's card and intervals, how he is talked to |
| `reports/<car>/prices.json`, `wheels.json`; `reports/prices_seen.json` | the prices, the wheel changes |
| `faults/<car>.json`, `reports/bmw_faults.json` | his ledger of the car's faults: codes and dates, not BMW's words for them |
| `cams/in/settings.json`, `manual.json`, `marks.json` | his cameras. The name of a record in a bought base is taken out of a mark (`hide`, and `k`, from which it can be found; `k` also where the mark does not say whose it was; and `hide_at`, where that camera stands), the mark stays. What follows on the new server: a mark «камеры нет» on a record of a bought base no longer hides that record. If you put the same base in again, that camera is back on the map and in the car until you mark it once more |
| `dash/**`, `racebox/<car>/<id>/info.json`, `src.gz`, `summary.json` | his dashboards with their earlier versions, the RaceBox files |
| `reports/<car>/index.json` and, only of trips that are no longer there, their reports and rows of `health.json` and `tyres.json` | what cannot be counted again. A trip is gone when it is not under `cars/`, also when a lost `index.json` does not name it. The entries of the other trips say that they are to be counted anew |
| `mine.json` | the cars marked «моя машина»: it comes along without the keys too |
| `settings.json` | `{ v, server, tz, currency }`: to compare with the new server, never applied |
| `keys.json` | only when he ticked it: the SHA-256 of the cars' and the phones' keys; of a car's key also its app, version and times |
| `unread/**` | files of the kinds above that no server would read, byte for byte (below) |
| `MANIFEST.json` | the last file: `{ format, v, made, server, n, unknown, missing, waiting, unread, files: [{ path, size, sha256, why? }] }`, a line up to `"files":[`, a line for each file, a line `]}`: it is read line by line |

**Not in it:** `auth/`; `cams/in/paid` and the other bought files, `cams/out` (bases and the packs made of them); `dtc/` (BMW's texts); `tg/` (the chat, the queue,
the photos not read yet, Claude's dictionary of codes and its answers about service intervals: the new server asks Claude again, for money, and the words may differ) and `cardata/` (BMW's account); `tiles/`, `tmp/`, the reports, records and states that are
counted from the trips; anything in `.env` and `bmw-keys/`. A file that no line of `keep_map.js` knows is not taken either: `unknown` counts them, the page names them.
A folder or a file that cannot be read gives no archive: half of one must not look like a whole one. The same for a folder or a link where a file of his is expected, for a file over 8 GB (a tar cannot say its length: copy it by hand
and take it out of `data`), and for one that the archive has to understand and cannot (cut, too long, a link, lists in lists without end):
`papers/index.json` (one that is only too long goes to `unread/`), `index.json`, `health.json`, `tyres.json` and `state.json` of `reports/<car>/`, `cams/in/marks.json`, and with the keys `keys.json` and `phones.json`. Every file is opened and tried before the first byte: `POST
/ui/api/keep/export` answers 500 `unreadable` with the file's name, and 409 `too_many` when there are more than 200 000 files. What breaks later cuts the download off, and the page says which file it was (`broke`, until the next download or a restart).

**Whose word it is what a file may be.** An archive brings nothing that this server's own writers could not have written. Every module that writes a JSON says itself what it writes and reads back, with the bounds that it holds anyway
(`tripSound` and `segSound` of `trips.js`, where a minute's header goes through the uploader's own `parseMeta`; `soundFile` of `report_papers.js`, `health.js`, `car_card.js`, `fuel_price.js`, `faults.js`, `faults_car.js`, `dash_store.js`;
`infoSound`, `summarySound` of `racebox.js`; `cams/sound.js`; `report_shape.js` for the reports), built from the few words of `lib/shape.js`; `keep_fit.js` only asks them. A new JSON
needs such a check and its line in KINDS. A field that nobody here knows is let through: a newer version wrote it, and nothing reads it. A number has to be one that can be counted on, and lists lie in at most 100 lists.
A row that lacks a field which every version has written is filled in when it is read (`paper.js` `sound`): an older file is taken, and no page has to ask whether the field is there.

**No clock in it.** What a file may be never depends on what time it is here: a date is sound from 1970 to 2100 (`shape.js` `CLOCK_MAX`), whoever wrote it and whatever the clock of the reader says, so an archive of a server whose clock was wrong is taken
and a clock that jumps puts none of the server's own files into `unread/`. A date ahead of now is a matter for the page that shows it. The car's logs have a room and no age.

| number | the most in an archive | why |
|---|---|---|
| columns of a minute | 128, of a whole trip 512 | the uploader's own. An upload of a trip with more is kept whole on the disk and its sums and its page have the first 512 (`trips.js` `NAMES_MAX`); an archive with one is refused |
| the count of the marks, of the cards, of «Обновить сейчас» | 100 000 000 | each goes up by one with a press and stops at 1 000 000 000: one at its end would take no more |
| a dashboard's count | 10^12 | the same |
| a paper's `rev` | 10^14 | the same; its `n` is that of its `id` |
| papers | 2000, deleted ones 500 | what the list keeps |
| rows of the car's history, tyres, prices, remembered refuels and warnings of a car | 1000, 20, 500, 100 each; in a file of a year 5000, such files of a list 100 | what `report_shape.js` and `fuel_price.js` keep |
| best runs of a car, runs in one report | ten and five of each kind, 300 | the same |
| what he marked in the table of the car, requests seen, reminders told; wheel changes | 1000, 500, 200; 200 | what `health.js` and `car_health.js` keep; one more is refused, and the page says so |
| papers that could not be read, `papers/unread/` | 2000 | `report_store.js` `UNREAD_MAX`: one more stays where it was handed over |
| his cameras, marks of cameras, bases accepted by hand | 5000, 20 000, 50 | `cams/settings.js` |
| RaceBox files, dashboards of a car; earlier versions of one; dashboards sent | 300, 30; 999; 30 | the limits of the pages that make them |

**What can be counted is counted.** The bytes of a trip and of its minutes are those of its files, at every start and after an import, whatever `trip.json` says (`RECV_MAX_BYTES` goes by them); its sums, its minutes and their versions have to be those that lie
there, or it is made again. A minute's SHA-256 is that of the file. When a key was added and last used is never ahead of the clock. A report of a day that has not been yet is not the car's last one, and a trip whose end is later than a day after its last minute
came has no time.

**What no server would read: `unread/`.** The download judges every file with the same function as the import (`keep_fit.js`). One that the import would refuse (any JSON that is cut, an `info.json` without its times, a
list that is too long, names that differ only in capitals) neither breaks the archive nor is dropped: it travels under `unread/<its path>` as plain bytes, `why` in its line of the list says the reason (`big`, `content`, `twice`,
`list`), and the page names it before the download. The new server puts it into `RECV_DATA/unread/` and never opens it; the page names it there, and it is in the next archive too (a second one of the same path under
`unread/2/`). To use such a file, mend it by hand and put it in its place while the server is stopped. If `papers/index.json` itself is one, its photos go along (`list`): without their list the new server would take them for
strays and sweep them away. A server that has something in `unread/` is not empty.
The page looks through the files in the background when it is opened (trips that have not changed only once), and once more with the password.

**The biggest file of each kind** (`keep_fit.js` KINDS): `trip.json` 4 MiB, a minute's summary 2, `papers/index.json` 8, `me.json` 1, the other lists of the papers 8, `index.json`, `health.json` and `tyres.json` of a car 32, its other
lists 4, a trip's report 512 KiB, what is known of a paper that could not be read (`papers/unread/<n>.json`) 64, `prices_seen.json` 4 KiB, `bmw_faults.json` and `mine.json` 256 KiB, `faults/` 512 KiB, a RaceBox `info.json` 256 KiB and `summary.json` 8 MiB, a dashboard 256 KiB, his cameras 4 MiB, his marks 16, anything that is no JSON 64. Also at most 32 MiB of memory for one JSON, and
48 for all that the receiver holds at once (the lists, and some 3 KB for each trip): letters (twice as much when one of them is not Latin), lists, objects, values, names, and every new row of names are counted
(`tools/keep_check.js` section 13 holds that against what Node takes). 5000 trips and 800 papers are some 28 MiB of the 48; the reports of 11 000 trips fit into the 32. Measured in the container with its 256 MB (the image of `server/Dockerfile`, twenty at once for three to five minutes: pages, downloads, RaceBox files and exports; the memory that only an end of the process frees, read ten times a second): the heaviest archives that we could make took it to 236 MB, a made-up owner of 3000 trips and 300 papers to 120. A heavier one may exist: then the kernel ends the server, Docker starts it again, and what was stored is there.

**A page never holds the memory alone.** The pages and routes that open the big lists are made two at a time (`lib/turns.js`, `HEAVY` in `receiver.js`), and the list of the papers, 10 MB when it is full, one at a time; the others wait their turn, and a turn ends when the answer has left, or after 10 s. They share their two places with everything else that takes much memory (`lib/turn.js` `memory`): a minute that an upload, the recount or a download unpacks, and a long list that the look for «Данные» or an export goes through. One of those is done at a time and one answer beside it; a minute of more than 4 MB unpacked (a car's own has about 1) is done alone. One of more than a million cells, rows x columns, is not parsed at all (`lib/trips.js` `parseWhole`; a car's own has 77 000 at the most): an upload of it is refused, a stored one stays and only the reports leave it out. Twenty stored ones just under that bound took the recount to 214 MB, the most that was seen. The work on a RaceBox file (its upload, its match, its merged file; one at a time) keeps one place from its start to its end (`hold`), and the minutes of a trip that it lays beside the file are read piece by piece (`trips.js eachPart`): one other thing goes on meanwhile, a page or a minute by turns, and a minute of more than 4 MB waits until it is done. «Данные» takes its place itself, once the files are counted (`keep_web.js`): that takes seconds on a big server, and no other page waits for it. An answer of JSON is made in pieces (`http.js jsonPieces`). Node's heap ends at 112 MB, its young part at 4 MB a half (`server/Dockerfile`): with a heap as big as the container a made-up list of 1226 papers of 60 lines each got the server killed at twenty requests at once, and with 160 MB one such run in eight still did. The rows of a RaceBox file go straight into their arrays (`racebox.js` `Samples`), and no more than a million speeds of a trip are laid beside them (RACEBOX.md). The two MALLOC settings in the Dockerfile are glibc's: they count for an image built on Debian (`NODE_IMAGE`), Alpine's musl does not know them and gives back what is over 128 KB by itself. The map, the car's uploads and its own
questions do not stand in that line, and neither do the downloads of a trip: they read a minute piece by piece (`lib/seg_read.js`), some 64 KiB at a time whatever it weighs, and somebody who takes nothing for two minutes is let go.

**`*.bad`**, a broken file of his that the server put aside, with `.bad2` ... `.bad99` (REPORTS.md: the lists of `papers/`; `wheels`, `prices`, `index` and `tyres` of a car; `faults/`, `bmw_faults`; `settings`, `manual`, `marks` of `cams/in/`), stays here: papers and lines that he deleted since may be in it. The page names each with its day and a button (`copies`, «Nothing of his is dropped»). A
server that has one is not empty.

**The password.** A session is not enough for all of it in one request: `POST /ui/api/keep/export` `{ pass, keys }` asks for the password as a deletion does and answers with a path that works once, for a minute.

**Four names no trip may have**: `prices`, `wheels`, `health`, `records` (`lib/format.js` `isTrip`, capitals or not). A trip's report is `reports/<car>/<trip>.json`, where the car's own files of those names lie. The upload refuses
them, 400 `bad_header`, `never`: the car puts that segment aside (`rec/bad/`) and goes on; no car app makes such an id. An archive with one is refused (`name`). A trip that has such a name from before 0.49.0 gets no report, is not in the archive (the page names
it), and its deletion leaves those files alone.

**Papers on their way.** One that was sent and is not read yet lies in `tg/`, so it is not in the archive: the page says how many there are before the download, `waiting` in the list says it
afterwards. `papers/index.json` goes before the photos, so a paper that arrives during the download is in the next archive, whole. `missing`: photos that a paper names and that were not on the disk.

**A new folder or file under `RECV_DATA`** needs its line in `keep_map.js`; `tools/keep_check.js` section 1 fails on one that has none.

## Nothing of his is dropped

The owner's rule: nothing of his goes by a timer, an age, a count or by itself; it goes by his press on a button whose words name it. His: recordings and trips, papers with their photos and his corrections, marks, terms, the card, remembered lines,
words said, RaceBox sessions, dashboards, camera marks and own cameras, settings, pairings, the car's history, and every copy that the server put aside. Technical: the car's logs, caches, map tiles, reports that are counted, sessions, counters; those have a room, and «Данные» says how much of it the logs have.

**A list that is full** (`lib/older.js`). A list that every page reads has a bound. The rows that no longer fit move into a file of their year beside it, `<base>.<year>.json` `{ v: 1, rows }`, 5000 rows a file, then `<base>.<year>-2.json`: `reports/<car>/health.<year>.json`
(over 1000 trips), `reports/<car>/prices.<year>.json` (over 500 prices), `faults/<car>.<year>.json` and `reports/bmw_faults.<year>.json` (entries that are gone for a month, or of another car). No page counts with them; «Данные» and «Состояние» say that they are there. They are in the archive, come in with one,
and go with the trip (its row), the car or everything. A row that is counted again takes the place of its former one. The year's file is written first, the list after it.

**Bounds that refuse** and drop nothing: papers 2000 (some hundred a year for twenty years; a new one waits, and «Документы» says that the list is full), marks of works 1000 a car, wheel changes 200, camera marks 15 000 (two a day; the car keeps its new ones), own cameras 5000, dashboards 30 and 999 sent versions of each, RaceBox files 300, remembered lines 12, answers about prices that the receiver has not taken 500 (at the bridge, which says so). A photo from the chat or the phone that could not be read, and its words, lie in `papers/unread/`; the bridge lets go of its own only then.

**A copy of a broken file** (`*.bad`, `*.broken`, `keys.json.broken-<ms>`) stays until he deletes it: «Данные» lists each with its day (`copies`) and a button (`POST /ui/api/keep/copy` `{ path }`, which deletes nothing but such a file). «Документы» warns for as long as one of its list lies there.

## Into an empty server

`POST /data/import`, the archive as the body. Refused unless the server is empty: no trip, paper, key, mark, card, camera or setting of his own; the answer says what there is.
It is unpacked into `RECV_DATA/keep/in/` while it arrives. Refused, and `keep/in/` removed: a name that is not in the list above, a path that climbs, a link or
a folder, a name twice (capitals or not), a file over what its kind can be, over 200 000 files, more than there is room for, a minute of silence, a size or a sha256 that is not
the list's, a file missing on either side, a JSON that no server of ours could have written, one that would fill the memory. The answer says which file it was, what is wrong and what to do. `unread/` is neither opened nor judged.
Only then is `keep/job.json` written and the modules stop, everything is moved to its place, and they start on it. If
they cannot, all of it is taken back. If the process dies on it, the next start does the same (`tried` in `keep/job.json`) and the page says that the archive did not fit; a power cut in those seconds looks
the same: send it again. Keys come in only when he ticks it too.

Just before anything is put in its place, with the modules stopped, the server is looked at once more: a car approved or a paper sent in those seconds stays, and the archive is refused as for any server that is not empty.

**Numbers are not believed.** `seen` of `papers/index.json` and `n` of `prices_seen.json` say up to which message the bridge's papers and prices were taken; everything below is passed over for good. From an archive they count only as far as its
own papers and prices go, and never past the clock. (So a message that the bridge of this same server sends once more may be taken twice rather than never.)

The new server counts the reports again and sends no message about an old trip: 20 s of work, a breath, and on, with a pause after each trip so that the pages stay quick (REPORTS.md). Until it is done «Данные», «Рекорды», «Техсостояние» and the page of a
trip say that the numbers are not whole yet and how many trips are left (`counting`). 2850 trips took 7 minutes in the 256 MB container on a Mac, the first two of them the pause after a start; no page but «Данные» took over 0.7 s meanwhile. «Данные» counts 25 000 files each time it is opened: 1 to 3 s there, and the recount stands still for it. A small server takes longer.

**A recording that is cut** (a `.csv.gz` or a RaceBox source that ends in the middle) goes along as it is; the page names it before the download (`cut`). A page speaks of files in words (`lib/keep_words.js`: «запись поездки 05.11.2026, 10:00»); no page says a place on the disk, a setting or a command: it names the part of README that does (`lib/help.js`).

## Away

`POST /ui/api/keep/delete` `{ what: 'all' | 'car' | 'trip', car, trip, pass, word: 'УДАЛИТЬ' }`: the password of the site is asked again, wrong ones count with those of the login page and block it.

| | goes | stays |
|---|---|---|
| a trip | its folder and report, what lies in `unread/` under its name, its rows in the history, its camera marks that he has not accepted, a message about it that waits | the marks he accepted (they are his cameras, or hide one), without the trip's name; papers, RaceBox files (their match is counted again), a broken copy of the list of trips or of the camera marks, the car's logs, which may name it, a copy of the same drive by the other app, which counts from then on |
| a car | all of the above for the car, all its camera marks, the accepted too, logs, papers with photos (one shared with another car stays), marks, card, prices, wheels, faults, dashboards, RaceBox files, its keys, its mark «моя машина», what lies in `unread/` under its name, Claude's words about its intervals (`control.json` `forget.cars`, unless another car has the same card); BMW's block, when `reports/bmw_car.json` says it was this car's, or says nothing and there is no other car | the other cars, his cameras, the phones; a list of papers or marks in `unread/`, and the photos in `papers/unread/` that could not be read: nobody knows whose they are |
| everything | every file of the table above, `unread/` too, both key lists, the queue and the unread papers of the bridge, the bridge's memory (`control.json` `forget`) | the login, the bought bases, BMW's texts, the connections to Telegram and BMW (each has its own «Отключить») an empty `mine.json` (a car paired after it is not marked) and four numbers: how far the bridge's papers and prices were taken, the month's money for Claude, the counters of `control.json`. The first are set back to the clock when they are ahead of it: the numbers do not start again, and papers work |

What cannot be removed or changed (rights, a disk that became read-only) stops nothing: the rest goes, the server starts, the answer's `left` and the page name what stays (`keep/last.json`, until the next job).
It is not tried again by itself, for new things may lie there by then: put the rights right and press again.
Nothing is removed through a link: where `cars/<car>/trips` or another folder on the way is one, what lies behind it stays, and the link is named, also by «Удалить всё».

**Odd things on the disk.** A folder where the server writes a file, a file or a dead link where it needs a folder, stops no start and no job. Where a deletion or an import meets one, it goes and the file is written; where the store meets one at
its start or when it writes (trips, keys, dashboards, `tmp/`, `tiles/`, `cars/`), it is put aside beside itself as `<name>.odd-<ms>`, which the page names as unknown; a list of the papers or the reports is left as it is, and the log says so. A trip that cannot be read is logged and left out until it can be. `keep/` and `keep/tmp/` are the server's alone and are made anew. The map is only a store of pictures: whatever `tiles/` is, the server starts, without a map if need be (log `tiles_off`). `tmp/` and `tiles/tmp/` are emptied without following a link, and a pipe in place of a list is not a file: nothing waits for it. A job ends whatever happens in it: an error nobody expected is in the log and in
`keep/last.json`, and an import that cannot say on the disk that it was tried is taken back.

A car's photos go before their entries in the list: a process killed in between finds them named and goes on.

«Машины» (`rest` of `/ui/api/cars`) also lists the cars that have no key and no trip any more but something else here, each with its own «Удалить машину». The question before a trip's deletion says when the other app's recording of the
same drive stays and will count.

The pictures of the map go with each of the three: their names say where he was. The copies that were kept of a broken file (`<file>.bad`, `.bad2`, ...; REPORTS.md) go with everything; with a car those in its own folders. One of a list that holds other things too (all papers, marks, cameras; the car's other trips) stays when a trip or a car goes,
for it may be all there is of them, and the question before the deletion says so: he deletes it by itself on «Данные». `sent.json.bad` of the bridge, message ids that name trips and nothing else, goes with either.

**Of 0.50.0's other files**: `papers/up_by.json` (which phone sent what) is in no archive, for the phones' ids are this server's own; `password_set.json` belongs to the login and stays, like `auth/`; `cams/out/was/` belongs to the camera base.

**Out of its reach**, and the page says so: archives and backups made earlier, messages in Telegram, what the car and the phone hold (the car sends an unsent trip again),
the accounts at BMW, Telegram and Claude, Docker's logs, a key in `RECV_TOKENS`.

## One job at a time

No module may be alive while the files under it change: `keep/job.json` is written, `receiver.js` stops the modules (the other requests get up to 10 s, then 503 `shutting_down`; cars and
phones try again by themselves), does the job and starts them on the same port. A crash or a power cut: the next start does the job from its beginning, and doing
it twice is doing it once.

## Checks

`node tools/keep_check.js` (some 15 minutes; `FUZZ=1000` makes section 22, 20 000 odd files that the judge lets in and every page after them, short; `SEED=` gives other ones); `node tools/keep_check.js --big 1000`: a 1 GB archive out of one process and into another, their highest resident memory.
