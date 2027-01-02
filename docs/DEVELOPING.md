# Developing

## Repo layout

```
apps/<id>/        one folder per app: app.json, main.js (entry), NOTICE, README
                  subfolders are packed into <folder>.pack by the build: cat_clusters has one per
                  target, panel/ (the cluster) and hud/ (the HUD), each with fonts, layouts, previews
shared/           the cluster-render drawing engine (cat_clusters runs two of it, one per target); an app
                  lists the files it needs in app.json "shared" and the build copies them in
                  dash/ is the own dashboards' format, one set of files for the car, the server and the site
                  (docs/DASH_FORMAT.md); user_dash.js, dash_job.js and page_dash.js are the car's half (below)
kit/              cauliflowermossgrape's MGU App Kit (MIT, kit/LICENSE): runtime/ ships inside each app,
                  tools/ builds it. Changes from upstream: kit/tools/build.py copies the app.json "shared"
                  files (marked "bimmer-lab addition"); the head unit's language (upstream d54fb2c, below);
                  the page hooks hideButton('BTN_SETTINGS'), onBack, openSettings; Cyrillic in the label and
                  bold atlases (kit/tools/add_glyphs.py); the ru catalog's lines for Cat Clusters; the settings
                  store's safe writes, settings.json.bak and its restore (0.31.0, runtime/mgu.js Settings,
                  kit/tools/test_settings.js; tools/hu-stub.js's fresh start removes the .bak too)
bench/            Mac test bench (fake cluster-render + the kit's stub head unit), see bench/README.md
server/           the trip recorder's receiver for the owner's own server (Node 24 in Docker, core modules only;
                  server/README.md, server/API.md). It requires ../shared/rec_format.js, the car's segment format;
                  nothing else of it ships to the car (the Store fetches only the app and mgu-repo.json's paths)
tools/            bake_fonts.py re-bakes each target's fonts from tools/fonts-src (needs Pillow),
                  previews.py shoots the centre screen's layout pictures on the bench (`drawn`: the ones drawn by
                  itself, below),
                  shader_budget.js checks every built-in layout's effect shaders (a cluster theme beyond what has run on
                  a car fails; `--themes`: the table), budget_check.js that check itself, shader_time.js times them (no check),
                  hud_fit_check.js checks the HUD layouts at 800x480 and 480x240 (docs/F_SERIES_HUD.md),
                  page_check.js checks the centre-screen page in English and Russian (below),
                  words_check.js draws the cluster themes' words in Russian and measures each in its box (below),
                  labels_check.js (0.46.0) has every word on both displays in the language of the setting `labelLang`,
                  mode_look_check.js the drive modes' colours: at once, no layer made again, and back as it was,
                  mode_roles_check.js what they are worth on each theme (contrast by day and night, the red zone, low
                  fuel), dials_check.js the same for the dials a shader draws,
                  pack_room_check.py the build refuses a package too large for its app.json's maxDiskUsage,
                  alerts_check.js BMW's warnings in the cluster themes and the «Показать уведомления BMW» demo,
                  the trip recorder's checks (below), runs_check.js and sig_check.js (the run timer and the
                  signal probe, below), map_check.js («Карта» and Maps on cluster's sockets, below),
                  dash_check.js the own dashboards' format, its rules, the compiler and the templates (`--write` after
                  a change of a font or a shader), drive_hash.js what every theme sends in one played drive, hashed:
                  the same lines before and after a change of the engine mean no theme changed; both on
                  dash_engine.js, the real cluster engine on a virtual clock,
                  smooth_check.js how soon and how evenly the pointers follow a made-up drive (`--table`: the numbers,
                  `--tree`: of another checkout),
                  user_dash_check.js the own dashboards in the car (below; its last step runs user_dash_e2e.js),
                  faults_clear_check.js, faults_app_check.js, faults_job_check.js and faults_e2e_check.js the app Faults (below),
                  cat_link_check.js, cat_link_cams_check.js, cat_link_page_check.js, cat_link_life_check.js, cat_link_server_check.js
                  and cat_link_names_check.js the app Cat Link (below; the last is run by every build of it),
                  diag_quiet_check.js that Cat Clusters keeps off the diagnostic link while Faults works (below),
                  fallback_check.js (a layout that can't be drawn, below) and es2017_check.js (every file the car runs: ES2017, Node 8)
scripts/          deploy.sh pushes layout files to the car over SSH
docs/             DEVELOPING.md (this), F_SERIES_HUD.md (the 480x240 HUD), CONTROL.md (how «Карта» talks to Maps on
                  cluster: its sockets, the exact bytes, what is never sent)
docs/images/      the screenshots and GIFs in the READMEs, taken from the bench
mgu-repo.json     tells the Store how to build the apps, and which files each one is made of (below, "Whom a push offers")
```

## Build

`python3 kit/tools/build.py <id>` builds one app into `dist/`. It needs an `oap-sdk/` folder. On the car the Store makes the real one from a BMW app. On the Mac the bench writes a stub, which is gitignored and must never ship.

## Test on the Mac

```sh
node bench/server.js cat_clusters      # then open http://localhost:8078 (?view=panel, ?view=hud or ?view=both)
```

Both engines run and draw at once: the cluster on target `panel`, the HUD on target `hud`. The header's view control (or `?view=`) picks which the stage shows. The page has buttons for the drive mode (COMFORT, SPORT, SPORT+, ECO PRO), fed in as the car's FES signal. It builds the app with the kit and runs the build in the kit's stub head unit on Node 8.16.2 (the car's version), against a fake cluster-render. The page shows the cluster, the HUD or both with the app's real pixels and shaders, the center-screen status and settings, and signal sliders. Details in `bench/README.md`.

## The page (centre screen)

Cat Clusters' page is the kit's canvas screen (`kit/runtime/display.js`), drawn by `shared/page.js`: a stack of views
(main > gallery | More > sub-page > gallery | badge | «О приложении» > «Разработчик»), a list (`drawPicker`) or a question
(`drawConfirm`) over any of them. `shared/page_views.js` has More's sub-pages, `shared/page_server.js` «Сервер»,
`shared/page_about.js` «О приложении» (what runs, where the log goes, every setting as a list, the door to the
developer mode), `shared/page_dev.js` the developer mode and its view «Разработчик» (details, signals, calibration),
`shared/page_dash.js` the owner's own dashboards (the gallery's tab «Свои», the trial's view, what they are),
`shared/page_status.js` the main screen's line and its tasks (and `<data>/panel/checks.json`), `shared/pick_sheet.js`
the kit's scrolling list for long choices. Every place to press is a `cv.target` in drawing order, which is also the
controller's order; the kit calls `ctx.onBack` when the controller is pushed left with nothing there (the page closes
its top layer, or returns false on the main screen and the app closes).

**Words:** the page draws every text `literal: true` through `shared/page_text.js` `L('English key', ...args)`: the key
as it is in English, the `RU` value when `i18n.getLanguage()` is `ru` (the kit's `t()` would turn the theme "Redline"
into a Russian word). New text: add the key to `RU` in the same commit; `node tools/page_check.js` fails on a key `RU`
lacks, on any character the atlas of its font lacks, on Latin words outside the names in a Russian page, on Cyrillic in
an English one, on text under 20 px (18 on the developer details), on anything cut to fit, on more than 30 places or
one under 56 px (chips and Back 52), and on a view whose first place is not Back. Settings' labels and choices (BMW's
list, the kit's All settings) go through the kit's catalog: `kit/runtime/locales/ru.tsv`, then
`python3 kit/tools/sync_locales.py ru` writes ru.json.

**Language:** the Store builds the English package (`args ["{id}"]`), which carries the catalogs of
`kit/localization/hmi-locales/` (ru: `RUSSISCH` -> `ru`, `ru_RU` HMI bundles) and follows the head unit's display
language (`kit/runtime/hmi-language.js`, SOME/IP `HMIContext`; the log says `HMI display language RUSSISCH -> ru`);
the setting `uiLanguage` (As in iDrive / Русский / English) fixes one over it. A language change redraws the page
(`ctx.onLayout`). What the engines draw on the cluster and the HUD goes by the setting `labelLang` (`shared/hud_words.js` `fixed()`): `auto`
keeps the mix there was before 0.46.0, `ru` and `en` put every word of ours into that language (`tools/labels_check.js`; the page's pictures
with Russian words: `tools/previews.py labels`). The build checks that every catalog character is in the packaged atlases, and not as an empty box
(`check_catalog_glyphs`). The Store downloads only the app's folder, `mgu-repo.json`'s `apps.build.shared` and the
script, so `kit/localization` is in that list; an English build without `kit/localization/hmi-locales` stops (the Store
then builds again from the whole repository) rather than make a package that stays English. A new folder the build
reads goes in that list too; `node kit/tools/test_hmi_language.js --build` builds in a copy holding only those paths.

**Whom a push offers:** the Store offers an installed app again, under the same number, when a file of its folder, of its
`build.shared` or its build script has changed, or its own entry in `mgu-repo.json`. And it does so in vain: its deploy
tool leaves an app of the same number as it is. So Faults has an entry of its own (`components`) that names the few files
of `shared/` it uses, and is left out of `apps` (`exclude`); a file it starts to use goes in `app.json` and in that entry,
and a change of one it uses, `kit/runtime` included, needs a new number. An edit of an entry offers its apps as well and
needs their new numbers, for `apps` those of every app it lists, `exclude` included. Cat Link (`cat_link`) has an entry of
the same kind: a file of `shared/` that it starts to use goes in its `app.json` and in that entry, and a change of one it
uses needs a new number of Cat Link too. Before a push this check fails for each app that changed and has no higher number:

```sh
python3 tools/store_list_check.py --since <the last push>   # each list against what the build reads; whom the push offers
```

**Letters:** the kit's `label` and `bold` atlases (`kit/runtime/fonts/`) have Cyrillic and the page's other characters
(« » № − ›; the arrows ← ↑ → ↓ in them are empty boxes from the original bake: don't use them, draw shapes). After
adding text with a new character to `shared/page_text.js` or the catalog, run

```sh
DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib uv run --no-project --with pillow python kit/tools/add_glyphs.py
python3 kit/tools/add_glyphs.py --check        # what is missing, exit 1 if anything
```

It draws only the missing glyphs from `tools/fonts-src/UbuntuSans[wdth,wght].ttf` (Ubuntu Font Licence 1.0) at the
atlases' own axes and packs them under each size; the existing glyphs stay byte for byte (it needs Pillow with raqm:
`brew install fribidi`).

**Checks and the emulator:**

```sh
node tools/page_check.js                       # every view, en and ru, 800x480 and 480x240 HUD, both drawing paths
node tools/page_check.js --png /tmp/page       # and a picture of each
node tools/alerts_check.js                     # BMW's warnings: the real path, the demo, the block in every cluster theme, the last real one kept
node tools/fallback_check.js                   # a layout broken at each stage: the one drawn instead (see "Layouts")
node tools/stock_map_check.js                  # BMW + map: what the driver sees after every message and every 20 ms: never the map without its outline, never on BMW's glow, BMW's numbers readable on it
node tools/stock_map_check.js --mutants        # the same against 64 copies with one rule broken in each: every one must fail (about 12 minutes)
node tools/cams_map_check.js                   # BMW + map: a speed camera on it: each kind, the tones, what is sent measured on a white and a dark map, nothing on BMW's own
node tools/cams_map_check.js --mutants         # the same against 45 copies with one rule broken in each (5 minutes)
node tools/cams_map_check.js --pixels          # after a change of its shader (CAMGLOW): the shader itself in a headless Chrome against the check's own second hand of it
node tools/page_check.js --own                 # only the own dashboards' part of the page, a tenth of the time
node kit/tools/test_hmi_language.js --build   # built as the Store builds it (only mgu-repo.json's paths), then checked
node kit/tools/test_kit_hooks.js
EMU_HMI_LANGUAGE=RUSSISCH HUD_CLUSTER_SOCKET=<a fake cluster-render socket> node kit/tools/emu.js cat_clusters
```

`page_check.js` runs the real page and engines (not started) against a cluster-render stand-in and virtual clocks and
writes nothing in the repo. Its worlds park the car in P (`lever` in `makeWorld`) and connect the connections a layout
asks for as a started engine would. A new cluster layout needs BMW's alert block (the `alert_*` widgets: two `box`
layers with `showWhen` `alertRed` / `alertAmber`, three texts with `{{alertHead}}`, `{{alertTitle}}`, `{{alertSub}}`,
`"ellipsis": true` on the title and the line under it); `alerts_check.js` section 9 checks it in every built-in theme,
with the map down and up: fonts and heights, inside its box, clear of the speed, the gear and the rev scales, the
DEMO tag clear, 8 layers a connection. In the emulator (http://localhost:8077: the mouse is touch, `[` `]` turn, Enter presses,
the arrows push) the stub head unit answers `HMIContext` with `EMU_HMI_LANGUAGE`; the engines need a cluster-render
at `HUD_CLUSTER_SOCKET` (the bench's, or a stand-in), else the main screen's line and «О приложении» say Cluster
renderer is not found. Note that `emu.js` and the bench both build into `dist/`: don't run them on the same checkout
at once.

## Own dashboards in the car (0.40.0)

A dashboard is drawn on the owner's own server («Приборы», `server/DASH.md`), in the format of `docs/DASH_FORMAT.md`. The car's half:

- `shared/user_dash.js` the files on the card (`<data>/dash/`), which of them may be drawn, the trial. `main.js` opens it before the engines
  and gives it to the cluster's engine as `ctx.ownDash`, never to the HUD's. If it does not start, there are no own dashboards, and nothing else changes.
- `shared/dash_job.js` fetches them: a job on the recorder's link (`rec_upload.js` `addJob`), so there is one host, one key, one connection. It is
  a `low` job: every other job goes first, and while trips wait to be sent it takes one turn in five.
- `shared/page_dash.js` the page. `shared/hud.js` what is drawn (`ownDash`, `_ownLost`, `_ownSpeed`).

What a file goes through: **fetched** (sum, check, compile; refused ones leave only their sum and the reason) > **new** (nothing draws it by
itself) > **on trial** (60 s seen on the real cluster, begun only with the lever in P and standing) > **good** (a theme like the others: while driving, by the
arrows, by drive mode), or **refused** at any step.

What must stay so:

- **A trial's seconds count only while the dashboard is seen** (`hud.js` `ownShown`): our target up, every layer with its pixels. Not seen for 60 s, or the lever out of P:
  the trial ends without a verdict, and the theme from before shows. There is no way to pass it sooner. The next one begins with his press, or by itself at a stop in P when it is
  the dashboard he has chosen (a newer version, or one drawn otherwise). A trial also ends so with a loss of the renderer that does not count against the file (the car switching off); that version is not tried again by itself in this run.
- **`.checking` is on the card while an unknown file is checked**, with its sum: a checker that never comes back, or dies, refuses that file at the next start unread (`died`), instead
  of taking the app down every time. A power cut in those 30 ms looks the same: «Попробовать ещё» looks at the file once more.
- **A dashboard whose drawing changed under it is new again.** The list keeps, beside the sum it passed with, the fingerprint of the shaders of ours in it (`fx_parts.js`
  `drawn()`): an update that draws them otherwise asks for the trial once more, parked, and until then another theme shows.
- **A refusal is not forgotten** while its file is on the card: the list keeps the last four sums a dashboard, and always the ones of the files that are there.
- **The choice is not touched during a trial.** The engine draws the trial's dashboard over the choice, so whatever ends it (a fault, the app
  dying, «Вернуть», the car switching off) the theme from before is simply there.
- **`.loading` is on the card before the first draw**, with the file's sum. Found at the start, it means the app died under that file: refused before anything is drawn. It goes
  10 s after the first draw of a good one, at the end of a trial, and at a clean exit.
- **One loss of the renderer refuses the file** that is up, also a good one: the second loss in ten minutes shuts the app out until the next
  ignition. A loss while the car switches off or in the 10 s after it changed its state does not count. The blame may be wrong, so «Попробовать ещё» stands beside it.
- **No speed for 3 s at 3 km/h or more**: BMW's own cluster instead of an own dashboard, until the speed has come for 10 s.
- **The document is hostile** also when it comes from the owner's own server. Its little picture is a PNG from outside too: `page_dash.js` unpacks it
  itself, piece by piece, with a limit. Closing a zlib stream that is still unpacking kills Node 8 in a callback that no guard reaches.
- The log says events, counts and codes, never a dashboard's name.

```sh
node tools/user_dash_check.js                 # all of it on a virtual clock: 1,000 random files, a power cut at every write, the app killed at each
                                              # step, the renderer gone, a speed that stops; last a real receiver on 127.0.0.1 (Node 20 or later)
node tools/user_dash_check.js --only=4,6      # some of its parts; --verbose
```

## The guard over the themes (0.45.1)

A picture it can't draw in time restarts the instrument cluster, while driving as well. 0.45.0's Map did, twice in a minute, because the engine put
it up again by itself; what in its shader does it is not known. `shared/theme_guard.js` (one for both engines, made in `main.js` before them; its head says every rule) sees to it that
none does it for the first time on the road, and that one which did it does not come back by itself.

- **Without it nothing of ours is drawn**: an engine is not made when the guard did not start.
- **The sign of a restart is the display service going** (`unavailable` on a target that had been there). The connections stay open then, for
  seconds, and are closed by the renderer later; a closed connection alone is the renderer, not the cluster.
- **`idle` hides it**: of a target that nobody has content for cluster-render says `idle`, also while the display service is away, and
  `unavailable` as soon as somebody wants it. So `unavailable` after an `idle` that was there while the car is off or switching is a service not there yet, as at a switch-on (hud.js, `displayUp`); after
  any other `idle` it is a loss.
- **Which themes need no trial** is `shared/theme_load.js`, made by `tools/theme_load.js` from what the engine really sends. Run it after any
  change of a theme or a shader and commit the table (`theme_guard_check` fails on a stale one). A "yes" is a theme of its list RAN whose
  shaders are those that ran on a car; a theme that has run since gets its line there (`--srcs`).
- **One trial at a time**, on whichever display, own dashboards included: a second one ends the first, and what was on trial comes down (`_start`, `aside()`).
- **A trial's demo drive** (`user_dash.js` `show()`, `keep()`, for both kinds of trial): the script takes 56.7 s and a BMW message stops it. Since 0.45.2 `keep()` starts it again
  at the script's time that equals 60 s less what is left of the trial, never from the beginning: that would be cut at speed. Only after a message or the script's own end
  (`demo_script.js` `last`), so never after Stop (`stopDemo()` counts in the pause too), and only once the car no longer lists a message that came
  since the pick (`bmw_alerts.js` `plates()`, not our box: that lets go after 30 s). The log's `trial:` lines say when and why.
- **What a trial did not have joins only in P** (`may()`): the phone's map and Ribbon's holiday shaders are asked for by the engine before they are
  drawn; proven after a minute in P, in one stop or in several, kept beside the fingerprint (`parts`). A new thing that a theme draws only at times needs its `may()` as well,
  and `theme_load.js` has to measure the theme with it.
- **The one way back by itself** after a loss with a verdict: the app died within `FIRM_MS` of the loss, so iDrive went down as well, and the theme had
  been up for a minute. Once in `GRACE_MS` for a theme (`_grace`). A theme younger than a minute under the car's own switching is held, not refused.
  When the head unit took the picture first there is no verdict on an old one, and a young one that had passed comes back once in `GRACE_MS`; the phone's map leaving makes no
  theme young, unless it has another layout for the map (M) and goes up anew.
- **After a loss without a verdict** cluster-render lets the apps back one at a time and closes our connections for that in the moment the display is back: the first
  close of each engine within two minutes is a part of that loss (`_turn`), but not once a picture of ours has been on the glass since (`_seen`): that is a crash. Times that a night must not shrink go by `/proc/uptime` (`_gap`): the steady clock stands in a sleep.
- **A layer that cluster-render refuses** comes as `error` with op `layer`, whatever its kind: the end of a trial, and of a theme that stands on it (hud.js `VITAL`).
- What a car passed or refused is in `<data>/guard/state.json`, with the fingerprint of the theme: a changed theme is a new one.
- The page's words are in `shared/page_guard.js`. They say what was seen, and no more.

```sh
node tools/theme_load.js                      # the table again; --check, --srcs
node tools/shader_time.js                     # how long each theme's effect layers take in a processor (headless Chrome, a minute): the counts of
                                              # shader_budget.js do not see how much of the panel a shader covers. None should take longer than Track
node tools/theme_guard_check.js               # both engines under a cluster that restarts: at every moment, the car off and on, the app killed, the
                                              # power cut at every write, broken files, the two losses of a real car (a minute); --only=2,12
node tools/theme_guard_life_check.js          # 1,000 random lives of a car and 10 months without a failure, by a book kept from outside the guard;
                                              # --from, --seeds, --months for more of them, --show SEED for one with all that happens in it
node tools/page_check.js --guard              # its part of the page alone
```

## The simple page (0.47.0)

`shared/page_simple.js` is the first page of Cat Clusters; `page.js`'s main view stands whole behind its last row, «Как раньше». `main.js` turns it on
(`page.simple = true` before `start()`); without that, or when the file does not load, `page.js` is as it was.

- **A face, no second way**: a pick goes through `page.js chooseLayout()`, `setOn()`, `setByMode()`, `set()`. `chooseLayout()` and the guard take a list
  of keys, the one that shows now first: the others are written under `guard.quietly()`, so the engine draws nothing anew for them.
- `scope(p)` says what a pick sets: all three modes and the plain theme while the modes have one theme, else the mode the car is in, else (themes by
  mode off) the plain one. A place that is no list asks the page he looks at: `p.pickKey(e)` (what a pick sets there; a function while it is for all,
  asked as it is written), `p.pickMode(e)` (the one mode it is for, to be named), `p.holdKey(e, v)` (the setting that holds the chosen theme: its trial writes
  nothing new), `p.openLooks(e, v)` (its list of themes). On the former page they are `lookKey()` and the gallery, as ever: a new way to a pick uses them. «Как с завода» for all is `on` = false, the theme stays stored; for one mode it is that mode's `off`.
- His own dashboards go through `page_dash.js press()`, never `chooseLayout()`: a write of the same id is what brings one back after a loss. `v.tell` says its refusals.
- The cameras: by `page_link.js camsKey()`; while Cat Link has them (`given()`) the rows show what is so and no press writes: asked at the press, for a row may have been drawn before the grant.
- A theme picked turns its display on (`page.js chooseLayout()`), in every drive mode. Where the row names one mode only, `turnsOn()` asks first while the display is
  switched off, or adds the line to the question of the trial.
- `shared/simple_views.js` what the rows of «HUD», «Карта телефона», «Камеры» and «Тонкая настройка» are; the list, the card and the controller are
  `page_simple.js`'s. A row with a value (`side`) lists its choices in the card: a press gives them the controller, a push left or a choice gives it
  back. What the controller has not got at that moment takes only a finger (`v.hits`, `ctx.onTap`).
- **Settings**: 19 of app.json have a row here, the other 54 are `"hidden": true` there: in neither of the kit's lists, the value kept and used, the
  former page sets them. `HIDDEN` in `simple_views.js` names each with its words and the former view; one that is not at its default is listed under
  «Вы меняли». A new setting goes into one of the two (`simple_check` fails else), and a new row takes the place of another: 7 views, 21 settings.
- The map's places go through `page_map.js setPlace()`: Maps on cluster first, `c_mapInTheme` only once that went. Its sockets are held while
  «Карта телефона» shows (`sync()`).
- `shared/simple_text.js` its words and the order of the themes and layouts; `simple_scene.js` its drawings (the road, a map, a sign: from numbers, no picture);
  `simple_pics.js` the themes' pictures in a few image ids used again, let go when the page is left or hidden; a small one is drawn down to the pixels
  of its place there, since the canvas only leaves pixels out.
- `panel/simple`, `hud/simple`: where a preview is not what the driver has (`<theme>.ru`, and with English words too where it has some: `track+map`, `track+us`, `minimal+eco`; `sport+sport`,
  `daily@480x240`), only the parts that differ, over the picture named in `over`, in all of their colours (0, 0, 1: the one under it shows). A small
  one only where it looks other than the preview's. 200 KB in all, packed. Which language: `wordsOn()`, by `hud_words.js on()`, as the engines do (the setting `labelLang`); the
  HUD's Russian words and the small pictures' come from `previews/<theme>.ru.json` (0.46.0). The names on a map are the phone's: by the page. Not fewer colours to save bytes: old words showed through beside the new ones. `tools/previews.py simple <folder>` makes them out of shots of the
  bench (made-up values, 21:10 on the clock); `SIMPLE` there has the shots' names. A theme drawn anew needs its `.ru` made again.
- **A picture's file** (`previews/`, `simple/`): `previews` have the colours (`c`) and each pixel's number among them (`z`), which `shared/preview_px.js` puts
  together: nothing is lost and it is a fifth shorter than deflated RGBA, base64 and all. The parts in `simple/` are written the same way (`simple_pics.js` lays them over).
- `notUp(p, e)`: why the chosen theme is not on its display, or null. The green «now» stands only without it: a new reason not to draw belongs there.
- **A question does what it said.** What its answer will write is worked out when the question is asked, never after: `page_simple.js aim()` gives the key a pick goes to as a
  function that looks, when it writes, whether the words still hold (the drive mode, the modes alike or not, the display on or off, a trial on the other one). If not it does
  what was named, or returns null and asks anew (`late`: always asked, with «Пока вы решали, кое-что изменилось»). A caller of `p.pickKey()`, `p.holdKey()`, `p.trialKey()`
  does nothing on null. `page_link.js ask()` compares its words in the same way. A new question needs its row in `simple_check` part 20, with the state changed under it.
- A question with two buttons gets no place for the controller until it is turned; one with a single button has it 450 ms later, so a second press does not close it unread.
- The kit's part (`ctx.focus`, `ctx.onFocus`, `ctx.onPush`, `cv.scroll = { touch: true }`; `kit/runtime/mgu.js`): the page keeps its own place. A row out
  of sight is a target of no height. A page that uses none of them behaves as before.

```sh
node tools/simple_check.js                    # the controller alone over the real engines, guard and display; --root=another tree
```

## The trip recorder («Самописец», 0.29.0)

On the car: `shared/recorder.js` (TripRecorder: trips, segments, the view; made in `apps/cat_clusters/main.js` in the
engines' pass, on the same SignalHub), `shared/rec_signals.js` (the SOME/IP fields and their decoders; the engine
unit's values come through `hud.js` `recHooks`), `shared/rec_format.js` (the segment format, shared with the
receiver), `shared/rec_store.js` (`data/rec` on the flash), `shared/rec_upload.js` + `shared/rec_roots.js` (HTTPS to
the owner's server), `shared/page_recorder.js` (the page) and `kit/runtime/speller.js` (the iDrive keyboard). It is
off by default (the setting `recOn`); off, it runs no timer and watches nothing new. The car runs Node 8.16.2:
ES2017 syntax and Node 8's library only, and every callback guarded (an uncaught exception wipes the app's data on
the car, a second one uninstalls it).

```sh
node tools/rec_check.js          # format, decoders, holds, trips and segments, the store, hooks, the view, privacy
node tools/upload_check.js       # the uploader against a local HTTPS receiver (test CA made with openssl at run time)
node tools/receiver_check.js     # the receiver (Node 20+), a 3-hour trip under a memory bound, docker compose config
node tools/app_check.js          # the receiver's side of the phone app (server/APP.md): the code, the keys, the data, a paper sent from the phone
node tools/papers_check.js       # the receiver's half of the receipts by a photo (server/PAPERS.md), made-up papers
node tools/papers_e2e_check.js   # both halves together, with a fake Telegram and a fake Claude on 127.0.0.1, killed at chosen moments; papers from the phone app too
node tools/papers_bridge_check.js # the bridge's half: a fake Telegram and a fake Claude API on 127.0.0.1, no key; the papers handed over by the receiver
node tools/health_check.js       # the table of the car's state (server/HEALTH.md): how it is counted, made-up papers
node tools/intervals_check.js    # the car's card and the intervals counted for it, made-up cars; --answers=FILE: the answers the site and the app are built against
node tools/cars_check.js         # Claude's question about a car (server/tg/cars.js) against a fake API: the money, the limits, what is believed
node tools/health_web_check.js   # the same in the real receiver: the app's requests, the marks, the pages, the reminders, papers of the version before
node tools/cardata_check.js      # BMW's helper (server/CARDATA.md) with a fake BMW on 127.0.0.1: the login, the day's requests, crashes at chosen moments
node tools/cardata_mqtt_check.js # its MQTT client against a fake broker, byte by byte, and over TLS with a certificate made at run time
node tools/cardata_web_check.js  # the receiver's half: hostile files of the helper, the block «По данным BMW», the buttons, when Telegram is told
node tools/dash_web_check.js     # the receiver's half of the owner's own dashboards (server/DASH.md): two tabs, two cars, a full disk, the power cut after each write
node tools/keep_check.js         # all of it out, into an empty server and away (server/KEEP.md): hostile archives, power cuts, what is left; --big 1000: the memory with 1 GB
node tools/two_apps_check.js     # Cat Clusters and Cat Link in one car, copies of a trip, «моя машина» and who gets the bought cameras
node tools/closed_check.js       # closing means closed: phones, chat and keys after --logout-all, «Отключить», «Отвязать»
node tools/unread_check.js       # nothing of his is written over because it could not be read: cameras, keys, chat, reports, papers, RaceBox, and the clock
node tools/one_car_check.js      # one car, or one stranger while pairing is open, cannot stop the server for the others
node tools/dash_stage_check.js   # the site's live picture (server/web/src/dash): the car's engine in the page's bundle sends what it sends in Node, message for message
node tools/car_set_check.js      # the site's «Машина и сроки» (server/web/src/lib/car-set.ts): what is typed, sent, kept while there is no connection
node tools/dash_edit_check.js    # the site's editor (server/web/src/dash/edit): moving, sizing, colours, «Исправить», hostile files, saving with two windows and no connection
node tools/cardata_e2e_check.js  # all of it together: the button, the code, the stream, a car left unlocked, one message in a fake Telegram
node tools/rec_e2e_check.js      # a 3-minute drive from the car's signals to the receiver's CSV and GPX, and the page
node tools/es2017_check.js       # every file the car runs: compiles, ES2017 syntax only, no call newer than Node 8
```

The car-side checks (rec_check, upload_check, rec_e2e_check, test_pki; since 0.31.0 also runs_check, sig_check and
kit/tools/test_settings) are themselves ES2017 and Node 8, meant to run under `node:8.16.2` too: without openssl
there, make the certificates elsewhere with `node tools/lib/test_pki.js --out DIR` and set `TEST_PKI_DIR=DIR`;
rec_e2e_check then runs the receiver in a child process of `RECV_NODE` (a Node 20+ binary). The receiver itself is
`node server/receiver.js` with the settings of `server/.env.example`; `server/.env`, `server/data/` and `server/bmw-keys/` are gitignored.

## Cat Link (0.46.0)

An app of its own (`apps/cat_link`, id `cat_link`) that records the trips, decides on the speed cameras and carries the fault list, so that Cat Clusters only draws. Not in the Store yet. Cat Clusters' half
is in `shared/link_desk.js` and rests until the app is there: without a folder `/dev/shm/cat-link` nothing of it reads, writes or says anything but one `lstat` a second (two, with the one for Faults).

- **Who does what is a grant on the flash** (`shared/link_desk.js`, `<data>/given.json`), never a guess about who is alive. Three roles: `rec`, `cams`, `faults`. There: the owner's press, then parked, no trip,
  no trial, no demo. Back: his press alone, parked, no trial, no demo. No timeout moves a role. Whether Cat Link is silent only changes what the pages say.
  - **`given.json`**: `v` (1; another number is a damaged file), `rec`, `cams`, `faults` (each `{ at }`, the time of the grant, or null: ours), `ok` (the press «Передать»: `all`, or `shadow` while the cameras are still compared; null: none), `hand` (the number of that press), `took` (the number that
    Cat Link took up), `home` (taken back and not done yet), `still` (he has put the recording off while it came back), `left` (the roles that he has taken back and not handed over since), `wait` (waits for a word that cannot be written), `shadow` and `reset` (the count of the comparison, and whether it went back to 0), `lost` (the file was damaged, and he has not pressed since).
  - **A role moves only when the word is written and kept.** `/dev/shm` or the flash full: the press is refused (`shm`, `flash`), nothing moves, the page says why; nothing moves later by itself either. Otherwise both would record, or a restart would undo his press. A press back is kept before the word goes out; should the word fail only then, the press stands and ours waits for the word.
  - **A press has a number** (`hand`, on the flash, larger each time). A role goes over only when Cat Link's `took.hand` is that number: a taking of an older offer answers nothing.
  - **A damaged `given.json`** (an absent one is no damage) moves nothing: what Cat Clusters does it goes on doing, what Cat Link holds and is off here counts as given, the page says «Неизвестно, кто пишет поездки» with the button that takes all back.
  - **One rule says who begins here: `may(role)`**, and `_roles()` is the only place that asks it and starts anything (a start of the app, his press on a switch, a taking back, a hand-over that failed: all the same road). Yes only when (1) the
    role is ours on the flash, (2) our word `back` or `mine` lies in `state.json` and was read back, as soon as Cat Link may be in the car (its folder is there, he has handed over once, or a start before had to wait), and (3) Cat Link has let go: a word of its own
    later than ours says so; or it is silent, or held nothing when it spoke last, and ours has lain there for 2 s (it reads ours before every row); or it says on and on that it holds the role, and ours has lain there for 10 s. What our word said before this start of the app does not count.
    While the answer is no: ours rests, the page and the main screen say why. What waits for a word that cannot be written is kept in `given.json` (`wait`) over a restart.
  - **What he has taken back never goes on over there**, also when he switches that part off here before Cat Link has heard of it (it was closed or hung). For the roles in `left` our word says `back` and not `off` until a word of Cat Link, later than ours, says that it has let go; after each
    start of Cat Clusters that is asked anew. One that has let go and then holds the role again had no room to keep that in its own grant, and goes by it as soon as it reads `off`: our word is `back` again and stays so until he hands over once more or this app begins anew.
  - **Nothing is forgotten before what follows from it is kept**: the roles taken back stay in `given.json` (`home`) until they run and their switches lie in `settings.json`; a restart does the rest. `took` there is our own record of the press that Cat Link took up, so the page's words on the offer do not hang on Cat Link being awake.
- **Ours stands still by `given(role)`**, asked by `recorder.js`, `cams.js` and `cams_show.js` whatever `recOn` and `camsOn` say; both also lie `false` in settings.json since the grant, so a lost `given.json` or an older
  version never means two recorders: a press on either row of BMW's own list is put back within a second. `camsDraw` (whether the cameras are drawn) is in settings.json only from a grant until ours has begun again; it is no row of app.json. Which of the two his press on «Камеры» moves is asked of
  `drawn()`: while ours only waits for its leave, `camsOn` is his switch as ever. His press on the recording's switch while it comes back is kept as `still` (`recPut()`).
- **Files in `/dev/shm`** (`shared/shm_box.js`), each written by a rename, 0644 in a folder of 0755, with one head: `{ v: 1, app, boot, t_mono, t_up }`. `boot` is the kernel's boot id, `t_mono` the steady clock, `t_up` `/proc/uptime`, both in ms; the older of
  the two ages counts, for the steady clock stands still while the head unit sleeps. A reader takes nothing for granted: a link, a pipe, a folder others may write to, over 16 KiB, torn, of another start, from the future:
  all of them are "not there". No such file can stop the recording or the warnings; only the owner's press can.

Cat Clusters writes, in `/dev/shm/cat-clusters/`:

| File | When | What |
| --- | --- | --- |
| `state.json` | once a second, while Cat Link or Faults has a folder there, or something is given | `ver`, `has: { rec, cams, faults }` each `mine`, `off` (switched off here, and it asks nothing of Cat Link), `given` or `back` (let go of it: ours waits for that, or he has taken it back and it is switched off here, `left` above); `trip`, `demo`, `why` (why no role may move now: `trip`, `notP`, `moving`, `demo`, `trial`, null: it may), `ok` (the owner has pressed), `shadow: { n, need, reset }` (camera warnings the same in a row; `reset`: a count went back to 0 and has not been full since), `set` (from the press on, else null: `camsFixed`, `camsRed`, `camsAvg`, `camsMobile`, `camsWarn` as they are here; Cat Link takes them for as long as it does not hold `cams`), `diag` (`quiet`: Faults has the diagnostic link), `waiting` (trips not sent yet), `erased: { trips, segs }` (all that was lost, for whatever reason, since he last cleared the line in «Самописец»), `hand` (the number of the last press), `scan: { n, code }` (`code`: `asked`, `soon`: too early for another, `nohelper`, or the helper's own word), `log: { n, bytes }` and `maps: { n, bytes }` (the wish that `log.gz` or `maps.gz` answers and its size; 0 bytes: there is nothing to take, or no longer). `scan`, `log`, `maps`: null until asked for |
| `values.json` | on a new value, at most once a second, while `rec` is given and held and the engine runs | `vals: { id: [value, t_mono, t_up] }` of the engine units (one app alone may ask on that link), `runs`: the last 8 as a trip's meta has them, also those Cat Clusters has reported already. The poller is woken as Cat Link's `trip` begins, as at a trip's start of ours |
| `handover.json` | 2 minutes after the press, until taken or taken back | `n` (the number of the press), `host`, `port` (null: the default), `prefix` (`''` or `/path`), `car`, `settings` to start with: the values of `link_desk.js` `HANDED`. `recOn` is true whatever it is here (the press hands the recording over to be done, and the question before it says so when it is off here); `recOn` and `camsOn` are left out while that role is given already: they lie off because of it. Never a key |
| `log.gz`, `maps.gz` | when asked for, parked, until taken | our log since the last one taken (once taken it is deleted here); what the helper gives of Maps on cluster's |

Cat Link writes, in `/dev/shm/cat-link/`:

- `state.json` once a second: `ready`, `paired`, `asks: { rec, cams, faults }`, `holds: { ... }`, `trip`, `noshadow` (no memory to run its cameras beside ours: they go over without the comparison), and the numbers `scan`, `log`, `maps` (a new
  number is a new wish: a scan of the Wi-Fi through our helper, at most one in 30 s; the log; the map log) and `took: { hand, log, maps }`. For our pages also `waiting` (trips it has yet to send), `trouble` (null, `flash`: its flash takes nothing, also when it cannot take a role up for that reason; `store`, `key`, `server`: no answer or no name of the server only once two days have gone since the last contact, for that passes by itself), `dead` (it holds the cameras and can warn of none) and `off: { rec, cams }` (its own switch of that role is off; left out: not said).
  `trip` must be true from the first row of a trip to its last: by it alone our pages see that it records. It holds `rec`, the car drives, and `trip` is false for 10 s: «Cat Link не пишет поездки», until its trip opens or the car stands parked. So a Cat Link that does not know `off` is caught too.
- `cams.json` on a change, at most 4 times a second and at least once: `cam`, `sec` as `cams.js` `status()` has them, `why` (null, `pos`, `base`, `off`: switched off there, `law`: the country's), `n` (`shared/cams_remote.js`). Older than 1.5 s it is nobody's word: no camera, and the card «КАМЕРЫ НЕ РАБОТАЮТ» by its own rule.
  The two files are judged apart, for one of them may fail alone. `cams.json` fresh: it lives, and its cameras warn, whatever `state.json` does. `state.json` says that it holds `cams` and no `cams.json` comes for 10 s: «Cat Link не предупреждает о камерах». Neither: it is silent, and the pages say that the trips **may** not be recorded: no word is no proof.

**What Cat Link must keep** (`tools/link_stub.js` is a stand-in that does):

1. It goes by our **last** word of this start of the head unit, however old: Cat Clusters may be dead or being updated.
2. `given`: its own flash first, then `holds`. `mine` or `back`: it ends its trip, its flash, then `holds` false; the same when the grant does not go to its flash, and it tries that again. `back` may stand there for long, and its pages must not take it for a sign that ours records: that is `mine`. `off`: it changes nothing, so it is never said of a part that he has taken back before Cat Link has let go of it. No word at all: what its own flash says, but not in the first 10 s after its start.
3. It writes `state.json` **before** it reads our word for the last time, and only then a row of a trip. We do the same the other way round (`_roles()`: our word is written, then `_hear()` reads it back, and then `may()` goes by Cat Link's): of two that cross, one always sees the other.
4. The User-Agent and the car's id are its own pairing's; a trip has one writer.
5. It asks for `rec` only once it has the car's id: beside a grant of old it is told `given` at once.
6. The numbers `scan`, `log`, `maps` do not begin at 1 again after its restart: a number answered before is no new wish. `took` only once the bytes are its own.
7. Of `runs` it takes only those that began in its own trip.
8. `took.hand` is the `n` of the handover that he took in Cat Link, kept on its flash: without it nothing goes over. A handover that is gone, or a `hand` in our word that is another number, is no offer any more.
9. `noshadow` may come after the press; the cameras then go as well.

What it finds ready in `shared/`: `rec_upload.js` `setExtraLog(name, fn)` sends another log behind its own (ours, as `cat_clusters.log`; `setMapLog` is the same for `maps.log`); `cams.js` `openBase: true` works with the built-in
base when there is no accepted key (the server's pack still by its key alone; off by default, and whether Cat Link may do so is the owner's word); `logPath`, `agent`, `mute`, `put(id, v, t)`; `cams.js` `view().law` (the car is well inside a country whose law forbids the warnings, and they are off there: `cams_countries.js` `bannedAt()`); `rec_store.js` `stats()` `unsentTrips`, `erasedTrips`, `erasedSegs`, `lost` (each reason), `clearLost()`; `rec_keep.js` comes along with it (its `shared` list in app.json), and its folder is `/dev/shm/cat-link-open`, by the app's id. An app that takes `glide.js`, `waze.js` or any other file of `shared/` that requires `./steady` takes `shared/steady.js` along (its `shared` list in app.json). `tools/<app>_names_check.js`, where an app has one, is run by `kit/tools/build.py` before anything is packed; a red one stops the build.

### What a trip may lose, and how it is said (0.46.0)

`shared/rec_store.js` and `shared/rec_keep.js`. Nothing of a trip goes without the server's 2xx but by his «Стереть всё» or through `_letGo()`, which writes the count first and lets the piece go after that.

- **The count** is `data/rec/lost.a` and `lost.b`, 4 KiB each from the first start on, written over in place (a full flash refuses a new file, not the bytes of one that is there), with a number and a checksum; a third copy lies in `/dev/shm`. What either of the two
  did not take is tried again every 5 s until both hold the same number, and then only the one that is behind is written: a file that is sick for a while never leaves the other as the only copy for good, and never wears it. While one is behind, a new loss goes to that one first, and the
  only good one is then replaced by a whole new file, or written in place where there is no room for that. Not known: whether the car's file system writes in place without a new block when it is full. Where it does not, the copy in `/dev/shm` keeps the count over a death of the app, not over a loss of power.
- **Reasons, kept apart**: `room` (erased for the next piece), `full` (never written, no room), `write` (never written, an error), `end` (the end of a trip cut off by a loss of power, with when it began), `gap` (the app died on the way: seconds), `old` (counted by an older version).
- **Erasing** happens only when there is no room for the next piece: the oldest unsent piece, one, then the write again, up to what this write needs. If that does not help, ten pieces go by without erasing. Room ends in two ways: a write fails for it (`flash`), or what lies in `data/rec/` has
  reached this app's own room (`cap`, blocks as the file system counts them). The unit says nothing when an app holds more than the `maxDiskUsage` of its package, and what it does then is not known; so this app keeps under it by itself. `kit/tools/build.py` works the room for trips out of what the package itself takes and writes it into `app-spec.json` (`recorder.capBytes`): `maxDiskUsage`
  (64 MiB) less the app unpacked, its copy during an update and 6 MiB for logs and bases, never less than the 32 MiB of app.json. The build prints it. From four fifths of it on «Самописец» says how much is left and what he can do. What the server refused counts as held and is never erased for it; were that alone over the bound, the next piece is written all the same.
  A piece that the server refused is never erased; one that cannot be moved to `bad/` stays in `q/`, marked in `index.json` (`refused`). A write that failed is tried again; ten closed pieces wait in memory, then the oldest is counted. Each has its copy in `/dev/shm` meanwhile (ten, the open one, and one that is being written: twelve), which goes only once the piece lies in `q/` or its loss is counted on the flash. So a second death in the middle of the taking up finds either the copy or the count.
- **The open piece** goes to `/dev/shm/<app>-open/<trip>_<n>.open` every 3 s (0600 in a folder of 0700), or to `data/rec/open/` while `/dev/shm` takes nothing. The next start takes up what is not in `q/`; when the last run left something open it syncs `q/` first, for a piece that was renamed into it and not synced goes again with the power, and its copy is then all there is. Writes to the flash: two small ones more a trip (the mark), none more an hour.
- `tools/rec_ledger_check.js` holds all of it over random lives with a ledger of its own; with `LEDGER_DIR` on a real small file system, filled for real.

**What the pages say** (`shared/page_link.js`) goes by three things kept apart: what is given (`given`), what comes back (`home`), what waits here (`wait`, with its reason). A wait of the cameras is never told as one of the recording. «Запись ждёт» is said only when Cat Link says that it has let go of it
(`maybe` false); else the trips may not be recorded, and that is what stands there. The recording is off here, and Cat Link says that it records (it was here first and alone, or has not let go yet): «Самописец» and «Сервер» say
so, never «Не пишет» or that it could; the main screen has nothing to warn of. He has put the recording off while it came back, and our word of that does not get out: all three say that Cat Link may still record the trips. What can be sent later and lies there safely (`trouble` `key` or `server`) is said as not sent, never as not recorded.

**The cameras are compared first** (`shared/cams_shadow.js`): 20 warnings in a row the same (kind, limit, phase), Cat Link's at most 0.5 s later. One that only we gave, or a late one, starts the count anew; one still up when a drive ends is counted once; one that only Cat Link gave is
logged and does not count. A drive's line in the log: `cams beside Cat Link: 5 the same, 0 only here, ...`.

**BMW's own settings list** can't drop a row while the app runs: «Записывать поездки» and «Предупреждать о камерах» stay there after a grant, do nothing and go back to off by themselves; in the app's own list they are hidden.

```sh
node tools/link_check.js                      # the files, the grant, the cameras, the values, the services, the real recorder and cameras at rest (ROOT=<tree>: of another tree)
node tools/clock_check.js [--only=words]      # the head unit's clock set while the whole app runs a made-up drive
node tools/link_rule_check.js                 # who begins: 3000 lives beside the stand-in and, with a tree of Cat Link (LINK_TREE), 600 beside the real one: every switch, every file failing, deaths at any step
node tools/link_life_check.js [--n=500] [--seed=1000] [--one=SEED -v]     # two processes, random starts, kills, freezes, sleeps, presses, lies in /dev/shm
node tools/planted_check.js [--only=words]    # a pipe, links, folders, /dev/zero, 50 MB at every name in the open folders, before the start and while running
node tools/said_check.js         # a plain file with a wrong word: dated ahead or behind, numbers nobody can draw, 5,000 names beside a real claim on the HUD
```

**The app's own files** (`apps/cat_link/`, `main.js` names each): `grant.js` its half of the bargain, `neighbour.js` which Cat Clusters stands beside it, `adopt.js` what is handed over, into its places, `values_in.js`, `wishes.js`, `standing.js`,
`turn.js`, `cams_out.js` and `memory.js` the cameras, `diary.js` what the page says of the trips, `facts.js` what is so, `lines.js` what is said of it, `words.js`, `pictures.js`, `page.js`. The recorder, the store, the uploader, the cameras and the courier are the 27 files of
`shared/` that its `app.json` lists. It draws nothing on the cluster or the HUD and sends nothing on the diagnostic link: `tools/cat_link_names_check.js` stops the build of a Cat Link that could (`kit/tools/build.py` runs `tools/<app>_names_check.js` of any app that has one). It reads the code and does not run it: it guards against a mistake, not against a name that is made while the app runs.

- **It holds a role only when that lies on its flash.** `granted.json` first, then `holds`; refused, it takes nothing, says `trouble: 'flash'`, its page says that the trips are not recorded for want of room, and Cat Clusters goes on or records again. It asks anew once a write went through (every 5 s, then up to a minute apart). What is handed over is marked done (`handed.json` `done`) only when each part of it was read back from its place (`adopt.js` `kept()`), so a death between two writes takes nothing from him: the next start puts the rest in place.
- **One function says what is so** (`facts.js`): who records and who warns (`by`, `recs`), what is wrong (`prob`, `ill`, `key`, `flash`), what is lost. `lines.js` and every card and picture read that and nothing else, so no two of them can disagree. `cat_link_page_check.js` `everything` sets every kept state, word and time at random and asks a judge of its own about each sentence.
- **What is lost is said, each reason for itself.** The ledger of `rec_store.js` (`stats().lost`) counts it; `diary.js` keeps only the day of the first. The first line says it until «Понятно» (`recorder.clearLost()`; a flash that refuses that leaves the line), the row «Поездки» until then too, and before it happens, from 80 % of the store's limit on, how much room is left. Trips that the server has refused lie in the car and are said too.
- **Cat Clusters' word is taken, not guessed**: `why`, `shadow`, `waiting`, `erased`, `set`, `ok` and `hand` of its `state.json`. A press «Взять» is over when `hand` is a larger number, or the same with `ok: false`.
- Two choices written down: after a restart of the head unit with a silent Cat Clusters it begins to record by its own flash after 10 s (rule 2); beside a Cat Clusters put back to 0.45 it records nothing, and its page says how to mend it.

```sh
node tools/cat_link_check.js [--fast] [--only=room] [--mutants]     # beside the whole Cat Clusters: two processes on one made-up clock (tools/lib/cat_link_bench.js, cat_link_world.js)
node tools/cat_link_cams_check.js [--fast] [--mutants]              # the cameras of both on one drive
node tools/cat_link_page_check.js [--png=DIR] [--mutants]           # the page in every state (tools/lib/cat_link_states.js, cat_link_stand.js), both languages, controller and finger
node tools/cat_link_life_check.js [--n=60] [--seed=1]               # random lives: kills, hangs, sleeps, restarts, presses, a small flash and a full one; a ledger of every row, kept outside the app
RECV_ROOT=<tree> node tools/cat_link_server_check.js                # both apps on the real receiver
node tools/cat_link_names_check.js [--list]                         # what may never be in the package; --list: the files of shared/ for mgu-repo.json
```

**Files where every app can write** (`/dev/shm`): only through `kit/runtime/plain_file.js` (`shared/plain_file.js` for the files of `shared/`), never `fs.readFile` or `fs.writeFile`. A pipe planted at such a name would stop the main
thread for ever, a link there would send our bytes elsewhere. What can't be written is left out, counted, said once in the log and written at the next turn. A new name there gets a part in `tools/planted_check.js`.
It covers what stands **at the name**, not the folder: an app that made `bimmer-lab` or `mgu-hud` before us owns it, and can put a link in the folder's place between our look and our open. Then one write of ours goes to a folder of its choice,
under our fixed names only (`cluster.json`, `hud.json`, `<id>.standing`). Closing that needs `/proc/self/fd` at every turn of the HUD: left open on purpose.
**Two clocks.** `Date.now()` is the head unit's wall clock, and GPS sets it while the app runs. It is for what is written down, shown as the time of day or compared with a file's time. An age, a wait or a pace inside the app is measured by `Steady.now()` (`kit/runtime/steady.js`; `shared/steady.js` for the files of `shared/`): the same number while nobody sets the clock, never back, a sleep counted. `tools/clock_check.js` drives the whole app with the clock set by 3 s, 1 h and 1 day both ways.
**The time of another app's file** is taken two-sided: fresh is a difference to now under the limit, before or after. A file from the future is a clock set back since, and one-sided it would be fresh for as long as that date lies ahead.
**A number or a text in it** is held to what its app can mean and we can draw (`shift_score.js` `shareOf`, `screen.js` `timeOf`, `cams_remote.js`); else the file, or that claim, counts as not there.
Known and left: `given.json` on the flash is read plainly, so a pipe at that very name would stop the start. Only a program of our own user can make one.

## The ceiling (0.46.0)

Cat Clusters does not grow. `tools/ceiling.json` has the number of its views, of its settings with a row, and the bytes of its package unpacked; `kit/tools/build.py` runs `tools/ceiling_check.js` on what it is about to pack
and stops when one of them is over (the Store's build on the car has no `tools/` and skips it); a build that stops leaves no package of its version from an earlier one. A view counts from whichever file it comes: the check makes the page and asks
what it has registered (`Page.VIEWS`). The bytes are our own files only, without BMW's SDK, of the default build; `--language ru` is held to the views and settings.

How the number of bytes is changed:
1. build `cat_clusters`; the line `ceiling:` says its size. Write it with the version into `"set"`, and the size rounded up to the next 20,000 into `"bytes"`.
2. In the same commit as the growth, with the reason in its message. A fix of a text fits without it; a new view, setting or part does not, and the first answer is to take something out.
3. `node tools/ceiling_check.js --self` checks the check and that the numbers go together.

## «Карта»: Maps on cluster's map (0.32.0)

Maps on cluster (waze-on-cluster) is GPL and a program of its own; since 0.38 app.json `requires` it, so the Store installs it
along (it is still built from its own repository, not from this one). Nothing of `idrive-apps/apps/robertn_waze_cluster` or
`idrive-apps/native/waze-on-cluster` (code, comments, texts, translations, README) comes into this repo. Only the
facts of its protocol do, in our own words: [CONTROL.md](CONTROL.md) is the protocol as we use it (the paths and
their owners, every line we send, byte for byte, what we never send, the pair rule, the one owner of `ctl.sock`,
`carplay-restart`, the `hud_extras.json` schema planned for 0.33). A change Maps on cluster itself needs is made in
its fork.

- `shared/woc_ctl.js` (WocCtl): the sockets (`ctl.sock` only while the view «Карта» is on top and the screen is seen;
  `patch.sock` while «Карта» or «Карта › Ещё» is; a peek from the main screen at most once in 5 min), the activation
  marker with the boot id, the rules for each button (`can(kind)`: the contract's table, plain functions map_check
  calls too; 0.38: `show()` sends nothing while the status does not say both displays), the car's speed for «parked» (Vehicle2 through the hub, every second while a view is seen) and the
  exact bytes. Made once in `apps/cat_clusters/main.js` after the engines (a module that fails to load leaves
  `woc` null; the card then says it has no link), handed to the page as `opts.woc`, closed at the exit.
- `shared/page_map.js`: the main screen's card and the views `map` and `mapMore`, and (0.38) `clusterMap(p)`, whether the phone's
  map is on for the cluster, true, false or null for not known (`page.js` names the cluster's "off" by it); `shared/page.js` loads it with care
  (the 0.31 «Карта в теме» row stays when it does not load) and tells it the screen is seen (`ctx.ui.onVisible`) and
  that a view is shown again (the `resume` hook). The words are in `shared/page_text.js` (`hudWhy`, `restartCode`,
  `mapWhy`, `mirrorWhy`).
- `shared/waze.js` stays the one reader of `status.json`; its `_mapOf` keeps the map's own fields for both. The render
  writes that file only when its line changes, so a steady line counts while the file is there (the render's runtime
  folder goes with its service) and only a `showing` line goes stale after 10 s; while `ctl.sock` is ours, its last
  line is the render's status (woc_ctl.js `W()`).

```sh
node tools/map_check.js                      # sockets, timers, bytes, the rules state by state, the restart's steps
MAPS_APP_DIR=<idrive-apps>/apps/robertn_waze_cluster node tools/map_check.js   # plus the licence step (no shared phrase, RU or EN)
node bench/fake-waze.js <dir> --patch --state patched   # a stand-in render and patchd for the bench (bench/README.md)
```

## The run timer and the signal probe (0.31.0)

Both are made once for the process in `apps/cat_clusters/main.js` `startEngines`, in the engines' synchronous pass, so
their fields join the one subscription per interface (`shared/signal_hub.js`); a module that fails to load or start is
left out and never stops the engines.

- `shared/runs.js` (Runs): 0-100 and 80-120 on the car's own speed samples, stamped by `process.hrtime` as they
  arrive. The rules it shares with the receiver are `shared/rec_format.js` `RUN` (frozen); the car's own constants are
  at its top. Both engines get it as `ctx.runs` (the Drag theme's tokens, `{{runCard}}`, the warnings box's own note
  through `bmw_alerts.js` `own`, the HUD's `"showWhen": "runCard"` / `"!runCard"` and `"runTone"`); main.js gives it
  `conditions` (the cluster engine's drive mode, program, gear, outside and oil temperature) and hands every finished
  run to the trip recorder (`recorder.addRun` -> the segment's `meta.runs`). Its bests are `data/runs.json`. The
  receiver runs the same file (`server/lib/report_calc.js`: the trip report times older apps' rows with it, the image
  copies it): keep its requires to Node's core modules and `./rec_format.js` (`receiver_check` §15 loads the image's
  files alone).
- `shared/sig_probe.js` (SigProbe) with `shared/lazy_watch.js` (LazyWatch): a field is watched only when
  `hub.loadConfig(iface)` has it. The new `_optional` interfaces (Light, VehicleStabilizationManagement) are watched
  15 s after `start()` and after every watch the hub began has settled, with the breaker `data/.sig-newwatch` (the app
  version) written before they are queued and removed once they settle, or when the app ends in the ordinary way
  (exit code 0) within 10 s of it: an init that never ends is left out on the
  next starts until the page's «Проверить снова» or another version; a breaker that cannot be written keeps them out
  of that start too. The engines hand it their drives (`hud.js`
  `_trip` -> `onDrive`); the page's developer details show `rows()` in the «Сигналы» tab. Its log lines start with
  `sig ` (the list and the limits in its header: a few lines per field, 64 KB of event lines a process, 800 bytes a
  minute).

```sh
node tools/runs_check.js         # the timer on synthetic drives (rates, bursts, silences, the dead zone, lost first
                                 # samples, sleeps, the wall clock moved)
node tools/sig_check.js          # every sig line and limit, the lazy group and its breaker; I3 / I6: main.js itself
                                 # with both engines, the timer and the probe on a 23-minute test drive
node kit/tools/test_settings.js  # the kit's settings store: torn, empty and missing files, a full disk, the write order and the tries again
```

## Layouts

The layouts are `apps/cat_clusters/<target>/layouts/<name>.json` (`schemaVersion: 2`): `panel/` for the cluster, `hud/` for the HUD. The two folders may hold layouts of the same name (track, sport, ...); each engine reads only its own. Widget types, tokens and options are documented in the header of `shared/hud.js`. `shared/layouts.js` checks every layout and refuses a bad one with the reason, which also shows on the app's status row.

- **HUD (800x480):** `text`, `scale`, `stripe`, `shiftbar`, `arc`, `revbar`, `lights`, `badge`. Colours are theme roles (`fg`, `dim`, `arc`), so a layout works in every theme.
- **HUD sizes (0.25.0, `docs/F_SERIES_HUD.md`):** the HUD layouts are drawn for 800x480 (G-series cars); cluster-render's hello says the HUD's real size, and an F-series car with the HUD Mid 1.5 (the F40) has 480x240. For that size each layout has a hand-made `hud/layouts/<name>@480x240.json` in its own pixels, with `"size": [480, 240]` and `"k"` (the shaders' own px lengths times k, 0.6) and fonts from the 480x240 set (`hud_fit.js` `PALETTE['480x240']`: `label@15`, `mid@20`, `mid@24`, `big@26`, `big@30`, `hero@44`, `hero@56`, `d7_mid@20`, `d7_hero@48`, `np_title@18`, `np_small@16`; a font name `<base>@<px>` is that font at px, baked or derived by `hud_text.js`). A layout without one is fitted from 800x480 by `shared/hud_fit.js` (one scale, fonts never under 11 px digits) and logged as "not adapted". The rules a 480x240 layout keeps (inside the estimated window less 6 px, 6 px from BMW's gear letter, sign, bar and speed, no image widgets over each other, palette fonts, 8 layers a connection) are checked by `node tools/hud_fit_check.js`; the geometry is `shared/visible.js` `hudGeometry`. `"navHide": true` empties a text under the nav while it shows a turn, and hides an effect layer (a gauge) there; a nav with `"nearOnly": true` (the 480x240 layouts where it lies over other parts) shows a turn only near one (under 1 km, or lanes), so that is the only time they hide.
- **`atext` (both):** text drawn by the GPU: an effect layer that reads a glyph atlas of the font, uploaded once per connection as an R8 asset (one byte a pixel, not a layer, shared by every `atext` on that font). A value change is one uniform message of glyph codes, no pixels. Equal cells across the widget (`cells`, up to 32; the glyphs keep their shape at `w` = cells x the font's widest advance + 2 and `h` = its cell height, which the log states), `align` left, right or center, only the characters the font has. The calibration grids carry one as a probe (0.7.3 / 0.5.3), and the car drew it on both the cluster and the HUD (Nov 6 2026), so the plan is to move every readout onto this path (see `research/findings.md`, "Cost levers").
- **Cluster (1920x720):** the same types, plus `fill` (a solid colour with a see-through `hole` cut while a setting is on) and `box` (a framed readout with a header strip). A cluster layout names its own `"theme"`.
- **The big drawings in parts (0.45.1, `shared/fx_parts.js`):** `mview`, `vdash`, `sdash`, `mdash`, `rim` and `deco` were one shader each over the whole panel. The Map theme's restarted a car's cluster twice; what in it did that is not known. Now `parts(w, look)` makes several small effect layers of such a widget: a ground (black, the map's window, the lines that never move) and over it only what moves, each as large as it has to be, the shape written into the shader's text, the right side the same shader as the left one (`u_side` / `u_mirror`). To `hud.js` and `glide.js` it stays one widget: `x.c` is then a `Layers`, which passes a uniform to the parts that declare it (`as`: under another name there), `x.parts` the refs. Such a widget takes that many of its connection's 8 layers, so its layout puts texts on other connections (`conn`). The line no built-in theme may cross, and where each figure comes from, is in the header of `tools/shader_budget.js`; a theme that has to cross it goes on `ON_TRIAL` there.
- **A drive mode's colours (0.45.1):** `_relook` no longer recolours everything in one go: a tick takes `RELOOK_FX` effect widgets, then `RELOOK_PX` bytes of pictures, and an effect is told only what differs from what it has (`onlyNew`). A check that looks right after `_driveMode` calls `_relookStep()` until `relookQ` is null, or lets the clock run.
- **Sport theme:** `sdash` draws the whole theme (brackets, fills, the map cut-out or a black middle, fuel and oil bars, bottom strip). Text `near: ["speed" | "rpm", i]` lights up the scale label nearest the value.
- **GT3 theme:** `boxes` draws the background, the map cut-out and every framed box in one shader (array uniforms, up to 12 boxes); the labels are text widgets on top.
- **M theme pieces:** `mdash` (the whole backdrop: cards, side gauges and the four setup bars, nothing uploaded), `mtach` (the bowed glass rev blade with its red marker), `icon` (line icons drawn in `shared/icons.js`), and text `color2` (a chrome fade).
- **Layout generators:** the GT3, Sport and M layouts are edited as JSON (the scripts they were first drawn with are not in the repository). Track is written by `design/make_track.py`, in this repository (`python3 design/make_track.py` writes `apps/cat_clusters/panel/layouts/track.json`, `--check` says whether the file is what it makes; `--stock --out F` the version for bimmer-lab's engine, without this repo's tokens; it reads upstream's Track with `git show upstream/main:...`); edit the script, not the JSON. `tools/gball_check.js` B9/B9b and `tools/nav_check.js` check that the script says what track.json does. The Map theme (0.39.0) is written the same way by `design/make_bigmap.py` (no arguments writes `bigmap.json`, `--check`, `--out F`): the line round the map, the numbers on it and the map's window are worked out there; `tools/nav_check.js` checks it. BMW + map (0.41.0) by `design/make_stockmap.py` (the same arguments): the outline the map is cut out along, up to the edge of BMW's glow, and the band along it in which the map lies under BMW's numbers, both worked out against the places of those numbers and that glow, which are written there; it refuses a black gap at the glow, a map on the glow or on the road sign's digits, and a number that reads worse than 3 : 1 on a white map or 4.5 : 1 on a dark one. `tools/stock_map_check.js` checks it.
- **The theme BMW + map (0.41.0, `shared/stock_map.js`):** the only theme that leaves BMW's dials to BMW. hud.js has hooks only; everything about when the map may be there is in `StockMap.sync()`, one place. The rules: nothing of ours without a cluster-render that says `host_contour` 2; our own layer drawn first, then the host, shut (one hole over all of it), open once the map is in it; the end the other way round. It has no layer at all while there is no map or no speed (`may()`: the layout's name is `off` then), because an empty display of ours is enough for BMW to hide its media block. No signal says whether the phone's map is light or dark, so the sun decides (`_byDay()`), and either kind of words reads on either map. With the sun up they are dark with a light halo (the layout's `day`), not seen on a white map. By night, and while the time is not known, they are white with a dark halo, and a thin veil lies on the map round them (`shades` and `shade`, `_shades()`, the `contour` shader), with no edge, as large as the words shown now; both have the colour of a map by night, never black. At sunset the words are painted anew where they are: no layer is made again. The check measures the contrast on the pixels that are sent. **The band** (`under`, `cover` by day and by night, `light` of the widget; `contour_under`, `_cover`, `_light` of the host): our picture always lies over BMW's, so along the outline the map keeps its colour but covers only a part of what BMW draws, and is dimmed so far that white numbers read on a white map. How the cluster lays our picture on its own is not known (our colour added, or multiplied by its alpha once more), so every number was chosen for both, and the bench draws both (`?kombi=straight`). By day the band is narrow and covers more, or the rim of a white map would look smoky in the second way; at night it covers less, so BMW's numbers stay white: the same host is sent again at sunset, the map does not blink. Our own layer is thinned in the band as the map is, or its veil and the night's black would dim BMW's numbers, and it has nothing to draw while the map is not there. `clear` is the second shape, of the setting's "up to the numbers". **The outline (0.44.0)** is measured beside a grid of the panel's pixels photographed on a car, no more by the dial's line; `design/make_stockmap.py` refuses one that leaves a gap at the glow or covers it, and `stock_map_check.js` holds it to points and numbers measured apart from the script's. **BMW's own map** lies under ours whenever the cluster shows it, with an arrow at the place of the phone's, and the band lets it through as it lets the numbers through. So the band is kept away from the middle of the bottom, where BMW has no number: the outline goes on below the end of the map, out of sight, and a hole ends the map. A band moved or widened has to pass that rule in both the script and the check. **The holes** (`_cuts()`): `foot`, always, the map's end at the bottom, which goes up and down with `stockEdge` (the shape `clear` has none and ends by itself); `plate` while BMW shows a message. The host has one softness for all its holes, `holeFeather`: a long one is a black slab over the message. That is why there is no softer place for a car's lettering at the top: it needs 80 px (a box with a short edge is a black one by day), and the letters read 3.6 : 1 or better without it. `foot` is optional: a user's layout made of the older theme has none and is drawn as it was. **Smooth** (`stockSmooth`): `contour_filter` 1 in the host, only to a service whose hello says `host_filter` 1 (the client takes it out for any other); the switch sends the same host again, nothing is made anew.
- **A speed camera on BMW + map (0.42.0, `shared/cam_block.js`):** two layers, `camglow` (effect: the veil that makes the phone's street names pale under the words, the bar, the red halo) and `camblock` (image: the sign and the words), at the places in `CAM` of `design/make_stockmap.py`. It decides nothing: what there is, its tone, its rounding and its words are the note's of `cams_show.js` and its member `block`, so a new kind of camera is added there. `opacity` is the fade's, `visible` stays `stock_map.js`'s. A text with `"camTone": true` (the speed) takes the note's colour. The colours in `TONES` are the measured ones (`cams_map_check.js` part 4: 3 : 1 for the digits and the bar, 4.5 : 1 for the words, on white and dark maps, laid both ways); lighter ones by day or darker ones by night fail there. The veil has the colour of a phone's map at that hour, white by day too (`shade` of `camglow`): more of it is a plate on a map that is dark by day, less of it lets the names run into the words (part 4 measures that as well). Everything there is measured by `glowAt()`, a second hand of the shader; the shader's sum is pinned beside it (part 7), so a change of the one without the other is seen. Units are Latin in either language on this theme. Its digits are a baked font, `k_cam` (`tools/bake_fonts.py`).
- **Map theme (0.39.0, drawn anew in 0.45.0):** `rim` with `"look": "map"` draws (`fx_parts.js` `rimmap`) the line round the map, both scales with their glow, band and pointers, the two small gauges and the lines under the speed and the gear; `"line"` is the left half's corners, the right half is its mirror, and the map runs under everything right up to it. `foot`: how far from the middle the line begins at the bottom; `glow`: how far in its light goes; `reach`: how far in the pointers go, out behind the widest number; `rule` and `progress`: the two lines, the second one the song's. The line's width, the band and the glow's strength are the theme's `rimPx`, `rimBand`, `rimGlow`. There is no dark ground: a text on the map has a `shadow` (`r`, `a`, `rgb`), larger under larger figures, so that the middle of a 0 is dark on a white map too. `melt` and `shades` (at most 6 grounds, with `hug` as wide as their texts) belong to an own dashboard's `rim`, which keeps the look of 0.39. `"mapStrict": true`: the window opens only on the map itself (`shared/waze.js` `strict()`, no 8 s grace), since BMW's own dials would show through one so large. cluster-render refusing the ring makes another theme show (`hud.js` `VITAL`). The widget `limit` is the camera's sign; with one in a layout a camera under its limit is in the warnings box for 6 s only (`_boxNote`). The map's window (`hole`, `holePart`) is 1088x372 of the phone's 1088x480 picture enlarged 1.61 times: no more pixels come from the phone.
- **Pointers and running bars:** `shared/glide.js`. `rim`, `sdash`, `mview`, `mtach`, `ribbon`, `revbar` and `arc` give it the value they should show (`hud.js` `_pointers`), at each sample of the speed or the revs and at each tick; it sends cluster-render one `animate` of the uniform per new value (at most one in 30 ms), a straight run of 45 to 100 ms from where the pointer stands, in place of the last one. Never ahead of the value, so nothing swings back and a steady value sends nothing. A value that is not there, a first one and a layer just made show at once. It needs a cluster-render that says `curves` 1 in its hello (0.8.5; an older one makes every animation of the scene again at each replacement); with an older one, or after a refused `animate`, the same way goes out as uniforms every 33 ms. A new widget with a moving pointer: a line in `_pointers` and its type in `Glide.TYPES`. `tools/smooth_check.js` measures it.
- **Calibration:** `grid` (lines every `step` px, brighter every `major` steps) and `gridlabels` (x/y labels every `step` px). Each app ships a `grid.json` layout.
- **The test over BMW's dials (0.39.0):** `panel/layouts/bmwdials.json`, put up by `shared/calibration.js` `DialsTest` (`hud.dials.start()`, `.stop(why)`), never by a setting: it stands in for the theme only while the page's tab «Калибровка» is open, the car is parked and heard (a speed or revs sample no older than 5 s), its revs under 2500, no warning of BMW is up, cluster-render is there and 5 minutes are not over. Its widget `probe` is a coloured rectangle with a slope in its alpha (`ends`, `edge`) and, in `look`, the custom blend factors of a mask layer; the layout's `"cutouts"` are cluster-render's cut-outs, opened for a calibration only and closed whenever its layers go (a forgotten one would cut the next theme too). `"toggle": "canMask"` / `"canCut"`: what the service's hello says it takes (`render_state`, `cutout`). `node tools/fallback_check.js` part 11 checks what is sent and every way it ends. What it is for: BMW's dials seen through our layers need a layer that lowers the alpha under it, or a cut-out. The cut-outs were seen on another model's cluster by their author, the masks nowhere yet; until a photo of the F40 answers it, both are a guess.
- **A layout that can't be drawn (0.38.0):** a layout that throws while it is loaded, checked, fitted, built or painted for the first time is taken down whole (its layers, atlases, the map's window) and another is drawn in its place: the last built-in one that drew in this run, else the setting's default, else `minimal`, each tried once (`shared/hud.js` `_standIns`, `_tryBuild`, `_layoutBroke`). `hud.fallback` is then `{ from, to, why }`, for the main screen, «О приложении» and the status line; nothing the driver chose changes. The broken one is tried again only when a theme is picked, a file in `data/<target>/layouts/` changes or the HUD says another size, never by a timer. None of the three works, or it was a calibration picture: nothing of ours is drawn and `hud.problem` says why. `node tools/fallback_check.js` breaks a layout at each of these stages on the real engines (a stand-in cluster-render, virtual time, no files of the repo touched) and looks at what is up, what is left behind and what the log says; run it after any change to `_rebuildInner`, `_build` or a widget's make or paint.
- **Off:** the layout name `off` draws nothing and releases the screen. On the cluster it is a look of its own since 0.38 («BMW с картой» while the phone's map is on for the cluster, else «Штатные приборы BMW»): BMW's own cluster shows and the engine puts the phone's map into its middle. With `byMode` on, the `inComfort` / `inSport` / `inEco` settings pick the layout from the car's drive mode (FES `statusFESVehicleDynamicSwitchHMI`). Each engine has its own set, stored with a prefix in the app's one settings file: `c_byMode`, `c_inSport`, ... for the cluster, `h_byMode`, `h_inSport`, ... for the HUD (`shared/settings_view.js`).
- **Colours by drive mode (0.45.0):** a theme's table (`shared/hud_themes.js`) may carry `modes: { comfort?, sport, sportplus, eco }`, roles laid over its own; `MODE` has the three colours. `comfort` is for a theme whose own colour is a mode's (M, M view and Vector red, Dyno blue): COMFORT and ADAPTIVE take it, and its own colours stand only until the car says a mode. BMW + map and Ribbon's holiday editions have no `modes`: they look the same in every mode. `hud.js` `_modeLook()` says which one is on (`c_modeLook` off, COMFORT, ADAPTIVE, a mode not said: the theme's own), `_themeSet()` puts the table together, and `_relook()` gives the layers that are up their new colours: no rebuild, so no dark moment. A colour of a mode is for frames, bars, needles and glow, never for a value's own warning.
- **The themes' words (0.45.0):** a layout is written in English; on a page in Russian the engine says its words by `shared/hud_words.js` just before it draws them (`_update`, type `text`): the layout's literal words, the readout slots' heads, the map's head, the warm-up line, the shift grades. A new word in a layout or a new sensor needs its row in `RU` there: `node tools/words_check.js` names the ones left in English, cut by their box or lying on another text (`--list` prints all). A layout of the data folder and an own dashboard keep their author's words.
- **A readout that never comes (0.45.0):** `slots[].else` in a layout names the sensor that takes the slot when its `default` has not come once in 25 s with the engine running (`hud.js` `_neverCame`); the first value puts the default back for the rest of the run, a demo drive's values do not count, and a sensor the driver picked stays, value or not. A slot that shows the fuel or the range is amber in the last eighth of the tank by itself; any other text or icon with `"fuelLow": 0.125`.
- **Effect shaders:** cluster-render's `v_uv` has (0,0) at the top-left. The bench draws the same way.
- **Layer packing:** cluster-render before 0.4.2 allowed 8 layers per client connection (32 across all clients, `CompositorLimits` in its source; confirmed on the car: Nov 5 2026 one connection drew 8, Nov 6 2026 the grid's L1..L16 probe drew all sixteen over three connections on both the cluster and the HUD). Since 0.4.2 it allows 64 per connection and 96 across all clients, shared by both engines and every other app; the engine still keeps to the old budget, so it packs every image widget (text, scale, icon, ...) into a few image "sheets" (one layer each, grouped by class and z, split where widgets overlap or a sheet would grow past a quarter of the target) and keeps effects one layer each; it aims for 8 layers per layout and warns in the log when a layout needs more. Put effect widgets first in a layout's file order and text after, so the text lands in as few sheets as possible. `"own": true` keeps an image widget on its own layer (the calibration probes). The limit is per connection, so `"conn": 1..3` on a widget puts its layer (or its sheet) on a second, third or fourth connection to cluster-render, each with its own 8 layers in the engine's budget; DukeAPenguin's idrive7-EVAHUD saw 28 layers shown over four sockets on his car, and the calibration grids probe it here. The service also has 16 MiB of pixel memory for every app's images together and counts each image twice, so an image layer costs w*h*8 bytes and the layout is refused past that ("the service's pixel memory is full"). The status row shows the layer count, the connections and the pixel memory; the rebuild log line says how many sheets, how many bytes the whole-sheet writes cost and the pixel memory. Text and badge widgets send only the rectangle around the pixels that changed since their last paint.
- **Any widget:** `toggle: "setting"` shows it only while that setting is on, and `"!setting"` only while it's off. `"setting=value"` shows it only while a choice setting has that value. `themes: [...]` limits it to certain themes.

**Visibility check.** Not every pixel of a target reaches the driver's eye: on the cluster the hood hides the top corners (down to y 273 at the left edge and y 240 at the right, nothing at the center), BMW paints a solid black gear box over us at x 1406-1597 y 342-419 and its seat-belt light at x 587-626 y 663-700; on the HUD only x 120, y 100, 485x278 of the 800x480 target shows through the windshield (it moves with eye position; on the F40's 480x240 HUD an estimated x 22, y 54, 424x145 with BMW's gear letter, speed-limit sign, bar and speed drawn over it, `hudGeometry`, until a calibration photo). These numbers were measured from car photos on Nov 5 2026 (`design/photos/calibration-2026-11-05.json`, pictures next to it) and live in `shared/visible.js`. `layouts.js` runs its `check()` after validating a layout and logs one warning per widget that is under the hood, under the box or light, or outside the HUD window; it never refuses a layout for this. The bench draws the same geometry as its "car view" and flags the layers (see `bench/README.md`).

To try an edited layout on the car without reinstalling:

```sh
./scripts/deploy.sh root@<car-ip-or-hostname> gt3.json                    # the cluster (TARGET=panel, the default)
TARGET=hud ./scripts/deploy.sh root@<car-ip-or-hostname> my-layout.json   # the HUD
```

The file lands in the engine's `data/<target>/layouts/` on the car, overrides that engine's built-in layout of the same name, and the running engine reloads it by itself.

## Fonts

Barlow and the other faces in `tools/fonts-src/`, pre-baked into alpha atlases by `tools/bake_fonts.py` (the car never rasterizes fonts). Each target has its own set, written to `apps/cat_clusters/<target>/fonts/`. Re-bake after changing sizes or characters:

```sh
uv run --no-project --with pillow python tools/bake_fonts.py [panel] [hud] [hud@480x240]    # no argument: all three
```

`--only ru_title,np_title@18` re-bakes only the fonts named (of the targets given, else of all): another Pillow build can move a pixel of the rest, so re-bake only what changed. The song fonts (0.30.0) carry the region's letters: Serbian Latin in every one, Serbian Cyrillic in the Roboto ones, and the rest of Latin-1, Latin Extended-A and Ș ș Ț ț only where the face really has the glyph and its ink fits the cell; `shared/hud_text.js` folds a letter a font lacks to one it has (`fold()`: Ł to L, Đ to D, Љ to Lj, then the other case, then `?`), never to nothing or a space.

`hud@480x240` bakes the F-series HUD's font set (`shared/hud_fit.js` `PALETTE['480x240']`, read with node) from the HUD fonts' specs into `hud/fonts/<base>@<px>.json`; a name whose px is its base's own size is the base itself. Its pictures: `tools/previews.py hud@480x240 <bench port>` (the bench's HUD at 480x240) writes `hud/previews/<name>@480x240.json`, which the page shows on a 480x240 HUD.

The picture of «BMW с картой» (0.38) can't be shot, since we draw nothing then: `tools/previews.py drawn` draws it (two dials with a map between them, our own sketch, no BMW artwork) and writes `panel/previews/bmw_map.json`; no bench and no browser needed:

```sh
uv run -q --with pillow python -I tools/previews.py drawn
```

The Map theme's picture (0.39.0) is shot like the others, with the map up: the bench page's `?phone=night` (`day`) draws a made-up street map in the phone's picture instead of the plain stand-in (`bench/page.html` `streetFrame`; no real streets), and its colours are kept in steps of 16, which makes the file a quarter of the size.

## The app Faults (`apps/cat_faults`)

An app of its own because it writes to the car: Cat Clusters keeps the kit's read-only diagnostics (`kit/runtime/readonly-diag.js`) as they are.
`main.js` says which file does what. What must stay so:

- **`clear.js` is the only file that can send a clear.** It runs only on a token that it gives itself after two seconds of holding and the finger's "up" (`hold.js`), once, and it asks the gate (standing, ignition on,
  engine off, a read not older than 5 minutes, that read saved, the page open) again before every request, and looks at the answers and their ages once more with nothing between that and the transport's call (`uds.js` `_attempt()`: no log line, no await). The read must have been taken wholly with the ignition on, and the car seen in no other
  way since (`car_state.js` `mark()`): else units that slept during it would be cleared unread.
- **Time is held only in steps that were drawn** (`hold.js` `step()`): the difference of two clocks is not a finger on the button. And a finger that stays is no yes: an "up" that was lost looks the same.
- **`10 01` goes to every unit that `10 03` went to**, also after a refusal (it may have been said to another tester) and also when the sleep guard is on: it is the one request that the guard lets through.
- **A list or a result speaks in the present only while it is known** (`model.js` `_age()`; the words `…Then` in `text.js`).
- **The start of a clear is on the disk before its first request** (`history.js` `begin()`), and the end takes its place.
- **`link.js` sends reads only**, by a list of the bytes allowed. `clear.js` has a list of its own. Neither builds a request from anything that came from outside.
- **Nothing that comes in reaches the clear.** `handoff.js` gives the page texts, and knows neither the reader nor the clear.
- **A unit that did not answer is never counted as clean**, also not one that was never heard (`link.js` `VITAL`: airbags, engine, brakes, steering; `meaning.js` `heard()`), nor one that this car had long ago: time alone does not make the app forget a unit (`history.js` `MISSES`). Nothing is called cleared that the read afterwards did not show.
- **The way to the server** goes through Cat Clusters: `/dev/shm/cat-faults/out.json` there, `/dev/shm/cat-clusters-faults/in.json` back (`/dev/shm/cat-clusters-faults-2/` while the first folder is one that a dead Cat Link has left: Faults reads the one written last, by `n`, a number in it from the head unit's steady clock). `shared/faults_job.js` is a `low` job on the
  recorder's link. Each side takes the other's file for a stranger's.
- **Cat Clusters keeps off the link while Faults works** (Cat Clusters 0.46.0, `shared/diag_quiet.js`; nothing in Faults knows of it). The car's one diagnostic transport takes one request at a time and turns the next one away. While the car stands with the engine off (both known, both exactly 0) and the lever in P or not known (elsewhere it is a Start-Stop halt), Cat Clusters
  sends nothing for 6 minutes after a change of `pack.json` (the page opened) or `out.json` (a full read), nor for 40 s after an answer to 19, 14 or 10, which only another tester can have asked for. It looks at the files' times and never opens them. `hud.js` asks at each tick, the kit's link again before every
  attempt, retries too (`hold` of `readonly-diag.js`); a request held back is "not sent", not a unit's silence. With the engine running nothing changes. So a new writer of either file, or a new name for one, has to be told to `diag_quiet.js` as well.
- **An entry without words says why** (0.2.0): `in.json` has `link` (how it stands with the list) and `none` (each code's reason), `handoff.js` `why()` makes one of them out of both, `text.js` has a line and an advice for every one. A list with a code whose words may still come is asked about again.
- **A title is not a cause.** Our own table's words (`fault_table.js`) are the sentence itself. Of a code with BMW's title only, the page says what is certain (which unit, now or before), then BMW's title as BMW's words, then that the title does not name the cause. Nothing is made up between the two.
- **That it can wait is said only where our table has judged the code** (`meaning.js` `careOf()`): anything else that is there now is «Покажи мастеру», and «скорее» when it is the airbags, the brakes, the steering, or the unit asks for a warning lamp (status bit 7), which the first page says too.
- **What all the cards would say alike stands once above them** (`page.js` `once()`): the advice, the reason why there are no words.
- **Units that lost contact with each other** (three entries or more, `meaning.js` `lostContact()`) that are not there now are one closed row: a restarted cluster leaves many. Only our own table's line or BMW's own title of that very code makes an entry one of them, never the digits of the code: among BMW's titles not half of the codes that look like it are. Whatever is there now stands on the first page, always (`page.js` `sorted()`).
- **The private pack** (`shared/faults_pack.js`, server/CARDATA.md «The private pack»; off unless the owner's server says so): `pack.bin` beside `in.json` until the app has it, `/dev/shm/cat-faults/pack.json` says which one it has, `pack: null` in `in.json` throws it away. The app checks its sum at every start; a spoiled one goes, and is brought again. BMW's words in a file of the owner's car: never in a package, a test, a picture or a log.
- `fault_table.js` is a copy of `server/lib/fault_table.js`, byte for byte (the check compares them). No text out of BMW's fault data in the app, a test or a picture.
- **`"localeRows": "used"`** in its `app.json` (kit/tools/build.py, bimmer-lab addition): of the kit's catalogs, which are upstream's and hold the words of all its apps, the package takes only the rows whose
  English stands in this app's spec or code. Cat Clusters carries them whole.

```sh
node tools/faults_clear_check.js              # every condition of the gate, the bytes sent, who can reach the clear
node tools/faults_app_check.js --png DIR      # the app's own main.js on a made-up car (tools/lib/fake_car.js), every page in two languages
node tools/faults_job_check.js                # the hand-off, both sides, over a real TLS connection; the private pack
node tools/diag_quiet_check.js                # Cat Clusters' readouts beside a read and a clear of Faults on one transport: not one request between (ROOT=<tree>: of another tree)
node tools/faults_e2e_check.js                # the app, the hand-off, the uploader, a real receiver, what the phone gets (Receiver 0.46.0; --receiver TREE for another tree's)
python3 tools/icons/cat_faults_icon.py        # draws the icon
```

## Adding an app

1. Make `apps/<id>/` with an `app.json` (id, title, version, signals, screens, settings) and a `main.js` that calls `mgu.run`. An app that draws through cluster-render lists the engine files in `"shared"` and sets `config.target` (`hud` or `panel`).
2. Build it once by hand to check it.
3. The Store picks it up from `apps/*` on its next refresh.

## Crash safety

The kit turns an uncaught exception into an app exit, and on the car a second unexpected exit uninstalls the app. Both engines run in one process, so such an exit takes the cluster and the HUD down together. Every timer, event and widget in the engine runs inside a guard that logs the error and carries on. A dashboard of the owner's own has one more stop: the mark `.loading` (see "Own dashboards in the car"), so the same file never takes the app down twice.
