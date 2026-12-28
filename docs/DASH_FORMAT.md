# Own dashboards: the format "catdash", version 1

A dashboard is a document: what stands where on the instrument cluster, in which letters and colours, and when it shows. It is JSON
in UTF-8 and holds no code, no shader, no web address and no font file. One folder of code reads it everywhere, `shared/dash`:
the editor while one draws, the receiver before it hands a file out, the car before it draws one. The folder is pure CommonJS for
Node 8 and later and for a browser bundle: no file, no clock, no chance.

```js
const dash = require('./shared/dash');
dash.parse(text)          // { doc, bad }: JSON text into a document that may be walked, or the reason against it
dash.check(doc)           // { ok, errors, warnings, cost }: every rule below; never throws, whatever it is given
dash.compile(doc)         // { layout, theme, notes, grounds }: what the engine (shared/hud.js) draws; only for a document check() passes
dash.blank(id)            // the smallest good document: the speed (the warning plate is in every one)
dash.needOf(elements)     // the document's "need"
```

The tables an editor builds itself from are exported too: `SOURCES`, `FACES`, `SHAPES`, `ICONS`, `ICON_NAMES`, `CONDITIONS`, `ELEMENTS`,
`COMMON`, `PALETTE`, `ROLES`, `LIMITS`, `ALERT`, `THUMB`, `PLACES`, `RIM`. `node tools/dash_check.js` holds the tables, this page, the engine, the fonts
and the shaders together.

A key, a type or a value the format does not know is refused with its path, never skipped: else the car would draw something other
than what its maker saw.

## The document

| Key | Rule |
|---|---|
| `format`, `v` | `"catdash"`, `1`. `v` rises only when an older app would misread a file |
| `need` | the features beyond the base this file uses: `arc`, `rim`. An app that lacks one says "a newer version is needed" and draws nothing |
| `id` | `u_` and 6 of a-z 0-9; the ones that come with the app begin with `b_` |
| `rev` | 1 to 999, one more at each send |
| `name` | 1 to 24 characters: Latin or Cyrillic letters, digits, plain marks |
| `for`, `size` | `"panel"`, `[1920, 720]` |
| `strip` | `"own"`: clock, range and outside temperature, drawn by us beside BMW's gear window; `"none"`: only black there |
| `palette` | `fg` `dim` `accent` `track`, and, if wanted, `line` `cold` `warm`: `#RRGGBB` or `#RRGGBBAA` |
| `alert` | the warning plate's place: `x` `y`, `w` 500 to 900, `h` 160. Left out: 610, 496, 700, 160 |
| `groups` | up to 8 of `{ id, name, when }`: one condition for several elements |
| `elements` | up to 64, in the order they are painted: a later one lies on top |
| `from`, `edit`, `thumb` | the template it began from; up to 4 KB for the editor; a PNG of 280 x 105 px as `data:image/png;base64,` up to 48 KB, for the car's gallery |

Every element has `id` (a letter, then letters, digits and `_`, 24 at most, each one once), `type`, and, if wanted, `group` and `when`.

## Elements

`x` `y` `w` `h` are whole pixels, inside the screen and above y 660, where BMW's lamps begin. A key in **bold** must be there.

| `type` | Its keys (what stands when left out) |
|---|---|
| `text` | **`text`** up to 80 characters, with `{speed}` for a value and `{speed.unit}` for its unit; **`font`** `{ face, px }`; `color` (`@fg`); `align` left, center, right; `spacing` 0 to 12; `fit` none, ellipsis; `shift` none, red: red when it is time to shift |
| `bar` | **`src`** **`min`** **`max`**; `dir` right, up; `segments` 1 to 120 (40); `gap` 0 to 20 (4); `color` (`@fg`); `track` (`@track`); `zones` up to two of `{ from, color }`, rising; `peak`: how long the highest value is held, ms |
| `arc` | **`src`** **`min`** **`max`** **`start`** (degrees from the top) **`sweep`** 10 to 360 **`band`** 2 to 80; `color`; `peak`. Needs `arc` |
| `lights` | shift lights: `count` 4 to 16 (12); `from`: revolutions at which the first one lights (3000); `round`; `idle`: seen while off |
| `gball` | the G-meter: `color`, `line` |
| `shape` | a plate or a line: `fill`, `line`, one of them at least; `border` (2); `radius` |
| `icon` | **`icon`**: `gauge` `shock` `wheel` `cog` `stack` `therm` `fuel` `tyre` `oilcan`; `color` |
| `turn` | the next turn: `brief` without the street, `plate` on a dark plate, `color`. Its picture is 200 by 76 and keeps that shape |
| `map` | the phone's map: **`shape`**, **`x`** **`y`**, `radius` 0 to 120 (28). One in a document |
| `rim` | the map inside the line of the theme «Карта» as it was before 0.45, with a speed scale on its left and a rev scale on its right: `color` `glow` `numbers`; `speed` 200, 260, 320; `rpm` 5000 to 8000; `gauges` fuel and oil; `map` false for black inside. It has a fixed place, is there once, and takes the place of `map`. Needs `rim` |

### Map windows

The file names a window and its corner; the size follows. Each shows a part of the same 1088 by 480 picture, so a larger one is an enlarged one.

| `shape` | On the screen | Part of the picture |
|---|---|---|
| `full` | 1920 x 648 | 0, 74, 1088 x 367 |
| `wide` | 1632 x 486 | 0, 107, 1088 x 324 |
| `mid` | 1088 x 470 | 0, 10, 1088 x 470 |
| `half` | 760 x 470 | 164, 10, 760 x 470 |
| `low` | 680 x 288 | 111, 75, 866 x 367 |

## Sources

Numbers in a file (`min`, `max`, `from`) are km/h, 1/min, °C, bar, %, km. What is shown follows the driver's units, so a file never changes its
meaning with a setting. A value the car does not give is written `--`, and a bar stands at its beginning.

| Source | | Source | | Source | |
|---|---|---|---|---|---|
| `speed` | the speed | `boost` | boost | `tripDist` | this trip, km |
| `rpm` | engine speed | `fuel` | fuel, % | `tripTime` | this trip, time |
| `gear` | lever and gear | `range` | range left | `tripSpeed` | this trip, average |
| `mode` | drive mode | `outside` | outside temperature | `title` | the song |
| `oil` | oil temperature | `time` | the clock | `artist` | its artist |
| `coolant` | coolant temperature | `ampm` | AM or PM | `badge` | the model's name |

A `bar` and an `arc` take `speed`, `rpm`, `oil`, `coolant`, `boost`, `fuel`, `range` and `outside`.

## Conditions

`when` is a list, and everything in it must hold: `{ "mode": ["sport", "individual"] }` in any of these drive modes, `{ "is": "map" }` while something
happens; with `"not": true` the other way round.

- Modes: `comfort` `comfortplus` `adaptive` `sport` `sportplus` `individual` `eco` `ecoplus`. The car is in exactly one; before it has said which, in none.
- Events: `map` the phone's map is in its window; `media` music plays; `cold` the oil or the gearbox is cold; `fullLoad` full throttle now or a moment ago; `alert` a warning
  shows; `run` an acceleration result shows.

## Colours

A hex, or a role of the palette: `@fg` `@dim` `@accent` `@track` `@line` `@cold` `@warm`, and `@hot`, which is always the same red. Night dims the greys and the accent;
the red and strong colours stay. The background is always black.

## Fonts

A file names a face and a size in px, 12 to 330. The car has pictures of letters in a few sizes. The compiler takes the smallest one not smaller than asked that
has every character needed; a larger size than the largest picture gets soft (over 1.3 times: a warning) and then ugly (over 1.6 times: refused).

| Face | Sharp sizes | Has |
|---|---|---|
| `calm` | 40, 62, 150, 260 | digits |
| `calmgear` | 42, 110 | digits and gear letters |
| `cond` | 50, 76, 92, 124, 220, 330 | digits |
| `condgear` | 300 | digits and gear letters |
| `caps` | 24, 34 | capitals |
| `wide` | 16 to 132 | digits, at 70 gear letters |
| `seg` | 42, 60, 170, 190 | digits as on a display |
| `label` | 19, 24, 30, 34, 38 | Latin |
| `text` | 26, 38 | Latin and Cyrillic, no ° |

## What is refused

`check()` answers a list of `{ code, element, path, text }`: the element's id or null, where in the file (`elements[3].font.px`), and one sentence in Russian that says what to
do. The same rules hold in the editor, on the receiver and in the car. In a half-drawn document the elements that are good are judged although others are not.

| Code | When |
|---|---|
| `type` `range` `choice` `color` `order` `missing` `key` `id` `name` | a value of a wrong kind, outside its limits, not on its list; a needed one missing; one too many; an id that is taken or misspelt |
| `format` `v` `need` | another file; a file for a newer app |
| `needs` | the file uses a feature its `need` does not name |
| `token` `letters` `large` | braces that hold no source; a character the face lacks (the sentence names faces that have it); letters blown up over 1.6 times |
| `place` `thin` `second` | off the screen or on the strip with BMW's lamps; segments under a pixel; a second map |
| `speed` `speed_text` `speed_when` `speed_small` `speed_cut` `speed_hood` `speed_camera` `speed_covered` `speed_scale` `speed_pale` `speed_red` `speed_busy` `speed_alert` | see below |
| `alert` | the warning plate off the screen, under the hood, behind the driver camera, on the belt lamp or on BMW's gear window, or of a wrong size |
| `elements` `texts` `layers` `fonts` `area` `big` `shader` `moving` `pixels` `flow` `bytes` `thumb` | a limit, below |
| `json` `depth` `values` | not JSON, or nothing anyone would write by hand |
| `checker` | a fault of ours; the file is not drawn either |

**The speed.** At least one text must always be right: it says `{speed}` and nothing else (a digit or another value beside it would be read as part of the number); it
has no condition, its own or its group's; 80 px or more; three digits wide inside its box; not under the hood, nor in the place that the driver camera of newer cars hides (x 760 to 1160
above y 110: a file does not say which car it is for); with no later element over it, not even a clear one; away from the warning plate and from a `rim`'s scales, line and gauges; and with
a contrast of 4.5 to everything that can stand behind it. That is every colour of every earlier element it touches, a plate's frame as well as its fill, laid over each other; a
bright map can stand behind it too, so over a map it needs a plate, one that holds the digits with its round corners as well. With `shift` it must keep a contrast of 3 when red. In a `rim`
the compiler lays the dark ground itself, but not under a text whose own plate hides half of what is behind it or more: there the plate must do it alone. In the night's colours ("Colours"),
where a white is a grey and a blue plate stays as it is, all this is looked at once more, with 3 instead of 4.5. More than 64 colours behind it are not followed but refused (`speed_busy`).

**The warning plate.** It is in every compiled dashboard, last and on top, on a connection of its own and in colours of its own. A file can say where it stands and nothing else.

**Warnings** do not stop a file: `hood` (the hood hides its top), `tall` `wide` `long` (it does not fit, a song's name can have any length), `soft` (enlarged letters), `latin` (Russian song names in Latin letters),
`on_map` (no plate over a bright map), `ground` (a `rim` darkens under six groups of texts), `on_scale` (on a `rim`'s scale), `dark` (the main colour is hard to see on black),
`pale` `pale_red` (lost on its own plate, by day or by night, or at the shift point), `camera` (behind the driver camera on cars that have one), `speed_text` (another number beside a second speed).

### Limits

| | At most | Why |
|---|---|---|
| Elements, texts | 64, 48 | |
| Layers | 8 a connection, 28 together | what cluster-render takes; the engine keeps room for its own |
| Shaded area | 1.7 screens, one layer over half a screen | the heaviest built-in theme that counts: 1.69 |
| Shader load | 6,800 | a built-in theme had 6,825 up to 0.45.0, 8,306 took a cluster down; the most that is known to have run for hours is 4,497 (tools/shader_budget.js), one more reason for the trial while parked |
| Moving layers | 14 | as many as a built-in theme has |
| Pictures of letters | 9 MiB | 16 MiB are for all apps together |
| Changing numbers | 1,700 KB/s in the busiest five seconds | the theme Track sends 1,600 and drives; the renderer takes 2,000 at worst, and the speed waits in the same queue |
| Fonts | 8 pairs of face and size | |
| File | 64 KB | |

`cost` has them counted: `{ layers, conns, area, shader, moving, pixels, fonts, flow, big, share, tight, blame }`; `share` is 0 to 1 and more of the tightest one, `tight` its name, `blame` the element that takes
most of it. Small numbers do not prove a dashboard safe: not every crash of a cluster was explained by its load. That is why the car shows a new one first while parked.

## The compiler

Same document, same app, same bytes. Its layout is one a built-in theme could have (shared/layouts.js), with the colour table in it instead of a theme's name.

1. Black down to y 660 with the map's window in it, or the `rim`; the strip under it left and right of BMW's gear window, which stays open.
2. The list's order becomes depth: an element goes one step over whatever earlier one it overlaps.
3. Connections 0 to 2 are the dashboard's, 7 layers each and 8 when that is not enough; 3 is the warning plate's.
4. A face and a size become a picture of letters, every colour a named one (night dims by names), a source the engine's token, a condition its `showWhen`.
5. The warning plate.

Elements are called `e_<id>` in the layout and the compiler's own parts `sys_...`, so no id can take the name of a part of the engine.

## In the engine

`new HudApp({ ..., ownDash })` for the cluster. `ownDash` needs `has(id)`, `load(id)` and `title(id)`: whether a good file is there, `compile()`'s result, the name for the page. In the car it is `shared/user_dash.js`, which also has `trialId()` (the one on trial, drawn over the choice), `same(id)`, `broke(id, code)`, `lost()`, `picked(key)` and `quiet` (docs/DEVELOPING.md "Own dashboards in the car"). Then:

- the settings that name a theme (`hudLayout` and the ones by drive mode) take such an id while `has(id)` is true, and stand at their default otherwise;
- a dashboard that throws while loading or drawing is refused by the store, so the setting stands at its default theme from then on; without a store that can refuse, it is replaced as a broken theme is, by the last built-in one that drew. It never stands in for another one;
- one loss of the renderer while it is up refuses it too, and when the car moves but gives no speed for 3 s, BMW's own cluster shows instead of it. Some cars say no speed while
  they stand, so a speed that stopped at a standstill counts as standing until the gear lever is in D and the third gear, or 1,500 revolutions in the second one, say otherwise
  (in the first gear they may be launch control). It is back after ten seconds of speed, or in P. **A known gap**: an electric car says neither, and no car does in R, so one whose
  last sample was a standstill and which then drives without any would keep showing that last number;
- a condition the app does not know hides the element, where a built-in theme would show it;
- the log has the id and counts, never the name or a text of a dashboard;
- the holiday lights stay off, for a dashboard shows what its file says and costs what it was checked for.

Without `ownDash` nothing changes. `node tools/drive_hash.js` proves that no built-in theme does: it plays one drive in each and prints a hash of every byte sent; compare two trees.

## Changing the format

- A new source or an optional key: an older app refuses a file that uses it (`choice`, `key`). Give it a name in `NEEDS` (shared/dash/elements.js), so that the app says "a newer version is needed" instead.
- After a change of a font or of `shared/shaders.js`: `node tools/dash_check.js --write` writes the two generated tables, `SHEETS` in faces.js and `WEIGHTS` in cost.js.
- A new file in `shared/dash` goes into app.json `shared` as `dash/<file>.js`, else the build leaves it out.
- The templates are `server/web/src/dash/templates/t_<name>.json`, for the site alone: the car has no use for them, and the app's folders go into its package whole. The check draws and drives each of them.
