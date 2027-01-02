# The owner's web page (`/ui/`)

React, Tailwind and shadcn/ui; served by the receiver (`server/lib/ui_web.js`) under `/ui/`, behind the same login
page as the old pages (since 0.34.0: a session cookie, server/API.md «Login»; the POSTs send the session's CSRF token
as `x-csrf-token`, read from `/ui/api/app`). The login page in the site's look is a second entry, `login.html` with
`src/login.css`, and has no script. The data comes from `/ui/api/*` (server/API.md, «The new look»). Style «Приборка»: matte
black, white figures in PT Sans Narrow, one blue (the car page's), amber for warnings, hairlines, no gradients.
Fonts are PT Sans, PT Sans Narrow and PT Mono (ParaType, OFL 1.1), bundled: the page asks nothing of other sites.

```sh
cd server/web
npm ci
npm run build              # -> dist/, which the receiver serves (RECV_WEB_DIR elsewhere)
npm run check              # types
node dev/seed.cjs --fresh  # a local receiver on 127.0.0.1:8091 with made-up trips (login dev / dev-password-12)
npm run dev                # optional: Vite on :5173, /ui/api proxied to the seeded receiver
```

`dev/seed.cjs` writes only `server/data-dev/` (ignored by git); its trips are synthetic, around 10N 10E. For «Состояние»
(`src/pages/car.tsx`) it also writes a made-up `reports/<car>/health.json` for three cars: `car-demo` (five weeks, the rear
left losing air, refuels), `car-fresh` (one trip yet) and `car-partly` (a wheel without a sensor, an unknown odometer).
`--bmw[=SCENE]` plays BMW's helper for the block «По данным BMW» (`src/pages/car-bmw.tsx`) and says what car it is, for «Машина и сроки»; the scenes are at the top of `dev/seed.cjs`.
For «Приборы» it draws eight dashboards for `car-demo`, one in every state a card can have (`seedDash`), one of them with a mistake in it;
`--car` also plays that car: every 5 s it asks for the list, takes what was sent and reports it, so «Отправить в машину» ends in «В машине».
«Документы» (`src/pages/papers.tsx`) has no made-up papers there yet: it shows how to switch it on.
Its trip pages fetch map tiles from OpenStreetMap through the receiver; `RECV_TILES=off node dev/seed.cjs` keeps it offline.

## «Данные»

`/data` (`src/pages/data.tsx`): everything out as one archive, in, and away (server/KEEP.md). `src/components/erase.tsx` is the question before a deletion, with the site's password and a word; a trip's page and
«Машины» use it too.

## «Машина и сроки»

`/car/health?view=intervals` (`&row=<id>` opens a row, `&edit=1` the card's form), a second view of «Техсостояние» (`src/pages/car-health.tsx`):
the car's card, each value with where it is from, and how often what is changed (server/HEALTH.md). His own numbers are white with a blue «ваш»,
the others grey. With a server that does not send `card` the page is the table alone, as before 0.45.0.

- `src/lib/car-set.ts` the words, what is read out of what he types, what is sent and how an answer is understood; no React and no page.
- `src/lib/use-car-save.ts` one change on its way: sent with the same id until it is answered, by itself once the connection is back; «Отменить».
- `src/pages/car-intervals.tsx` the card, its question, the list and «Выбрать несколько»; `src/components/saved.tsx` «Записал» and what stands in the way.
- What is typed lies in this browser's `localStorage` (`cc_car:<car>`) until the server has it, a week at most: it outlives a reload, a login in between and a closed window.

Check: `node tools/car_set_check.js`.

## The live picture of a dashboard

`src/dash/` draws the cluster on the page with the car's own code: `shared/hud.js`, its shaders, icons and fonts are in the
bundle as they are (`vite-car.js` says how; a chunk of its own, fetched when a page first draws), and only what touches the
car is swapped for the stand-ins in `src/dash/car/`. So a picture here is what the car would draw, not a likeness.

- `stage.tsx`: `<Stage layout theme playing time map warning camera night lamps/>`, the picture that lives, and `<Picture/>`, a
  still one for a card (all cards share one hidden canvas; a browser keeps only some 16 with WebGL).
- `player.ts` the frames and the switches; `engine.ts` the font sheets and the engine; `compositor.ts` the layers in WebGL.
- `car/rig.cjs` one car with the 60 s drive of `shared/demo_script.js`; `car/world.cjs` its clock.
- `dev/stage.html`: a page for trying it with the app's themes (`npm run dev`, then `/ui/dev/stage.html?theme=track`).

`node tools/dash_stage_check.js` plays the drive in Node and in the built bundle: every message to the renderer must be the same.
The font sheets are under the OFL: a page that draws links their notice (`FONT_NOTICE` of `engine.ts`).

## The editor of dashboards

`/dash` (`src/pages/dash.tsx`) lists his own and the templates, `/dash/<id>` and `/dash/new?t=<template>` (`src/pages/dash-edit.tsx`) open
the editor (`src/dash/editor.tsx`). A file of the format is all there is to it: what a setting is called, what it may be and what is wrong with a drawing come
from `shared/dash/` (`car:dash` in the bundle), so an element or a key added there is in the editor by itself.

- `src/dash/edit/` the arithmetic, no React and no page: the file and the draft (`doc.ts`), moving and sizing (`geometry.ts`), undo (`history.ts`),
  «Когда показывать» (`when.ts`), «Исправить» and «Нагрузка» (`fix.ts`), what can be added and the sets of colours (`catalog.ts`), saving (`saver.ts`).
- `src/dash/use-editor.ts` the one state; `src/dash/ui/` the parts of the window; `src/dash/dash.css` their look, loaded with them.
- A hidden or a locked layer is in the file's `edit`, which the car never reads. A template opened is not saved until something in it is changed or it is sent.
- Every change lies in this browser's `localStorage` (`cc_dash:copy:…`) until the server has it: `src/dash/api.ts`.
- The templates are `src/dash/templates/t_*.json` (the site's alone: the car never reads them, so they are not in the app's folder, which goes into its package whole); their order and the line about each are `TEMPLATE` in `catalog.ts`.

Checks: `node tools/dash_edit_check.js` (the arithmetic and the saving), `node tools/ui_check.js` (the server side: login, files, CSP, the JSON, no coordinates, the buttons).
