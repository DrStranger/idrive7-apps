# Everything out, in and away

The page «Данные» (`/data`, `server/web/src/pages/data.tsx`) and the button «Удалить» on a trip and on a car. Files: `lib/keep_web.js` (the
routes), `keep_map.js` (which file is whose: the one list), `keep_tar.js` (the container), `keep_out.js`, `keep_in.js`, `keep_job.js` (what
changes under the whole of `RECV_DATA`). Only behind the owner's login; no key of a car or of a phone opens any of it.

## The archive: `catkeep-export` 1

A plain ustar (`application/x-tar`, not compressed: the trips are gzip already): files only, no folder, no link, no extended header. The names
are those under `RECV_DATA`. It is read from the disk while it is sent; neither the archive nor a trip is ever whole in memory.

| in the archive | what |
|---|---|
| `cars/<car>/trips/<trip>/**`, `cars/<car>/logs/*` | every trip and log, byte for byte |
| `papers/index.json`, `files/*`, `marks.json`, `cards.json`, `me.json` | the papers and their photos, what he marked, the car's card and intervals, how he is talked to |
| `reports/<car>/prices.json`, `wheels.json`; `reports/prices_seen.json` | the prices, the wheel changes |
| `faults/<car>.json`, `reports/bmw_faults.json` | his ledger of the car's faults: codes and dates, not BMW's words for them |
| `cams/in/settings.json`, `manual.json`, `marks.json` | his cameras. The name of a record in a bought base is taken out of a mark (`hide`, and `k`, from which it can be found; `k` also where the mark does not say whose it was), the mark stays |
| `dash/**`, `racebox/<car>/<id>/info.json`, `src.gz`, `summary.json` | his dashboards with their earlier versions, the RaceBox files |
| `reports/<car>/index.json` and, only of trips that are no longer there, their reports and rows of `health.json` and `tyres.json` | what cannot be counted again. A trip is gone when it is not under `cars/`, also when a lost `index.json` does not name it. The entries of the other trips say that they are to be counted anew |
| `mine.json` | the cars marked «моя машина»: it comes along without the keys too |
| `settings.json` | `{ v, server, tz, currency }`: to compare with the new server, never applied |
| `keys.json` | only when he ticked it: the SHA-256 of the cars' and the phones' keys; of a car's key also its app, version and times |
| `MANIFEST.json` | the last file: `{ format, v, made, server, n, unknown, missing, waiting, files: [{ path, size, sha256 }] }`, a line up to `"files":[`, a line for each file, a line `]}`: it is read line by line |

**Not in it:** `auth/`; `cams/in/paid` and the other bought files, `cams/out` (bases and the packs made of them); `dtc/` (BMW's texts); `tg/` (the chat, the queue,
the photos not read yet, Claude's dictionary of codes) and `cardata/` (BMW's account); `tiles/`, `tmp/`, the reports, records and states that are
counted from the trips; anything in `.env` and `bmw-keys/`. A file that no line of `keep_map.js` knows is not taken either: `unknown` counts them, the page names them.
A folder or a file that cannot be read breaks the download off: half an archive must not look like a whole one. So does one that the archive has to understand and cannot (cut, too long, a link):
`papers/index.json` (one that is only too long goes as it lies), `index.json`, `health.json`, `tyres.json` and `state.json` of `reports/<car>/`, `cams/in/marks.json`, and with the keys `keys.json` and `phones.json`. They are tried before the first byte: `POST
/ui/api/keep/export` answers 500 `unreadable` with the file's name. What breaks later cuts the download off, and the page says which file it was (`broke`, until the next download or a restart).

**`*.bad`**, a broken file of his that the server put aside (`papers/*.json.bad`, `prices.json.bad`, `wheels.json.bad`), stays here: papers and lines that he deleted since may be in it. The page names them (`aside`). A
server that has one is not empty.

**The password.** A session is not enough for all of it in one request: `POST /ui/api/keep/export` `{ pass, keys }` asks for the password as a deletion does and answers with a path that works once, for a minute.

**Four names no trip may have**: `prices`, `wheels`, `health`, `records` (`lib/format.js` `isTrip`, capitals or not). A trip's report is `reports/<car>/<trip>.json`, where the car's own files of those names lie. The upload refuses
them, 400 `bad_header`, `never`: the car puts that segment aside (`rec/bad/`) and goes on; no car app makes such an id. An archive with one is refused (`name`). A trip that has such a name from before 0.49.0 gets no report, is not in the archive (the page names
it), and its deletion leaves those files alone.

**Papers on their way.** One that was sent and is not read yet lies in `tg/`, so it is not in the archive: the page says how many there are before the download, `waiting` in the list says it
afterwards. `papers/index.json` goes before the photos, so a paper that arrives during the download is in the next archive, whole. `missing`: photos that a paper names and that were not on the disk.

**A new folder or file under `RECV_DATA`** needs its line in `keep_map.js`; `tools/keep_check.js` section 1 fails on one that has none.

## Into an empty server

`POST /data/import`, the archive as the body. Refused unless the server is empty: no trip, paper, key, mark, card, camera or setting of his own; the answer says what there is.
It is unpacked into `RECV_DATA/keep/in/` while it arrives. Refused, and `keep/in/` removed: a name that is not in the list above, a path that climbs, a link or
a folder, a name twice (capitals or not), a file over 64 MiB, over 200 000 files, more than there is room for, a minute of silence, a size or a sha256 that is not
the list's, a file missing on either side, a `trip.json` the server could not work with, a JSON that would fill the memory (`keep_in.js` HEAVY, HELD: counted by its brackets, commas and colons, 64 MiB for one,
96 MiB for all that the receiver may hold at once; a `trip.json` of 25 000 minutes comes to about 35). Only then is `keep/job.json` written and the modules stop, everything is moved to its place, and they start on it. If
they cannot, all of it is taken back. If the process dies on it, the next start does the same (`tried` in `keep/job.json`) and the page says that the archive did not fit; a power cut in those seconds looks
the same: send it again. Keys come in only when he ticks it too.

The new server counts the reports again (minutes) and sends no message about an old trip.

## Away

`POST /ui/api/keep/delete` `{ what: 'all' | 'car' | 'trip', car, trip, pass, word: 'УДАЛИТЬ' }`: the password of the site is asked again, wrong ones count with those of the login page and block it.

| | goes | stays |
|---|---|---|
| a trip | its folder and report, its rows in the history, its camera marks that he has not accepted, a message about it that waits | the marks he accepted (they are his cameras, or hide one), without the trip's name; papers, RaceBox files (their match is counted again), the car's logs, which may name it, a copy of the same drive by the other app, which counts from then on |
| a car | all of the above for the car, all its camera marks, the accepted too, logs, papers with photos (one shared with another car stays), marks, card, prices, wheels, faults, dashboards, RaceBox files, its keys, its mark «моя машина»; BMW's block, when `reports/bmw_car.json` says it was this car's, or says nothing and there is no other car; the `.bad` files of the papers, marks and cards, whoever they were of | the other cars, his cameras, the phones |
| everything | every file of the table above, both key lists, the queue and the unread papers of the bridge, the bridge's memory (`control.json` `forget`) | the login, the bought bases, BMW's texts, the connections to Telegram and BMW (each has its own «Отключить») an empty `mine.json` (a car paired after it is not marked) and four numbers: how far the bridge's papers and prices were taken, the month's money for Claude, the counters of `control.json` |

What cannot be removed or changed (rights, a disk that became read-only) stops nothing: the rest goes, the server starts, the answer's `left` and the page name what stays (`keep/last.json`, until the next job).
It is not tried again by itself, for new things may lie there by then: put the rights right and press again.

The pictures of the map go with each of the three: their names say where he was.

**Out of its reach**, and the page says so: archives and backups made earlier, messages in Telegram, what the car and the phone hold (the car sends an unsent trip again),
the accounts at BMW, Telegram and Claude, Docker's logs, a key in `RECV_TOKENS`.

## One job at a time

No module may be alive while the files under it change: `keep/job.json` is written, `receiver.js` stops the modules (the other requests get up to 10 s, then 503 `shutting_down`; cars and
phones try again by themselves), does the job and starts them on the same port. A crash or a power cut: the next start does the job from its beginning, and doing
it twice is doing it once.

## Checks

`node tools/keep_check.js` (about 40 s); `node tools/keep_check.js --big 1000`: a 1 GB archive out of one process and into another, their highest resident memory.
