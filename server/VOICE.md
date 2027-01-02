# Say it, and it is written down

A person tells the app what happened, the way he would tell a friend: «десять косарей за химчистку отдал». The server has Claude turn it into a record like one from a paper (PAPERS.md), and answers one line in the tone he has chosen. This page: what is asked and believed, where his words are and when they go, the tone and the memory. The app's requests: APP.md «Saying it». The way through the two processes is that of a paper from the app: PAPERS.md «From the app».

| part | what |
|---|---|
| `tg/say.js` | what is asked of Claude, what of the answer is believed, the words for him |
| `tg/say_sum.js` | the numbers and currencies in his words, every reading of them |
| `tg/say_terms.js`, `lib/terms.js` | the service intervals in what he said («Intervals»): what is asked and believed of them; their rows, bounds and words, for both processes |
| `lib/report_terms.js` | the receiver's half of them: which cars there are, and what was understood handed on to the table of the car's state |
| `lib/me.js` | the tone, «Подстраиваться под меня», the question asked once, the remembered lines; checks the bodies of `say` and `me` |
| `tg/say_tone.json` | examples of the tone `own`, and the rude word lists of the checks |
| `tg/claude.js` | the request itself (`ask`), its errors and its price: the same client as for papers |
| `tg/papers.js` | the job: `talk()`; a correction of a record that was said: `corrected` in say.js |
| `lib/report_uploads.js`, `lib/report_papers.js` | the hand-over, its bounds, its end and what is learnt then; the records |
| `lib/app_web.js`, `lib/report_web.js` | `POST say`, `GET` and `POST me` |
| tests | `node tools/say_check.js` (the core), part 17 of `papers_bridge_check.js`, 12 of `papers_check.js`, 9 of `app_check.js`, 7 of `papers_e2e_check.js` (both processes, then every file and log is searched for his words); offline, Claude is played |

## The way of a thing said
1. The app sends `{ id, text, at, tz }`. The receiver writes one manifest, `tg/in/up/<id>.json`: `{ v: 1, id, at, note: null, pages: [], say: { text, at, tz, me, recent, cars, mine } }`. `at` outside is the time of the hand-over, inside that of the saying (a phone without a connection sends later: up to 31 days back count).
   `me`: the state of `papers/me.json`; `recent`: the currencies of his last 5 records; `cars`, `mine`: which cars there are and which intervals are his own («Intervals»), for the bridge alone and not for Claude.
2. The bridge makes a job of it, `{ up, say: true, pages: [] }`, without his words, and reads them out of the manifest when it asks. What was said goes before the photos that wait: he is looking at the screen. Two things said one after the other: what the first one taught counts for the second already, though the receiver has not written it down yet.
3. The job ends with `result`, `notes`, `line` or with `why` and `text`, and with `heard`, what may be learnt (checked values, not a sentence), and `intervals`, when he said how often something is to be changed.
4. The receiver files the records (`src: 'say'`, `said: <id>`, each with its own `note`, the first with `line`), learns from `heard` into `papers/me.json`, writes `intervals` down as marks of the car, writes the id into `papers/uploads.json` and removes the manifest, in this order. A crash in between repeats a step and doubles nothing: me.js knows the ids it has learnt from. A tone that he has changed meanwhile stands.
5. The app finds the records by `said`, or a row that failed with the words for it, in the next `GET papers`.

## What is asked
One request without files: the rules and the tone as the system prompt; as his turn the day and the time where he is, the 14 days before it with their weekdays, the remembered lines, his words between `<said>` marks. Effort `medium`, at most 6000 tokens, the fallback of the papers (none for Haiku), no `thinking` member: it cannot be off on Opus and Sonnet 5.6, and is adaptive when nothing is said of it. The answer is JSON by a schema with 9 fields of two types (models up to 5.5 take 16). An answer that ended as `schema_enforcement_failed` is asked for once more, like a paper's.
The model is that of the papers, `RECV_CLAUDE_MODEL`. The money comes out of the same month (`RECV_CLAUDE_USD`): before a request goes out a full answer is counted (`Say.lost`), afterwards what it really cost.

| model | about, a thing said | kept back before the answer |
|---|---|---|
| `claude-opus-5-6` (default) | $0.035 | $0.12 |
| `claude-sonnet-5-6` | $0.015 | $0.06 |
| `claude-haiku-5-5` | under $0.01 | $0.003 |

The middle column is an estimate from the lengths, not measured. The right one is the output alone, as for the papers; what goes in (about $0.02 with Opus) is not in it. The intervals have made the question some 750 tokens longer: 0.3 cents a thing said with Opus, 0.15 with Sonnet. Three requests that may be billed at most.

## What is believed
- **Verdict**: `record`, `interval`, `question`, `memory`, `other`, `harm`. Only `record` writes a record, only `record` and `interval` a service interval (the next part).
- **A record** goes through `Paper.clean`, as one from a photo: `pages: []`. The total has to stand in his words (`total_words`), read in the full length in which he said it («десять» of «десять тысяч» is 10 000), in one way only, and not taken back after («ой, нет, за девятьсот»); else it is written down
  with a question. So is a sum with its money that the answer left out. A mileage, litres, a price of a litre, a number of things and the sum of an item that he did not say are dropped.
- **What was not done**: a top-up, a check, advice, a refusal in the title («Долив масла») takes the work out of `services`, whatever Claude put there (`health_rows.js weak()`).
- **Currency**: the one beside the number; else the one that Claude gives, when he named it or a remembered word of his has it; else the usual one: a remembered line, then `RECV_CURRENCY`, then that of his last records when they all agree. None of these: a question.
- **Day**: by his time zone, the day he said it when he names none. A day to come is no day: today, with a question.
- **Bought and not fitted** (`done: false`): the works (`services`) are emptied by code, so «Обслуживание» does not count it.
- **Questions** (`doubts`, at most 3) have words of ours; of Claude's only the field and the values count.
- **The line**: the fact is made by us from the cleaned records, then what became of a thing to remember, then Claude's joke when the tone has jokes, it fits into 120 characters and has no figure in it.
- A question about the car, a thing about the memory, harm, a refusal: words of ours. Only for small talk Claude's own sentence is shown, after the same checks.

## Intervals

«Масло и фильтра каждые 4 тысячи, коробка, раздатка и так далее раз в 40» sets intervals of his own in the table of the car's state (HEALTH.md), the same marks that the app makes by hand: he sees them there and undoes them there. The row of the thing said has `kind: "interval"` and the answer: «Записал: масло, воздушный и салонный фильтр каждые 4 000 км; коробка, раздатка, редуктор, муфта каждые 40 000 км». With a work or an expense in the same breath both are written, and the line tells of both.

Two have to agree on every number, Claude and the reading of his words by code (`say_terms.js read`, on the numbers of `say_sum.js`):
- **How often**: «каждые 4 тысячи», «раз в 4к», «раз в 40» (a bare number is thousands of kilometres), miles (by 1.609, to a hundred), «раз в два года», «раз в полгода», «два раза в год», «ежегодно», both kinds together. He has to speak of how often at all: «масло 4к» can be a price, a mileage or an interval, and is asked about. So can a number beside a time: «масло раз в год 4 тысячи», «каждый год на масло 8 тысяч уходит»; it is kilometres only behind «каждые» or «раз в», with «км» or behind «или».
- **What is none**: a number with its money («раз в 4 тысячи рублей»), where the car stood («на 40 тысячах»), a range, weeks, hours, a number that he took back, a number that only one of the two has read. A number that a record took as its sum is no interval, and «каждые 4 тысячи» is neither a sum nor a mileage of a record.
- **What for**: only what he named. «Фильтра» are the air and the cabin filter, «масляный фильтр» the oil; «масло в редукторе» is no engine oil; «и так далее» after one of the drive's oils is all four. The same work with two numbers is a question.
- **Bounds** for each work (`lib/terms.js`), narrower than those of the app's own form: a number that was only heard has to be believable.
- **The car**: the one that drove last, unless he names another («на иксе»): by the names of its card, or by the name that is remembered when there is one car. A name that fits none or two of them: nothing is written, and he is told to do it in «Состоянии».
- **«Верни как было»**: the works that he names; without any those of the last time he set some; «все» all of them.

In doubt nothing of it is written, not a part either, and he is asked in our words. A record beside it stands, and its line says that the interval was not written. A work whose interval he changed after he said this, by hand or by saying something else, stays as he left it, whichever the bridge has ready first. The mark's id follows from the id of the thing said, so a crash writes nothing twice; the row says «Записал» only once the marks are on the disk.

## Whose business it is
- Everything that Claude writes freely (title, seller, a work's name, note, joke, answer) is dropped, with plain words of ours in its place, when it has: a first name of the list, a word that he said with a capital, another person, love life, health, politics, religion, an address, swearing (but for the joke in «Кореш»), a word hidden with asterisks, or six words in a row out of what he said.
  Both alphabets are looked through: a Latin word is tried in our letters too. A Latin word stays in a title only as a known make, or when he said it beside a word of the matter. The note has a closed list of words, all about the car.
  A title, a line and a fuel are the work or the thing alone: from a small word on (за, после, до, у, ...) that ties something else than the car, the road or its state to it, they are cut off («штраф за пьянку» is «Штраф», «бензин до казино» is «Бензин»), and when nothing of the car is left («взятка гаишнику») a plain word of ours stands there. «Штраф за стоянку» stays. (`say.js subject`)
  A seller has to stand in his words, and a first name or a surname without a company's word is none («Автосервис Кузнецов» is one).
  A list never has all names. A rare one that the recogniser wrote small can get through in a title. The prompt forbids it; the card shows the value and it can be changed.
- **Harm** (a grave crime, somebody hurt or in danger): no record, no joke, nothing remembered; a plain sentence with the emergency number. A fine or bent metal is a plain record. It is Claude that decides which it is; there is no second check of that by code.
- **His words are not kept**: see the next part.

## Where his words are
- **In the manifest alone**, `tg/in/up/<id>.json`, from the request until the job is over; one that the bridge never took stays until it is there again. When nothing could be made of the words (no answer, a refusal, too long; not when they were understood and are no record), they lie in `papers/unread/<n>.json` and on «Документы» under «Не прочитано» until he deletes them there: the phone has forgotten them. Not in the list of jobs, a record, `uploads.json`, a log, an error or the answer to the app; how long they were is not logged either. The one exception is a word he asks to remember («косарь»).
- What is read out of them (checked values, plain words) is in the bridge's list like a paper's result. `heard` and `intervals` leave it once the manifest is gone, `line` and `text` 8 days after the end. `line` leaves the record when he confirms, corrects or deletes any record of that thing, else after a day.
- **A correction in words of a record that was said** («нет, за девятьсот»: `POST paper/say`; the chat has no message of it to reply to) can tell a story too. Its manifest has `said: true` and `v: 2`, its words are in the job as `note` only while it is read, and are emptied when it is over (`words: true` stays: there were some).
  The answer's texts go through the same checks (`Say.corrected`): one that holds a sentence of his, a person or the like is not taken. The former text stays when there are as many records as before, else a plain word of ours stands there. With pages added to it what is printed there passes, unless it holds one of his words.
  A paper that came as a photo keeps the correction's words as `note`, as always.
- Anthropic gets the words and keeps them as it keeps a paper (PAPERS.md «Privacy»: 30 days with Opus 5.6). Telegram is told nothing of a thing said, written down or failed: the app shows both.
- **Three places where they can outlive that**, all on the owner's own server: `out/papers.json.bad` when the bridge's list broke while a correction of a said record waited in it; a tmp file (`reports/tmp`, for such a correction `tg/tmp-n` too) after a crash in the middle of a write, until that process starts next; a backup of `data/` made while something waited: leave `tg/in/up` out of it (README «Резервная копия»).

## The tone
`calm` (default, «вы», no jokes), `own` («ты», jokes, no swearing), `mate` («ты», jokes, swearing). Only `POST me` changes it; no words and no answer of Claude's do. Jokes are about the car, the road and the money.
The project has no examples with swearing: `mate` goes with those of `own` and the rule that swearing is welcome. A server can have its own in `data/tg/say_mate.json`, `{ "v": 1, "mate": [{ "said": "…", "joke": "…" }] }`, 10 at most, read when the bridge starts (`tg_tone` in the log says how many were taken). One that a joke of Claude's could not be (a name, a figure, more than 80 characters) is left out.
The question «можно попроще?» (`may: "ask"`) is due after one thing said with swearing or two said loosely, in the calm tone, with adapting on. Any choice of a tone ends it for good.

## The memory
At most 12 lines of up to 80 characters. A line is not a text but a kind with checked values, and the words are ours:

| kind | example |
|---|---|
| `talk` | Отвечать коротко · Можно шутить · Без шуток · Обращаться на «ты» · Обращаться на «вы» · Без мата |
| `word` | «косарь» = 1 000 дин |
| `currency` | Обычная валюта: RSD |
| `place` | Мойка: обычно Blesk |
| `price` | Мойка: обычно 800 дин |
| `car` | Машину зовёт «Ласточка» |

- There is no kind for anything else, and the three free words (his word, a place, the car's name) are looked through by the lists above, for other money, a street with its house, a surname, clinics, clubs, parties. In doubt it is refused. Every word, sum and currency of a line has to stand in what he said. A car called by a person's name is refused too: nobody can tell the two apart.
- A line comes when he asks («запомни…», judged by his words and not by Claude's opinion; beside a record only at the beginning of a piece of the sentence that holds the value, and never after «написано», «он сказал») or when the same was said twice. At most one new line a day; a newer value in the place of an older one is no new line. A usual price or currency is never taken from one breath with a payment: he is told to say it by itself.
- What was said once is kept as a salted hash of the checked values, for 90 days, no words. What he deleted comes back only when he asks for it. «Забыть всё» removes the lines and the hashes.
- «забудь…» by voice deletes only the lines that Claude names and only when he said such a word.
- With the switch off nothing goes along to Claude, nothing is used and nothing is added; the list stays until he deletes it.
- The state is `papers/me.json`, one person's own: `{ v, tone, adapt, asked, loose, lines, grown, ids, salt, seen }`. It is written by the receiver only. What is forgotten (by the app, by voice), and with adapting switched off all of the lines, goes out of what he said that still waits for the bridge too, before `me.json` is written. One that cannot be parsed is put aside as `me.json.bad` and begun anew (a line forgotten goes out of that copy too, all of them take the copy with them, and after 60 days it goes by itself); one that cannot be read now (the disk) refuses a thing said rather than forget him.

## Bounds
60 things said in any 24 hours for all phones, counted apart from the 30 papers; 1000 characters and 16 KiB a request; one in flight a phone. The 20 that wait, the disk and the month are shared with the papers. `POST me` counts with the changes by hand, 60 a minute.

## Going back to 0.42.0
Nothing has to be done and nothing is lost: records that were said are records like others there, and `me.json` is left alone until the newer version is back. Something that was not read yet when the server went back fails there as a paper that could not be read, and has to be said again:
one that was handed over and not taken, and a correction of a said record, without a request; one that the bridge had taken already may cost one more request, without his words in it (a few cents). Before going back look that nothing waits in «Документы». A correction in words that is made on 0.42.0 is kept there as the note of the record, like any other: the promise above is this version's.
