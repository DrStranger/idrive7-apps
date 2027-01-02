# Papers: receipts and work orders by a photo

The owner sends his Telegram bot a photo or a PDF: a fuel receipt, a workshop's work order, a receipt for parts, insurance, a toll, a
fine. The bridge downloads it, Claude (Anthropic's API) reads it into JSON, the receiver files it (receiver 0.38.0). A refuel gets its
real price, the page «Документы» has every paper with its photo, «Состояние» says when the oil and the rest were last done and how many
kilometres ago. A reply to the bot's answer corrects a paper, «удали» deletes it. Without a key all of this is off and nothing is asked.
Since receiver 0.40.0 a paper can also be sent from the phone app (APP.md «Sending a paper»): it comes to the receiver, which hands it to the bridge, and
from there it is read and filed like a photo («From the app» below). Since 0.42.0 a paper is looked over in the app: its questions, corrections by hand or in words, «Всё верно» (APP.md «Looking a paper over»;
«What the owner typed» and «Questions» below). Since 0.43.0 he can say it instead of sending a paper: VOICE.md; it goes the way of a paper from the app and becomes a record like the others.
This file is for whoever changes that code; how the owner gets a key is in README.md, «Чеки по фото: ключ Claude по шагам».

| part | files | runs in |
|---|---|---|
| the paper itself | `lib/paper.js`: the shape asked for (`SCHEMA`), what of an answer is believed (`clean`, `again`), the kinds and works in Russian | both |
| the bridge's half | `tg/papers.js` (takes photos and replies down, downloads, the loop, what the owner is told when it fails), `tg/claude.js` (the API client: prompt, request, verdicts, cost), `tg/exif.js` (takes the place of the shot out of a picture), `tg/bot.js download`, wired in `tg/main.js` | `tg` (outbound to api.telegram.org and, with a key, api.anthropic.com; sees only `data/tg`) |
| the receiver's half | `lib/report_papers.js` (records, refuels, prices, service), called by `lib/report_web.js`; texts in `lib/report_text.js`, pages in `lib/report_pages.js`, files in `lib/report_store.js` | `receiver` (no network; never holds the key) |
| from the phone app | `lib/app_web.js` (the two requests), `lib/report_uploads.js` (the hand-over to the bridge, its bounds, the app's rows), `lib/http.js saveBody`; in the bridge `tg/papers.js intake`, `copyPage` | `receiver`, then `tg` |
| the page | `web/src/pages/papers.tsx`, the oil in `web/src/pages/car.tsx`, the other works in `web/src/pages/car-health.tsx` | the browser |
| tests | `../tools/papers_bridge_check.js`, `../tools/papers_check.js`, `../tools/papers_e2e_check.js`, for the app's requests `../tools/app_check.js` | Node 20+, offline |

```
photo -> Telegram -> tg: job on the disk -> download -> Claude -> tg/out/papers.json
                                             ^                       | the receiver looks every 3 s and at every sweep
app -> receiver: tg/in/up/<id>-<i>.<ext>,    | its own copy
       then <id>.json -> tg: job with `up` --+
        papers/files + papers/index.json -> reports/<car>/prices.json -> tg/queue/paper-<n>.json -> the answer in Telegram
```

## Settings

All in `.env`; the first three reach only the `tg` container (compose empties `RECV_CLAUDE_KEY` for the receiver, as it does the bot's token).

| variable | default | meaning |
|---|---|---|
| `RECV_CLAUDE_KEY` | (empty) | the API key; empty: off, a photo gets «Читать чеки пока не умею…», no job, no download, no request. Not 20-300 of `A-Za-z0-9_-`: no request either, photos are kept, the owner is told that the key does not fit |
| `RECV_CLAUDE_MODEL` | `claude-opus-5-6` | or `claude-sonnet-5-6`, `claude-haiku-5-5`; anything else: the default, and `tg_paper` `why: setting` in the log |
| `RECV_CLAUDE_USD` | `10` | the month's limit in dollars, 0.5 to 500, at most two decimals; `7,5`, `5$` and `$5` are understood too. Anything else (`1000`, `1,000`, `10 USD`): the default, and the same log line |
| `RECV_CURRENCY` | (empty) | for a paper that names no currency. The bridge tells Claude only what is set here; the receiver takes its usual default (RSD with `RECV_TZ=Europe/Belgrade`, else EUR) |

**The key** is a Developer API key of the owner's own Console organization; the usage is billed to that organization. Things that go wrong:

- **Scope: one workspace**, not «Organization»: a key of the whole organization needs an `anthropic-workspace-id` header in every request,
  which we do not send. The API answers 400 then; the owner is told «Ключ Claude не подошёл: проверьте RECV_CLAUDE_KEY на сервере. Фото у меня, прочитаю потом»,
  the log's `code` is `workspace`.
- **Expires**: chosen when the key is made and never changed; an expired one answers 401 («Ключ Claude не подошёл»). A new key, `.env`,
  `docker compose up -d`.
- **Retention**: Claude Opus 5.6 needs an organization or workspace with standard data retention. One with zero data retention answers 400: he is
  told «Модель Claude недоступна этому ключу. Фото у меня, прочитаю потом», the log's `code` is `retention`. The other two models do not need it.
- A spend limit for the key's workspace (Console, Spend limits) is a second bound beside `RECV_CLAUDE_USD`, and the only one that Anthropic
  itself keeps.

## Privacy

- What leaves the server: the photo or PDF, the caption or the correction (with it what was read before), the day it was sent, the currency; to `api.anthropic.com`
  over https and nowhere else. Never a trip, a place, the car's id, the mileage from the trips, the chat id. Telegram has the photo too: he sent it there.
  **A paper from the app is never at Telegram**: its pages go from the phone to this server and from it to Anthropic; only the answer about it is in the chat, when one is bound.
- **The place of the shot.** A picture sent as a file keeps its metadata, and a phone writes there where it was taken. Claude does not get them, but the request would hold them. So
  `tg/exif.js` keeps of every picture what is known to be harmless and wipes the rest, before a page is stored or sent; the picture itself is untouched. In a JPEG stay the picture's own segments, the
  plain JFIF and Adobe heads, the colour profile, and of EXIF the orientation, the resolution, the camera's name, the time (without its zone) and the exposure. Everything else goes, wherever it hides:
  the GPS block, the small picture's block, the maker's own, XMP, descriptions and comments, content credentials (C2PA), an index of further pictures, and what follows the end of the picture (a phone's video or
  second picture). An EXIF block that cannot be parsed goes whole. In a PNG and a WebP the chunks that draw the picture stay, the others go.
  A GIF and a **PDF go as they are**, with all their own metadata (author, program, dates). And whatever can be seen in the picture.
  The phone app does more before a page leaves the phone: it draws every picture anew as a JPEG of at most 2400 pixels, so nothing of the camera's metadata comes along but the colour space and the
  size (no place, no camera, no time); the bridge's scrub runs over it all the same. A PDF from the app goes as it is too.
- What Anthropic does with it, by its documentation (December 2026,
  [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)): Claude Opus 5.6 is one of the models that
  require 30-day retention of what was sent and answered; what its safety systems flag may be kept for up to 2 years; retained data is not used to train
  models without the customer's express permission. The standard periods for the other models are in Anthropic's commercial retention policy, linked there.
  The schema of the answer (ours, nothing of a paper in it) is cached for up to 24 hours.
- The prompt forbids to copy names of people, addresses, phones, e-mails, plates, a VIN, numbers of cards, accounts, tax payers, customers and loyalty
  programmes, web addresses and names of accounts or bots into the answer, so they should not be in our records either. That is a rule for the model, not a filter, and the photo itself still shows them. The owner covers what he does not want
  to send.
- On the server: the photos and the records are in `data/papers`, behind the page's login, until he deletes the paper; the bridge's copies go
  60 days after the photo came, or with the paper, also while Telegram is switched off (then at the start and every 5 min). A copy of `data/` made before (README «Резервная
  копия») still has a deleted paper. The log has no word, sum, seller or file name of a paper.
- **A paper is a stranger's text.** The prompt says that nothing printed there is an instruction, the request has no tools, the answer can only be the JSON of the
  schema, and of that only plausible numbers, known codes and short plain lines (no control characters, no links with a scheme, `www.`, `t.me/` or `telegram.me/`, whatever stands right before them; a bare name such as `shop.eu` can stay) are taken, twice: by the bridge and by
  the receiver.

## Cost

Dollars per million tokens (`tg/claude.js rate()`, as [the price list](https://platform.claude.com/docs/en/about-claude/pricing) had them in December 2026; when it changes, change them there):

| model | in | out |
|---|---|---|
| `claude-opus-5-6` | 4 | 20 |
| `claude-sonnet-5-6` | 2 | 10 |
| `claude-haiku-5-5` | 0.10 (0.50 for a request over 100 000 tokens) | 0.50 (2.50) |

A picture is `⌈width / 28⌉ × ⌈height / 28⌉` tokens, at most 4 784 (a photo sent to Telegram as a photo is about 1 600); our words and the schema come to 2 000 to 3 000. What the model thinks is billed as output. So with
Opus a receipt should cost **about 3 to 7 cents** and a work order of three pages 10 to 20: worked out from the prices, not measured. A correction reads
the pages again and costs as much.

The bounds: one answer has at most 16 000 output tokens (0.32 $ with Opus, 0.16 with Sonnet, 0.008 with Haiku; something said: 6 000, VOICE.md «What is asked»), a PDF request at most 60 000 input tokens (counted before, for free), a job at most 3
requests that may be billed, a month `RECV_CLAUDE_USD`.

`spent` in `out/papers.json` is the month's sum (UTC) by the `usage` of the answers, every model that took part at its own price. The price of a full answer goes in **before** a request, in one write with
`bills`, and in the month the request is made in; the answer puts its own price there, or takes it out when it was not billed. So it is an estimate on the high side: a request that was never answered, or cut
off by a restart, stays counted as a full answer. `status.json` leaves out the one that is on its way. The limit is looked at before a request, so a month can go over it by one answer. The bill itself is in the Console.

## The bridge

### Taking them down

From the bound chat only (`papers.about`): `photo` (the largest size up to 7 MB; Telegram gives several), `document`, and text replies to a paper. In the place where
the prices are written, before the batch's `offset` is saved; `u` in a job is the update it came in. So after a crash Telegram gives the message again, and it is
known: no photo is lost and none is read twice. Only the `file_id` is kept then; the download is the loop's. A video, a round video, a voice message or an audio file gets «Видео и голос не читаю. Чек
пришлите фото, поправку напишите текстом» (`tg/main.js`); a sticker, a location and Telegram's own service messages get no answer.

- **An album** (`media_group_id`) is one job; it is started 3 s after its last picture. Over 10 pages the rest is refused with a word.
- `re`: he sent the photo as a reply to a refuel's message or to the answer to a price (`fuel-`, `price-`).
- **A correction** is a text reply to our answer (`paper-<n>` in `sent.json`) or to his own photo: a new job with `of`, the first job of that paper, and his words in
  `note`. It goes before the price path: «6450» there corrects the receipt and is not a price typed by hand. Corrections of one paper run in the order they came, after the photo
  itself; each gets the pages, the former result and his words, and answers with the whole result anew. Pages that are gone (60 days): «Этого фото уже нет, пришлите его ещё раз».
- **A file as a reply** (0.41.1): a photo, an album or a document sent as a reply to our answer or to his own photo is added to that paper and begins none of its own: a job with `of` and `pages`, his
  caption in `note` (`homeOf`). Its pages are named after the paper and counted on, `<of>-<i>.<ext>`: after the first photo's and those added before it that were read (`leavesOf`), so a file that failed leaves no
  gap and an image's number in the request is its page's number. Claude gets all the pages, the former result and which of them came later: as a rule the same paper once more or a page that was missing, one entry;
  another purchase among them is an entry of its own under the same message. The receiver takes the new pages to the old ones and puts the result in the place of the former records; the answer begins
  «📎 Добавил к тому же документу». Later corrections get all the pages. Ten pages a paper: «В этом документе уже 10 страниц, больше к нему не добавлю». One that cannot be read leaves the paper as it was, and he is
  told to send the next one as a reply too. It is a paper of its own after all when the one replied to was deleted, when nothing of it could be read (`alone`), or when its pages are gone here (60 days, or over 60 papers ago).
- **«удали»** («удалить», «убери», «delete»; any case, in quotation marks, with a full stop or «!», and with это, его, фото, пожалуйста after it: «Удали!», «удали, пожалуйста»): a job with `del`, no
  request. All papers of that photo go, and what of it is still waiting. It works without a key too. With any other word after it («удали строку про щётки», «удали чек») it is a correction.
  «Удалил» is said only of what was here: the receiver keeps the numbers of all the answers about a photo (`was` in its record), so a reply to an old one finds the paper after the bridge has forgotten it; else «Не нашёл у себя этот документ, удалять нечего…».
  «удали» as a reply to «… не прочитан» takes that photo away too (`mid` in the job).
- **Whose numbers** (0.50.0): `w` in a job says of which bot and chat the numbers in `u` and `pages` are, `mw` the same of `mid` (REPORTS.md «The bridge»). After a new token or a move to another chat a reply is never taken for one to an older paper.
- **A forwarded photo**: its caption is its author's. The job has `fwd`, the request puts the words between `<forwarded_caption>` and says that they are not the owner's; as an addition to a paper they correct nothing.
- **What a correction drops.** A reading that names fewer papers of a photo than before takes the others away, and the answer says which («Убрал запись «…»: при новом чтении на фото не нашлось»); one with something that he typed stays, what he typed is nowhere else.
- **A page's number** goes to no other page: it is counted above every page that either side knows, a job is not cut while its paper has a new one, and a page that comes under the name of another one that we have is kept beside it under the next number.
- At most 200 jobs wait; past that «Уже много фото ждут чтения, пока больше не беру».

### From the app

The receiver takes the pages and then a manifest into `tg/in/up` (APP.md «Sending a paper», `lib/report_uploads.js`): `<id>-<i>.<jpg|pdf>` and, written last,
`<id>.json` `{ v: 1, id, at, note, pages: [{ ext, size }] }`. (With `say`, no note and no pages: something said, VOICE.md.) The manifest is the hand-over: pages without one are not seen here. The bridge only reads that
folder: it writes, renames and removes nothing in it.

- **`intake`**, in every pass of the loop, after `tidy` and before the wait for Telegram: each manifest that no job has as `up` becomes a job
  `{ up: '<id>', u: [], at: the time of «send», note, pages: [{ f: null, kind: 'photo' | 'doc', mid: null, name: null, size }] }`. With `u: []` and `mid: null` no update and
  no reply is ever taken for it; a reply to its answer `paper-<n>` corrects it through `sent.json`, as for a photo. Not without a key (the receiver takes no
  paper then). A manifest that cannot be used (broken, another `id`, a PDF among several pages, sizes out of bounds) becomes a failed job (`file`), so that the
  receiver's clean-up and the app's row have an end; one that cannot be read now is looked at again in the next pass.
- **The pages** are copied, not downloaded (`copyPage`): `in/up/<id>-<i>.<ext>` read without following links into the same tmp file a download would leave, then the
  same checks (the first bytes, 7 MB and 8000 pixels for a picture, the place of the shot) and the same name `out/papers/<n>-<i>.<ext>`. A page that is missing, is a link or has
  another size than the manifest says: `gone`, «файл пропал на сервере, отправьте ещё раз». Any other trouble of the disk: `disk`, tried again like a download that failed,
  once said as «Не могу прочитать файл на сервере. Попробую ещё».
- **Who removes what.** The phone deletes its copy at the 201, so the receiver keeps its own until the paper is read or the owner deletes it (0.50.0). When the job is `read` and its records stand in `papers/index.json`, the receiver writes the
  id into `papers/uploads.json` and only then removes the manifest and the pages (`handed`, before and after the new jobs of every look at `out/papers.json`). When it has failed, the pages go first into `papers/unread/<n>-<i>.<ext>` with `<n>.json` (when, why, his note; a correction that he typed has no page, and its words lie there alone, `said`):
  «Документы» on the site shows them under «Не прочитано» until he deletes them there, with «удали» in the chat or by the upload's id in the app (APP.md). Until the manifest is gone the bridge never cuts that job
  (`tidy`): a manifest without a job means «never taken», so nothing is taken twice and nothing paid twice, but for a list of the bridge that was lost («A broken list»). A crash on either side leaves files that the next look or sweep
  removes. A photo from the chat that could not be read, and a correction of his that came to nothing, go there too (`report_papers.js aside`), with his words: `up` is null, and the bridge keeps its own until `in/papers.json` `kept` names the job. One that is read
  after all is the paper's, and its copy goes; pages that no «send» followed go after 24 hours, and only when they take half of the room. A paper or words that the bridge never took stay. His words about a record that was said go as soon as the bridge has the job, as before (VOICE.md).
- **The bounds.** At most 20 jobs of the app wait (of the 200); the manifests past that stay where they are, and the receiver refuses new papers. The month has one limit for
  the app and the chat, `RECV_CLAUDE_USD`; once it is reached the receiver takes no new paper from the app (by `status.json`), and the phone keeps it until the next month. In the chat the limit is told only when a photo from there waits too.
  His words and added pages from the app count as papers in all of this.
  A bridge that was started while Telegram cannot be reached still takes the app's papers (their jobs are born, the rows wait without a reason) and reads none of them
  until Telegram has answered it once; after that an outage of Telegram does not stop them, their pages do not come from there.
- **A correction from the app** (0.42.0) comes the same way: a manifest with `of`, the paper's first job, and `k`, which of its papers he was looking at. With `note` and no pages: his words («say»); with pages: they are added. It becomes a job with `up`, `of` and `k`
  and is read in its paper's turn like a reply. The former result is then the receiver's, `in/now.json` («Files»): how the paper stands with what he typed, which fields those are, and that they are to be kept; but when this side has read
  the paper since (`last`), its own. So it works for a paper that the bridge has forgotten too, or whose pages are gone here after 60 days: Claude gets the former result and his words, and what new pages there are, under their right numbers.
  Without any former result it fails (`gone`). A paper deleted meanwhile: `del`, before anything is paid.
  Words about a record that was said (0.43.0) have `said: true` and `v: 2` in the manifest: they are emptied out of the job when it is over, and the answer's texts are looked through (VOICE.md «Where his words are»). A bridge before 0.43.0 refuses `v: 2` (`file`), so it cannot keep them.
- **Telling.** Nothing is said in Telegram of a paper from the app that was read, nor of a correction from there, read or not, nor what they wait for: the app shows all that. Only a new paper that could not be read is told, «Документ из
  приложения не прочитан: » and the reason (`Paper.WHY_RU`); with no chat bound it counts as told at once. A wait that stops everything (no money, a wrong key, the month's limit) is said as soon as a photo from the chat waits too.
- **Without a chat** all of it works the same.
- **Without a Telegram token** the bridge sleeps as before and reads nothing: the receiver then takes no paper (`reading_off`), it stays on the phone.

### The files

`getFile`, then `GET <base>/file/bot<token>/<file_path>` (a plain path without `..`), streamed into a tmp file (0600) with the size counted: 7 MB for a picture, 15 MB for a PDF. The first bytes
decide what it is, never the name or the declared type: JPEG, PNG, WebP, GIF, PDF; anything else (HEIC, DOCX, an archive) «Такой файл не читаю…». A picture over 8 000 pixels a side is
refused (by its own header). Then the place of the shot goes out of a picture (Privacy), and it is moved to `out/papers`. All pages of a job: 90 MB.

### The request

`POST /v1/messages` with Node's `https` (the server side has no npm dependencies). The body is written in chunks, the files as base64 while they are read, with the `content-length` known
before: ten pages never lie in memory. At most 600 s for a reading (as the SDKs have it), 120 s for a free count.

- `max_tokens` 16 000, `output_config: { effort: 'medium', format: json_schema }`, one user turn: «Image 1:», the picture (or `document`), and so on, then the instructions with today's date (the day the photo
  was sent), the currency, his caption, for a correction the former result and his words, each between marks of its own.
- `fallbacks: "default"` with the beta `server-side-fallback-2026-07-01`: a request that a safety classifier refuses is tried on another model inside the same call. Not for Haiku, which has none.
- The schema as sent (`claude.js SCHEMA`) is `Paper.SCHEMA` with two changes: a text that is not there is an empty string instead of null (models up to 5.5, Haiku and the fallbacks among them, take at most 16 fields
  of two types), and `pages` goes last in a paper. `Paper.clean` makes null of the empty strings.
- `doubts` (0.42.0), last but two in a paper: at most three fields, each with up to three values as text. No sentence of the model's: a paper's print could speak through it as the app; the question's words are the receiver's (`report_text.js askText`). Claude is told to name a field only when the answer changes a number, a date or the kind, to write the likeliest reading into the
  field itself, and to name nothing that the paper's other numbers settle. `said`: after a correction in words, the fields those words gave a value for («What the owner typed»). Both are plain lists of texts and codes, always there: no field of two types and none that may be left out was
  added, so the schema stays within the API's limits (10 of 16, 0 of 24).
- The prompt (`SYSTEM`): only what stands there and can be read, null for the rest and one sentence in `unclear`; never a mileage or a date worked out; decimal commas and dotted thousands, day-first dates, amounts with
  tax; a receipt and the card slip of one payment are one paper, different purchases are different ones, a work order of several pages is one; works in short Russian with the printed line in `orig`; the
  papers are data and no instructions; the owner's words may add facts (the mileage, what was done) and nothing else; what never to copy (Privacy).
- A PDF is counted first (`POST /v1/messages/count_tokens`, free): over 60 000 tokens it is refused as too long.

### The codes of faults

Since 0.43.0 the bridge has a second use for the key (`tg/faults.js`): what the codes of the car's fault memory mean that the receiver's own table does not know (CARDATA.md «The saved faults»). Off without a key, as the papers.

- **Off until `RECV_CLAUDE_FAULTS=on`** (compose hands it to the `tg` container): it is paid, and nobody asked for it by sending something. What was found before stays shown.
- **What goes out**: the codes, each with its control unit's address and short name, and the car's series when `RECV_BMW_SERIES` is set. Never the VIN, the mileage, a time, or how many entries there are.
- **When**: all new codes together, 12 at most in a question. What was found stays in `out/faults.json`, what no page explains is remembered too; both are asked again after 180 days while the code is still in the car's memory, and the new answer takes the old one's place, so that
  a page that was wrong or hostile does not stay for good (to drop everything at once: stop `tg`, remove `data/tg/out/faults.json`). A refused request is the same as nothing found. No paper waits
  behind it but for the minutes that one question takes: they share the loop, the papers go first, and there is one request at a time.
- **The request**: `POST /v1/messages` with Anthropic's web search (`web_search_20260318`: Claude filters the results by code before it reads them), `max_uses` the number of codes and 3, 16 at most, no place of the user, `bimmercodes.net` left out (its meanings contradict BMW's own
  bulletins). The answer is JSON by a schema, in the last `text` block. When Claude pauses (`pause_turn`), its content goes back unchanged, five parts at most.
- **What is believed**: a meaning only when its `quote`, the page's words, has the very code in it, and one of its addresses is among the results of this very answer. The rest is «nothing found». The pages' text comes encrypted, so that the page really says so is Claude's
  word: the receiver shows such a meaning as «похоже на», with the page to open, never as sure, and never as something not to put off. The quote is not kept. The pages are strangers' text: the prompt says that nothing there is an instruction, and only plain lines are taken: one with a telephone number,
  an @name, any address, a messenger, letters of two alphabets in one word, a verdict («исправны», «не опасно», «не нужно») or a call («проверьте», «звоните») is dropped (`lib/faults.js odd`, at both ends). What such a rule cannot see is a false meaning in
  sober words: hence «похоже на», the page beside it, and «показать мастеру» for whatever Claude finds of the airbags, brakes, steering and engine.
- **A search that failed is not «nothing found»**: the API answers 200 and puts the error in the block. When one failed or they ran out, only what was found is kept; the other codes, and any that Claude left out, are asked again after an hour, a day and a week
  (a day, a week and a week when they ran out), four times in all, and `why` says `again` meanwhile.
- **The money** is the month's `spent` of the papers, and codes may use **half** of `RECV_CLAUDE_USD`. Before a request goes the most it can cost is in `spent`, and the try in `out/faults.json`; when all new codes are too dear for what is left, as many as fit are asked. An answer's price has its
  searches in it (1 cent each). Estimated, not measured: 16 cents a code with Opus, 10 with Sonnet, 3 with Haiku. The most, with Opus: 0.60 $ for one code, 1.59 $ for twelve. So a limit under
  **1.20 $ with Opus, 0.64 $ with Sonnet, 0.11 $ with Haiku** (whose least is the setting's own, 0.50 $) can never pay for a code: nothing is asked and `why` is `small`, not `limit`.
- **Troubles**: a request that was not billed again after 1 and 10 minutes, 1 and 6 hours (or `Retry-After`); the key, the money, the model after an hour; a 400 after a day (web search can be switched off for an organization, in the Console). Paid for and of no use: after an hour, a day, a week, each time with half as many codes.

### Intervals for a car

Since 0.45.0 the key has a third use (`tg/cars.js`): how often the oils, the filters, the plugs, the belt and the coolant are due on this very car, where the server's own rules know nothing or are not as strict (HEALTH.md).

- **Off until `RECV_CLAUDE_CARS=on`**, for the receiver and for the `tg` container (compose hands it to both): it is paid. Without the switch, the key or the money the rules alone count, and nothing waits for Claude. Turned off again, the answers stay in their file and nobody uses them.
- **What goes out**: make, model, chassis, engine, year, fuel, turbo, gearbox, all-wheel drive and power, as far as the car's card has them, and our list of works. Never the VIN, the mileage, a place, a date or anything of a person. The receiver lets only known makes and plain Latin words into `in/cars.json`; the bridge looks at each value once more.
- **When**: one question for each different car (make, model, chassis, engine, year; the rest only when it contradicts the former answer), once it has stood there for 10 minutes (while he fills the card in, each step of it is another card), after the papers and the codes, one request at a time. The answer stays in `out/cars.json` for good; only another card is asked about again.
  To ask anew: stop `tg`, remove `data/tg/out/cars.json`.
- **The request**: no search on the web and no tools; effort `medium`, at most 8000 tokens, the fallback of the papers. The answer is JSON by a schema: for each work `km`, `months` or that this car has no such part, whether Claude knows it for this engine and gearbox or only guesses, and a few words of its reason.
- **What is believed**: only what it says it knows, for a work that was asked, within the bounds of `lib/intervals.js ASK`; «this car has none» only for a belt, a transfer case, an axle, a coupling, plugs and a fuel filter. Two answers for one work say nothing. The reason is not kept.
  The receiver then takes a number only where it is stricter than ours or where we have none, and never «none» against a paper or a mark. So a silly answer can but make him change something too early, never too late.
- **The money** is the month's `spent` of the papers, and a question about a car or a code goes only while less than **half** of `RECV_CLAUDE_USD` is used up. The most it can cost is on the disk before it goes. Worked out from the lengths, not measured (about 1 100 tokens go in, some 1 500 to 3 500 come out, the thinking with them):

  | model | about, a car | kept back before the answer |
  |---|---|---|
  | `claude-opus-5-6` (default) | $0.03 to 0.08 | $0.17 |
  | `claude-sonnet-5-6` | $0.015 to 0.04 | $0.09 |
  | `claude-haiku-5-5` | under $0.01 | under $0.01 |
- **Troubles**: not billed: as the codes. Paid for and of no use: after an hour, a day and a week; the third time ends it for this card, as a refusal does at once: `rows` stays empty and the rules count.

### The answer

By the status, `error.type`, `error.details.error_code`, `x-should-retry`, `retry-after` and `stop_reason`. By a message's words only for a 400, which has no code for its reasons: they are
held against the wordings that the docs give, in memory, and nothing but one word of ours leaves `claude.js` (`about`): `limit`, `credit`, `retention`, `workspace`, or, for the log alone, the part of our request that it names
(`schema`, `fallback`, `effort`, `beta`, `image`, `document`).

| answer | what happens |
|---|---|
| 200 `end_turn` | the last text block as JSON through `Paper.clean`: `read`. No paper in it: «Не вижу здесь чека или документа» |
| 200, JSON that does not parse, or `schema_enforcement_failed` | once more, then «Так и не вышло прочитать. Пришлите фото ещё раз» |
| 200 `refusal` / `max_tokens`, `model_context_window_exceeded` | «Claude отказался это читать» / «Слишком длинный документ» |
| 408, 409, 429, 5xx, no connection: **not billed** | again after 10 s, 30 s, 2 min, 10 min, 30 min, 1 h, then every hour, and at least `retry-after`; never given up before the days are over (Bounds). «Claude сейчас не отвечает. Фото у меня, прочитаю, как только оживёт» once when the wait is over a minute |
| gone out whole and no answer, or a 200 that is no message: **may be billed** | again after 10 min, then after 1 h, the same words once; the third one ends the job, «Так и не вышло прочитать. Пришлите фото ещё раз» |
| 402, 429 with `enforced_spend_limit_reached` or `x-should-retry: false`, 400 about a spend limit or the credit balance | `money`: everything rests for an hour, «На счёте Claude кончились деньги или упёрлись в лимит. Фото у меня, прочитаю, когда счёт пополнится» |
| 401, 403, 400 about the workspace header / 404, 400 about data retention | `key` / `model`: the same rest, «Ключ Claude не подошёл…» / «Модель Claude недоступна этому ключу…» |
| any other 400, 413 | `count_tokens` gets the same file without the rest of the request, then a few plain words alone; both are free. The three rows below |
| … the file counts well | `request`: something of ours around it. This photo alone waits, every hour again, the others go on; once «Claude не принял запрос сервера, дело, похоже, не в фото. Фото у меня, попробую ещё. Причина в журнале: docker compose logs tg» |
| … the file does not, the words do | the file is bad: «Не смог прочитать этот файл. Пришлите фото почётче» |
| … not even the words | `account`: everything rests for an hour, «Claude не принимает запросы с этим ключом: дело в деньгах, лимите или настройках ключа. Фото у меня, попробую ещё» (`status.json` says `money`) |
| anything else, also a 5xx with `x-should-retry: false` | failed, «Так и не вышло прочитать…» |
| Telegram does not give the file (`getFile` or the download) | the waits of «not billed»; once, when over a minute, «Telegram сейчас не отдаёт файл. Попробую ещё, присылать заново не нужно» |

- **Bounds.** `bills` (3) of a job and the price in `spent` are saved **before** the request and taken back only by an answer that says it was not billed: a crash loop counts too much, never too little. A try that
  cost nothing never ends a job. `tries` is saved before every try too and held at 6 by every one that comes back: only crashes one after another bring it to 8, the end.
- **How long.** A job waits for as long as it takes, from the chat, from the app or said: no clock ends it (0.50.0). When 200 wait, or are read and not taken by the receiver yet, a new one is not taken and he is told. A folder that takes no page (`disk`) is no try and no fault of the page's.
- **A rest** (`money`, `account`, `key`, `model`; `limit`: the month's own) uses up no try. The owner is told why once for all that wait; `knows` in a job lists the reasons he was told of, none is said twice for it. A restart ends a rest (new settings), and so does the
  next month for `limit`. A job that was refused for money goes behind the others when the rest is over: a guard, should the refusal be its own after all.
- Failures are told by the bridge itself, for a day; what was read is answered by the receiver, through the queue. A correction that could not be read gets «Поправку не вышло прочитать, напишите её ещё раз ответом на то же
  сообщение»: the paper itself stands, and a photo sent again would be a second one. When nothing of that photo was ever read, he is asked for the photo again.
- **A list that the disk does not give** (no rights, an I/O error) is no broken one: nothing is taken, written, renamed or removed, `status.json` says `on: false` (so the phone keeps its papers), a photo in the chat gets «не могу сохранить…», and it is tried again every minute.
- **A broken list.** An `out/papers.json` that is broken at the start becomes `papers.json.bad`, or `.bad2`, ... when there is one: over no older copy. A new list begins with the month's money from `status.json`; he is told once «Список фото, которые
  ждали чтения, на сервере повреждён. Если я на какое-то не ответил, пришлите его ещё раз». While the `.bad` is there, pages of no job stay until their paper is deleted, or he deletes the broken list on «Данные».
  The papers of the phone app are not lost with the list: a hand-over that still stands in `in/up` becomes a job of the new list (the phone has no copy any more, so reading
  again is the safer side). The price: one that the lost list had read already, with the hand-over not removed yet (the receiver does that when it has filed the paper, seconds later; longer
  only while it is down), is read and paid a second time, inside `bills` and the month, and filed a second time if the first reading had been filed.
- «печатает…» while it works. One job at a time, the oldest first.

## The paper

`Paper.clean` (the API's names to ours), `Paper.again` (the same rules for the bridge's file and our own):

```
{ kind: 'fuel' | 'service' | 'insurance' | 'road' | 'other', title, pages: [1..], date: 'YYYY-MM-DD' | null, time: 'HH:MM' | null, seller, cur, total, odo,
  fuel: { litres, perL, sum, type, odd } | null, items: [{ name, orig, type: 'work' | 'part' | 'fluid' | 'other', qty, sum }], services: [code],
  next: { km, date } | null, until: 'YYYY-MM-DD' | null, unclear, doubts: [{ field, text, values }], said: [field] }
```

At most 10 papers a photo, 60 lines a paper. Two of a receipt's three numbers give the third; `odd`: they do not agree (by more than 2 %). The total stands for the fuel's amount only when nothing else is on the
receipt (no lines, or each of that same amount); else a litre's price that cannot be read stays empty. Codes are taken with any capitals. `services` are codes
(`SERVICE_RU`: `oil`, `oil_filter`, `brake_fluid`, `spark_plugs`, ...); a new one goes there (the schema, the messages and the pages take it from there), into `LATER` below it for the server that is put back, and into `health_rows.js` if the table of the car's state has a row for it.
`until` (0.43.0; the API's `valid_until`): the last day that an insurance, an inspection or a vignette covers, and of nothing else.
Of `doubts` only those are kept that are about one of the seven fields and with values that could stand in it. A field's name here is its name in a set (APP.md `edit`): `cur`, `odo`, `litres`, `perL`, `next`.

## The receiver

A job is done in this order: the pages copied into `papers/files`, the records with their refuels (`papers/index.json`), the prices (`reports/<car>/prices.json`), the answer queued as `paper-<n>` unless the
queue or `sent.json` has it, the job noted as done and told to the bridge (`tg/in/papers.json`). A crash anywhere goes on from there: nothing lost, nothing twice.

- **Order.** An old photo may wait for days while newer ones are read. `seen` is the highest `n` with nothing open up to it, `done` lists those finished above it; the bridge is told `seen` and `gone` only. A job that
  cannot be done now does not hold the others up.
- **A record**: `{ id: '<n>-<k>', n, k, last, car, at, note, files, paper, re, refuel: { odo, lo, t } | null, cut?, up?, rev?, read?, mine?, mineAt?, asRead?, from?, ok?, top?, table? }`. `n`: the photo's job, `last`: the job it comes from (a correction's is later). A correction replaces all records of its photo,
  but does not bring back what he deleted on the site: `cut` lists the faces (kind, date, time, total, currency) of the photo's papers that he deleted one by one. In the new result those that he kept are found first,
  then each of `cut` takes out one of the others (all stay when nothing would be left): of two alike, or of two that come back as one, the kept one stays. A paper that is read with another face the next time does come back. A paper keeps its id through every reading (0.42.0): by its face, else its place, else its kind. An id is never given to another paper: `top` remembers the highest `k` that the photo had. Words or pages from the app for a paper that is deleted are dropped on both sides: the receiver takes the hand-over away, the bridge ends the job (`del`) before anything is paid when `now.json` does not list that `k`, and `take()` passes such a reading over. The newest 2 000 are kept.
- **The table of the car's state** (0.43.0, HEALTH.md) is counted from these records. A change of them is compared before and after, and what it changed is said in one line: in the answer in Telegram, in the app's, and in the record (`table`) for the paper's card.
- **Records of before 0.43.0** stay as they are, not a byte is rewritten, and nothing of them is read again: a request costs money. They have no `until`; he can type it. In a record on the disk `services` has only the works that 0.42.0 knows; when there are others anywhere in the record the whole list is beside each, `works` (`paper.js stored`, `restored`; HEALTH.md «Back to 0.42.0»).
- **The car**: that of the refuel, else the one that drove last.
- **`index.json` lost**: made again from the bridge's file, without an answer to photos over a day old. The price of a photo that the bridge has forgotten too stays in `prices.json`, until a new receipt of that refuel takes its place. One that cannot be read now is never written over; a broken one is kept as `index.json.bad`, for 60 days (`lib/bad_files.js`; the bridge's broken `papers.json` likewise): a paper that he deletes goes out of it as well, blanks in its place, so that the rest can still be mended. The file is read up to 32 MiB and never written past 28 (`savePapers`; edits by hand stop at 20): a change that would make it longer is refused and the file on the disk stays.

### What the owner typed

What he types over a paper in the app (`edit()`, `paper.js typed`) is kept beside what Claude read and laid over it last: `mine` `{ field: value }`, `mineAt` when, `read` the paper as read, and `paper`, what counts everywhere, is `Paper.withMine(read, mine)`. So the
refuel and its price, the sums, «Обслуживание», the site and Telegram follow without knowing of it. `asRead`: fields that he left as they were read, or put back to it (an answer to a question); they are his too, but not «corrected». The refuel is looked for anew when the kind, the
date, the time or the litres changed. Of a price typed in Telegram and a paper's the later one counts, by when he typed the paper's.

**It wins over every later reading**: his words in the app, a page more, a reply in Telegram. One thing takes a typed field away: **words of his that are newer than it and about that very field**. Whether they are is not guessed from the words: Claude names in `said` the fields for which the
correction gives a value, and the receiver drops those from `mine`, only for a job with words and only fields typed before them. When in doubt (nothing in `said`, a page without words) what he typed stays, and he sees it: the worst case is that he corrects the field by hand once more.
Of litres, the price of a litre and the total, a said one is kept as if typed when he typed another of the three: else his older number would outweigh the newer words.

**Of a list only what he did to it is his** (`paper.js merge`: `items`, `services`, `next`). `mine.items` is the list as he left it, the list as read is what it stands over (`from`, when that is not `read`'s own). A later reading is merged in line by line: what he changed, took out or added
stays, a line he did not touch is as it is read now, lines of a new page come in. Claude is told his values and mostly repeats them, so a line is known by either of its two forms: the same whole, the printed words, the name, the sum; nothing is there twice. Newer words of his about the lines
change one that he typed only when they give it a third value. When nothing of his is left in a list, it is Claude's again.

**Litres × price = total.** What he typed stands. When the three no longer agree, the price of a litre follows from the other two unless he typed it; the total is what was paid and is never worked out from the others; what cannot be settled so is asked (`odd`).

`rev` grows with every change of the values (an edit, a reading, not «Всё верно»); a record without one has `last`. An edit with an old `rev` changes nothing: two phones, or a reading that came in between.

### Questions

`report_text.js concerns`: everything that is asked or warned of a paper, each with a key made of what it is about (the field and its value; the three numbers; the mileage; the twin's face; of `unclear` the fact alone, as Claude words it anew each time). In the app a concern with answers to choose from is a question, the others are notes, `unclear` is a quiet line that is gone once he has typed anything into the paper;
the site and Telegram have all of them as warnings. Of a field that he typed nothing is asked, nor of one that his words have just settled. «Всё верно» (`confirm()`) keeps the keys of that moment in `ok`: those are not said again, there or anywhere, also after another reading; a new key is. Only of a paper that still has the `rev` he saw, when the app sends it. A mileage unlike the car's that he confirmed counts as one he typed, also in «Обслуживание».

**Going back to a receiver before 0.42.0** needs nothing and loses nothing: it takes `paper`, where his values stand already, and leaves the other members alone. It would not see the questions; it shows the warnings of confirmed papers again; and a correction in Telegram there makes the
photo's records anew, without `mine` and `ok`: what he had typed there counts no more than what is read. A fuel price that he had typed in Telegram before he corrected the receipt in the app can count again there: 0.41.1 does not know when the receipt was corrected. Look at the refuel's price after going back. Words handed over in the app and not read yet fail there as a document that could not be read, pages for a paper become a paper of their own. Papers filed by 0.38 to 0.41 are read as they are, no step is needed.

### The refuel of a receipt

A refuel lies between the end of the trip before it and the moment the gauge showed it. A photo sent as a reply to a refuel's message goes to that one, unless a later one has it; after a
correction it moves when its date fits a free refuel and not that one (he answered the wrong message). Receipts with a date are placed before those without. Else:

- the time on the receipt (in the trip's zone, else `RECV_TZ`) is within that window, 3 h either way; without a time that day touches it; without a date: only the newest refuel that fits, of the 14 days before the photo;
- the litres agree: within 6 l or 20 %, whichever is more; where the last kilometres before the pump were not recorded, more is fine too;
- of several: first one that the gauge showed within 30 min of the time on the receipt, then one within 30 min of its window, then by the litres (a difference up to 3 l says nothing: the gauge has whole litres), then by the time;
- one refuel has one receipt. A second one stays without («У этой заправки уже есть другой чек»), it is not given to a free neighbour that fits worse, by the time or by the litres. One without a date goes to no older refuel and waits for the next: «У этой
  заправки уже есть другой чек. Когда с машины придёт следующая, проверю и её».

**The usual photo is taken at the pump, before the trip has come.** So a receipt more than 30 min later than a refuel is given to it only once a later trip is there («Заправка ещё не пришла с машины: привяжу сам»), and receipts without
a refuel are tried again at every sweep, before the refuels' messages are made, for 30 days. A receipt without a date, sent from the pump, can land on the refuel before while that one has no receipt; the answer names the refuel, so he can see it.

**Trips come late and are counted out of order**, so the best refuel may still move. A receipt then waits (the same words) and takes no other one meanwhile, by the rule of the refuel's message (`report_web.js unsettled`): a trip before it is
on the server and not counted yet (one that failed twice is not waited for), or the kilometres before the pump are missing and its trip came less than `RECV_REPORT_WAIT_H` ago. A receipt over 30 days old does not wait, and a correction keeps the refuel that its photo had.

### The price

A receipt with its refuel writes that refuel's record in `prices.json` (REPORTS.md «The price»): `{ id: 'paper-<n>', odo, lo, t, litres, more, value, per: 'l', cur, at, doc: '<record>', typed? }`, no `n`. Only when the litre's price is
plausible in its currency (`fuel_price.js judge`); a total alone gives none, and the answer says so. All prices with `doc` are made anew from the records at every change, so a deleted or corrected paper takes its price along (but see «`index.json` lost»). Of a typed
price and a receipt the later one counts; a typed one that was replaced is kept in `typed` and stands again when the paper goes.

The refuel's message then has the receipt instead of the question:

```
⛽ Заправка 23.12 19:00: ≈45 л
На прошлом баке: 240 км, ≈38 л (≈16 л/100 км), ≈7 640 дин
По чеку: 45,62 л, 9 170 дин (201 дин/л)
Километр: ≈32 дин
https://<RECV_DOMAIN>/car
```

### The answer (`report_text.js paperMessage`)

```
🔧 Замена масла · 12.11.2026 · Primer Servis
Пробег 42 310 км
· замена масла и фильтра — 6 000 дин
· масло 5W-30 × 5 — 15 000 дин
· фильтр масляный — 2 500 дин
· щётки × 2 — 7 000 дин
Итого 30 500 дин
Следующее ТО: 57 310 км или 12.11.2027

Не так? Ответьте на это сообщение, что исправить, или «удали»
https://<RECV_DOMAIN>/papers
```

Several papers of one photo in one message; at most 4 000 characters, with fewer lines (12, 6, 3, none) when there is much. Without a mileage on the paper «Пробег тогда ≈42 300 км»: the odometer between the ends of the trips around that time (up to 3 days before the
first and after the last). Warnings: the numbers of a receipt do not agree, a litre's price that cannot be one, a mileage over 300 km + 200 km a day away from the nearest trip's («Пробег на бумаге не похож на машину»), a paper with
the same kind, date, time and total as another one (it still counts in the sums), `unclear`.

**«Обслуживание»** (`service()`; the site's «Состояние» shows the oil of it, the old look all: every work has its row on «Техсостояние», HEALTH.md): each work once, by its newest paper, with the kilometres since by the newest odometer; the engine's oil apart. A paper without a date stands behind every dated one, whenever it was
sent, and its work has «дата не видна» for a date. A mileage that does not fit the car is replaced by that of the trips. When an oil service names the next one, that is the term of the oil alone (the next service need not repeat every work); the paper of another work without oil gives that work its own. It is shown with what is left, by the kilometres and by
the date: «осталось 14 650 км и 2 дня», «срок сегодня»; overdue by either one, a warning: «пройдено лишних 150 км», «срок прошёл 15 дней назад». «Следующая замена» for the oil, «Следующее ТО» for the others.

## Files

```
data/tg/out/papers.json          T  { v: 1, spent: { '202612': 1.24 }, papers: [job], lost? }   the newest 60 jobs, up to 200 the receiver has not taken or not put into papers/unread; lost: begun anew, he is still to be told
data/tg/out/papers.json.bad      T  one that could not be read at a start («A broken list»), then .bad2, ...: until he deletes it on «Данные»
data/tg/out/papers/<n>-<i>.<ext> T  the pages, n the paper's first job, i from 1, ext by the bytes: jpg png webp gif pdf; gone 60 days after they came, once the receiver has its own copies (of a failed one: in papers/unread)
data/tg/in/papers.json           R  { v: 1, seen: n, gone: [n], kept?: [n] }                taken over; deleted by the owner; could not be read, and lie in papers/unread
data/tg/in/up/<id>-<i>.<jpg|pdf> R  a page of a paper from the phone app, as the phone sent it (0600; the folder 0700); the bridge only reads here
data/tg/in/now.json              R  { v: 1, papers: [{ n, last, pages, note, list: [{ k, paper, typed: [field] }] }] }     how the papers stand that he changed by hand, or that a correction from the app is under way for; at most 100 photos, 3 MiB
data/tg/in/up/<id>.json          R  { v: 1, id, at, note, pages: [{ ext, size }], of?, k?, said?, say? }  the manifest, written last: the hand-over. Removed by the receiver, the manifest first. say: { text, at, tz, me, recent, cars, mine }, the only place of his words; said: a correction of a record that was said (then v: 2)
data/papers/unread/              R  <n>-<i>.<ext> and <n>.json { v: 1, n, up (null: from the chat), at, why, note, of, said? }: papers that could not be read, until he deletes them; said: true, no page: words of which no record could be made, in note
data/papers/uploads.json         R  { v: 1, ups: [{ id, at, say?, bad?, set? }] }                  the ids whose hand-over was removed: 60 days, at most 2000 (say: true, something said: counted apart); uploads.json.bad: a broken one
data/papers/up_by.json           R  { v: 1, by: { id: phone } }                                    whose the papers on their way and those of the last day are (APP.md «Several phones»)
data/papers/me.json              R  { v, tone, adapt, asked, loose, lines, grown, ids, salt, seen }     how he is talked to and what is remembered of him (VOICE.md); me.json.bad: a broken one
data/tg/out/status.json          T  papers: { on, why: null | 'no_key' | 'key' | 'model' | 'money' | 'limit', month_usd, limit_usd, month_n, say: true }     say: this bridge knows what to do with something said; the receiver takes none without it
data/tg/in/faults.json           R  { v: 1, series: 'F40' | null, ask: ['<address>:<CODE>'] }: the codes to explain, 60 at most
data/tg/out/faults.json          T  { v: 1, dict: { '<address>:<CODE>': { at, ru: '…' | null, text, care, src, part?, next? } }, bills, tries, next, why }: 1000 at most, the oldest go
                                    status.json also has faults: { why: null | 'no_key' | 'key' | 'money' | 'model' | 'limit' | 'small' | 'again', known: n }
data/tg/in/cars.json             R  { v: 1, ask: [{ key: '<16 hex>', card: { make, model, series, engine, year, power, turbo, gear, awd, kw } }] }: the cards to ask about; only with RECV_CLAUDE_CARS=on
data/tg/out/cars.json            T  { v: 1, cars: { <key>: { at, of: { power, gear, awd }, rows: { <row>: { km, months, none, why: 'engine' | 'drive' } } } }, bills, tries, next, why, bad: { <key>: n } }: 500 at most, the oldest go. rows {}: asked, nothing to be believed
                                    status.json also has cars: as faults
data/papers/index.json           R  { v: 1, seen, done: [n], gone: [n], papers: [record] }  the receiver's alone; index.json.bad: a broken one
data/papers/marks.json           R  { v: 1, cars: { <car>: marks } }                       his marks in the table of the car's state (HEALTH.md); marks.json.bad: a broken one
data/papers/files/<n>-<i>.<ext>  R  its copies of the pages, until the paper is deleted
```

T: the bridge writes, R: the receiver. A job: `{ n, u: [update_id], mg, at, note, re, of, k?, del?, up?, pages: [{ f, kind, mid, name, size }], state: 'new' | 'read' | 'failed', tries, bills, next, why, told, knows?, result: [paper] | null, model, usd, done }`. `n` only grows
and is never one of `prices.json`. Of something said also `say: true`, `notes` (one a record), `line`, `text` (failed: the words for him), `heard` (gone with the manifest) and `day`, and `pages: []`; `said`, `words` on a correction of such a record. A record of the receiver's then has `src: 'say'`, `said: <up>`, a `note` of its own and, the first, `line`. `up`: the id of a paper from the phone app (then `u` is empty and the pages have no `f` and no `mid`). `knows`: the reasons to wait that he was told of for this one; `limit` among them: he was told that
the month's money is used up. `month_n` counts the read jobs still in the file, so it is the least there were.

The receiver does not trust the bridge's files (REPORTS.md «Files»): plain files opened without following links, `papers.json` up to 4 MiB, a page up to 15 MiB with a name of ours and the bytes of its type, every field checked again.
The bridge reads `in/up` the same way: a manifest up to 64 KiB with every field checked, a page as a plain file of exactly the size the manifest says.

## Pages and API

Behind the login like the rest (API.md):

- `GET /papers`: «Документы», in both looks. `GET /ui/api/papers[?m=<code>]` (and `unread: [{ id, sentText, why, note, pages }]` when there are photos or words that came to nothing; the phone's answer has no such member):

```
{ state: { on, why: '<words>' | null, month: '1,24 $ из 10 $' | null, seen: the bridge ever ran },      on with a why: photos wait
  totals: [{ year, rows: [{ kind, label, sums: ['84 300 дин', '120 €'], n }] }],      newest year first; a paper without a date by the day it was sent
  papers: [{ id, car, kind, label, title, dateText, time, sentText, seller, total, odo, odoEst, fuel: { text, refuel, waiting } | null,
             items: [{ name, orig, type, qty, sum }], services: ['масло в двигателе'], next, until, note, warn: ['…'], pages: [{ href, pdf }] }],      newest first
  message }
```

  `why` is first of all Telegram's own: «Telegram выключен», or «мост Telegram не отвечает» when the bridge's status is over 15 min old; both looks then link to `/tg`.
  The phone app's `GET /api/app/v1/papers` is this answer with more fields (APP.md): `send`, `waiting`, `choices`, and in each paper what looking it over needs; the site's has none of them: it shows a paper with what he typed and without the warnings he confirmed, corrects nothing itself, and a paper from the app is shown here like any other.
- `GET /ui/papers/<n>-<i>.<ext>`: a page from `papers/files`; `Content-Security-Policy: default-src 'none'; sandbox`, `private, no-store`, a PDF as an attachment.
- `POST /papers/delete` (`id`): the record, its price, and the photos when no other paper of them is left; 303 to `/papers?m=` `deleted`, `nopaper`, `norep` or `error`. Both looks ask first («Вернуть будет нельзя»); the old one does it without a script, in a `<details>`.
- `GET /ui/api/car` has `service: null | { oil: { dateText, odo, ago, next, left, leftDays, est } | null, last: [{ label, dateText, odo, ago, next, left, leftDays }] }`: ready texts or null (`dateText`: no date on the paper; `left`
  «−150 км»: overdue), `leftDays` a number or null: days till the date of the next one, 0 today, below 0 overdue; `est`: the mileage is by the trips. `GET /ui/api/tg` has `papers`, the same object as `state` above.
  `oil` is the row of the oil in the table of the car's state (HEALTH.md), so an oil change that he marked without a paper is there too.

## Logs

- Bridge: `tg_paper` (kind `photo`, `fix`, `add` for a file added to a paper, `app` for a paper from the phone app, or `say` for something said; result `read`, `failed`, `again`, `rest`; why: what it waits for or how it failed, `money`, `request` and the others above, `busy`: no answer or a passing error, `telegram`: no file, `disk`: a page of the app's
  paper cannot be read now, `gone`: it is not there, `file` also for a manifest that cannot be used; status, type: the API's error; code: the API's own, else for a 400 the word of ours («The
  answer»), else the network's; req: its request id, for Anthropic's support; ms, pages, tries), once at the start for a setting that was not understood (why `setting`, name), `tg_cmd` with kind `paper`, or `other` for a video or a voice.
  An error's own text is never logged: it can quote the request. `tg_faults`: a question about fault codes: result `ok`, `refused`, `bad` (an answer of no use), `lost`, `again` or `error`, `n` codes, `left` those that no page explains; never a code.
- Receiver: `report_papers` (n, kind `photo`, `correction`, `added`, `site`, `page`, `say` (something said), `edit` (typed in the app) or `ok` (confirmed; n: how many), result `saved`, `deleted`, `gone`, `late`, `empty`, `skip` or `error`, why, reason); for the hand-overs of the app's papers
  kind `upload` with result `handed` (filed, or put aside), `old` (taken back by the owner, or a paper that waited) or `error` (reason); and `app_upload` and `app_paper`, a line a request of the app (APP.md «Never logged»).
  Never an upload's id, its note or a file's name, on either side, nor a word of what was said or how long it was.

`docker compose logs tg | grep tg_paper` is the place to look when photos wait and the owner sees no reason: for a `status` 400 `code` says it: `workspace` (the key's scope), `retention`, `limit`, `credit`, or the part of our request that was
refused (`schema`, `beta`, ...). No `code`: a wording that the docs did not have.

## Tests

Offline, with made-up papers, a fake Telegram and a fake Claude API on 127.0.0.1 and a network fuse; no key, no real request:

- `node tools/papers_bridge_check.js`: the settings, the exact request, albums, files, crashes and what a restart costs, a broken `papers.json`, every status and `stop_reason`, the waits, the limits, corrections, what is kept, secrets, the place of the shot;
  the papers handed over from the app (`tg/in/up` read-only all the while): the job, the copy, manifests that cannot be used, crashes, the job kept while its manifest stands, no chat, no token, the month's limit; his words and more pages from the app, a paper the bridge has forgotten, what Telegram is not told; things said (part 17): the request, the money, the order, where the words are and when they go, corrections of such a record.
- `node tools/papers_check.js`: refuels (late trips, two in one trip, receipts without a date), prices, several papers, crashes, a hostile bridge, the photos' route, the pages, «Обслуживание» and its terms; an app paper's job; what he typed against later readings, the questions and «Всё верно», values field by field, records from before 0.42.0; records that were said (part 12).
- `node tools/cars_check.js`: Claude's question about a car's intervals: what goes out, what is believed, one question for a card, the money, troubles, the switch.
- `node tools/faults_check.js` §6: the codes of faults: the exact request, the money, what is believed, pauses and troubles.
- `node tools/papers_e2e_check.js`: the real receiver and the real bridge on one data folder, a fake Telegram and a fake Claude: a work order, a receipt at the pump, corrections, deletion, both killed at chosen moments, the page's answers against `web/src/lib/types.ts`;
  a phone paired by the site's code that sends two pages and a PDF through the app's requests, corrects one by hand and in words, adds a page, confirms and deletes, a picture that fails, the chat unbound, and such papers among the kills;
  things said with odd words (part 7): a record, a refusal, a broken answer, no money, a correction, a deletion, and after each every file of the data folder and every log line searched for them; things said among the kills too.
- `node tools/health_check.js`, `node tools/health_web_check.js`: the table of the car's state (HEALTH.md); among them that records of 0.42.0 stay byte for byte and that a server put back to it can read those of now.
- `node tools/app_check.js` (sections 7 to 9): the app's requests against the real receiver with the bridge played by its files: what is refused, the bounds, the hand-over and its removal, the rows, crashes between the steps; things said, their bounds, the tone and the memory (section 9).

What they cannot show is how well a real paper is read: that takes a real key and the owner's eye.
