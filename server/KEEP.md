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
| `papers/index.json`, `files/*`, `unread/*` (photos that could not be read), `marks.json`, `cards.json`, `me.json` | the papers and their photos, what he marked, the car's card and intervals, how he is talked to |
| `reports/<car>/prices.json`, `wheels.json`; `reports/prices_seen.json` | the prices, the wheel changes |
| `faults/<car>.json`, `reports/bmw_faults.json` | his ledger of the car's faults: codes and dates, not BMW's words for them |
| `cams/in/settings.json`, `manual.json`, `marks.json` | his cameras. The number of a record in a bought base is taken out of a mark, the mark stays |
| `dash/**`, `racebox/<car>/<id>/info.json`, `src.gz`, `summary.json` | his dashboards with their earlier versions, the RaceBox files |
| `reports/<car>/index.json` and, only of trips that are no longer there, their reports and rows of `health.json` and `tyres.json` | what cannot be counted again. The entries of the other trips say that they are to be counted anew |
| `mine.json` | the cars marked «моя машина»: it comes along without the keys too |
| `settings.json` | `{ v, server, tz, currency }`: to compare with the new server, never applied |
| `keys.json` | only with `?keys=1`: the SHA-256 of the cars' and the phones' keys; of a car's key also its app, version and times |
| `MANIFEST.json` | the last file: `{ format, v, made, server, n, unknown, files: [{ path, size, sha256 }] }`, a line up to `"files":[`, a line for each file, a line `]}`: it is read line by line |

**Not in it:** `auth/`; `cams/in/paid` and the other bought files, `cams/out` (bases and the packs made of them); `dtc/` (BMW's texts); `tg/` (the chat, the queue,
the photos not read yet, Claude's dictionary of codes) and `cardata/` (BMW's account); `tiles/`, `tmp/`, the reports, records and states that are
counted from the trips; anything in `.env` and `bmw-keys/`. A file that no line of `keep_map.js` knows is not taken either: `unknown` counts them, the page names them.
A folder that cannot be read breaks the download off: half an archive must not look like a whole one.

**A new folder or file under `RECV_DATA`** needs its line in `keep_map.js`; `tools/keep_check.js` section 1 fails on one that has none.

## Into an empty server

`POST /data/import`, the archive as the body. Refused unless the server is empty: no trip, paper, key, mark, card, camera or setting of his own; the answer says what there is.
It is unpacked into `RECV_DATA/keep/in/` while it arrives. Refused, and `keep/in/` removed: a name that is not in the list above, a path that climbs, a link or
a folder, a name twice (capitals or not), a file over 64 MiB, over 200 000 files, more than there is room for, a minute of silence, a size or a sha256 that is not
the list's, a file missing on either side, a `trip.json` the server could not work with. Only then is `keep/job.json` written and the modules stop, everything is moved to its place, and they start on it. If
they cannot, all of it is taken back. Keys come in only when he ticks it too.

The new server counts the reports again (minutes) and sends no message about an old trip.

## Away

`POST /ui/api/keep/delete` `{ what: 'all' | 'car' | 'trip', car, trip, pass, word: 'УДАЛИТЬ' }`: the password of the site is asked again, wrong ones count with those of the login page and block it.

| | goes | stays |
|---|---|---|
| a trip | its folder and report, its rows in the history, its camera marks, a message about it that waits | papers, RaceBox files (their match is counted again) |
| a car | all of the above for the car, logs, papers with photos (one shared with another car stays), marks, card, prices, wheels, faults, dashboards, RaceBox files, its keys, its mark «моя машина»; BMW's block, when it was this car's | the other cars, his cameras, the phones |
| everything | every file of the table above, both key lists, the queue and the unread papers of the bridge, the bridge's memory (`control.json` `forget`) | the login, the bought bases, BMW's texts, the connections to Telegram and BMW (each has its own «Отключить») an empty `mine.json` (a car paired after it is not marked) and four numbers: how far the bridge's papers and prices were taken, the month's money for Claude, the counters of `control.json` |

The pictures of the map go with each of the three: their names say where he was. So do the copies that were kept of a broken file (`<file>.bad`, `.bad2`, ...; REPORTS.md): with everything all of them but
the bridge's `chat.json.bad` and `state.json.bad`, with a car those of the lists that may name it, with a trip those of the history and the tyres. A broken `reports/<car>/index.json.bad` stays when a trip goes:
it may be the only list of trips that are gone from the disk.

**Out of its reach**, and the page says so: archives and backups made earlier, messages in Telegram, what the car and the phone hold (the car sends an unsent trip again),
the accounts at BMW, Telegram and Claude, Docker's logs, a key in `RECV_TOKENS`.

## One job at a time

No module may be alive while the files under it change: `keep/job.json` is written, `receiver.js` stops the modules (the other requests get up to 10 s, then 503 `shutting_down`; cars and
phones try again by themselves), does the job and starts them on the same port. A crash or a power cut: the next start does the job from its beginning, and doing
it twice is doing it once.

## Checks

`node tools/keep_check.js` (about 20 s); `node tools/keep_check.js --big 1000`: a 1 GB archive out of one process and into another, their highest resident memory.
