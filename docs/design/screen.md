# The people page ("My orders")

A function of the simulator, at `ask/` (goal: [`../product.md`](../product.md)); the simulator is the front page. Code: `src/ask/`. Checked in Node by
`scripts/test_ask_page.js`, in Chrome by `scripts/e2e/ask.js`.

## Who comes, and the first ten seconds

Someone who runs a small warehouse where people pick by hand, has an order export from a shop or a WMS, and decides
staff with a spreadsheet. They have never seen a simulator. In ten seconds they want to know: *what does this tell
me, is it about my kind of problem, and what do I have to give it?* So the page opens on a finished answer, written
as a sentence they could say in a meeting, with the crew sizes beside it, and the place for their own file right
below. The 3D view comes last: it makes the answer believable, it is not the reason to come.

## Layout (one column on a phone, two from 900 px)

The owner's decision of 2026-12-27: plain, short and visibly a part of the simulator. At the top the simulator's own
header (`src/static/studio.css` `.wm_header`, copied into `ask.css` rather than loaded: the logo, "3D WMS Simulator", "3D
warehouse" back to the root with `?lang=`, the language), white with hairlines, the orange `#b83b0e` the one accent (a lighter
`#f0875a` on the dark page); the chart's one series stays blue. One filled button in view at a time: the room form's is "How
many people does this room need?", its steppers, units, "What if" and ready changes are quiet (a chosen one by an orange
edge, weight and a light tint, and aria-pressed), and its list of places has the page's file button, not the browser's.
A headline or part the program gives the focus to has no ring; every control keeps its own. The title is a page title, "My orders". The inputs come first:
the drop zone with one line of help, the deadline, "Describe your warehouse"; then the answer, beside them from 900 px. Under
the answer only closed folds with plain headings. At 1440x900 the answer, its chart and the drop zone are all in view; on a
phone the drop zone is first, on the first screen, and the example's day played through comes right after the chart
(`scripts/e2e/ask.js` checks both).

1. **Answer** (left column; top on a phone). A label says whose orders these are ("Example: one day of a shoe
   warehouse"). Small, above the headline, for a visitor's file: "Your file was read as: order number = …, product = …", with a closed
   "Read a column wrongly?" that opens the column form on what was read (order, product, size, quantity, time; a column
   named there or by a button stays named for the next run; the example's own file is not read out). The answer in one sentence; directly under it the button "Watch this day in 3D" (with the line that says which day or room it plays, when that is not the example's), then one sentence of the answer's paragraph (the others are in the fold "What it assumes, and its limits"). When the visitor gave a list of where their products stand, one line after the answer's paragraph says how one of its
   codes was read ("B-03-4" as aisle B, bay 3, shelf 4: `answer.words.<lang>.listRead`), since a list read wrongly gives a confident wrong room.
   A web shop's export (times round the clock, `docs/design/workday.md`): under the answer's sentences about the day of
   work, `times.js` (loaded with `times.words.<lang>.js` only for an answer that has a day of work) asks what people
   assumed: "Work starts at" and "Same-day cutoff: orders placed until this time go out that day", filled with what was
   assumed, and one button "Play it with these times" (`AskEngine.ask(file, { start, cutoff })`, as `people --start
   --cutoff`). A wrong time is said beside its field and runs nothing; an empty field is left to people again. Given once,
   the times stay for every later file and the room, as the deadline does. A working day's own times ask nothing; a file
   without times has no day of work, so nothing either. The cutoff is asked for a file of one day too: people keeps its
   orders placed after it as last evening's, waiting at the start. One line: this is not your warehouse, so read the differences
   between crew sizes, not the exact times. A dot per crew size 1 to 8: when
   the last order is packed, the range over the tries as a thin line, an open dot for one try only, the deadline as a
   dashed line. Crew sizes the search did not need say "not simulated" and are never drawn; while it runs they say
   "not yet", and tries already in are "first results, each from one try".
   The sentence on what limits the finish is in the fold "What it assumes, and its limits" (the copied text keeps the sentences' own order).
   **A day that climbs** (no deadline: people names up to three crews): a row per crew, "2 pickers, 1 packer", fewest
   people first, in a chart with a wider label column (`.crews`: two lines on a phone, one from 600 px); the crews named are
   marked, each beside its own time. While their day is played through again for the race, it says so without naming which crews.
   **A file of several days** (`people` answers a normal day and the busiest one, `parts`): one headline over both, then
   each day under its title ("A normal day, 10 January") with its first sentence and its chart. Both charts are on one
   scale, in clock time, so the dots compare. A day not simulated says why and has no chart. What both days assume is said
   once; what differs (the day sentence) under the day's title. A table per day is in its own fold under the answer. The day
   select and the buttons come after the charts and offer "a normal day and the busiest day" (chosen) and each day. At 1440x900 the headline, the first day's chart and the drop zone are in view.
   **The answer to take along** (`take.js`, with `take.words.<lang>.js` and `take.css`, loaded once an answer with its numbers
   is there, the example too; not while it runs, nor under a refusal or an error): the last fold under the answer, "Copy or
   print", with "Copy as text" and "Print", for whoever has to show "do I need a fourth picker" to a boss or a partner. The text is the
   page's own sentences, nothing new to translate: the label (the file's name, or the example's day), the day chosen of
   several, the headline and the rest of its paragraph, each day's first sentence, the line on what limits the finish, the
   room the answer was asked in (in step 2's words), the caution, the numbers as one line per crew ("Pickers: 3 · Packers: 2 ·
   Last order packed: 12:24 · …", the table's own headers), everything assumed, and the page's title, the simulator's name and the address.
   Left out: the reading line (it quotes the file's headers) and the problems (they can quote its rows); a one-day file's
   date is not in the answer, so it is not in the text either. Where the browser does not let the page copy, the text is shown
   selected for Ctrl+C. Print uses the browser's own window (no library): A4, light whatever the screen, the simulator's name, the
   answer and its chart, the drawing of the room the answer was asked in (when the form still shows that room), the numbers
   and what was assumed unfolded, the example's source; no form, buttons, day played through or 3D section. Nothing is sent:
   the clipboard and the print window are the visitor's.
2. **Your own orders** (the left column; first on a phone), under the title: one line on what a file needs and that it is read on
   this computer and sent nowhere, the drop zone (also a button that opens the file picker), an optional deadline, a closed
   "Paste rows instead" and the example file to download. Without the engine (`engine.js` not built or not loaded), the stand-in
   answers and a line before the drop says that own files cannot be played through yet.
3. **The day played through** (`#ask-race`, under the answer, before the folds; on a phone too: the three plans stay side by side at 360 px, the comparison at one glance). Three small plans of the
   warehouse side by side under one clock: one picker fewer than the answer, the answer, one more, each with the answer's
   packers. Pickers move as dots, a ring when they wait, a grey dot when they have nothing to do; a bar under each plan fills
   with the orders packed, and a plan stops with a check and its finish beside the answer's, on a plate over the faded plan (below 600 px only "+79 min"). The three plans show one try (the
   same day drawn for the three crews); the answer above is the mean of three, so the caption says which try it is (the one
   whose finishes lie nearest to the means, the answer's crew counted twice) and gives both times when the try and the mean
   differ by 3 min or more; a crew the answer tried on another try only is said to be played on this one. Play, pause, a
   slider for the time of day; it starts when about a third of it is in view, stops at the end and offers "again"; with
   `prefers-reduced-motion` it shows the end and a play button. A sentence for a screen reader names each plan's finish.
   `race.js`, `race.css` and `answers/race.json` (made by `src/ask/make/race.js` from the trials of the saved example) are
   loaded after the page is there, so they are not in the first download; the trace is `lab/lib/trace.js` (positions every
   3 s in decimetres, as differences; a day of 8 hours and 8 pickers is about 47 kB gzipped), read from outside the run, and
   `scripts/test_race.js` checks that the state digest is the same with and without it. For a visitor's file of one day the engine traces the answer's three tries again once the answer is final (`AskEngine.race()`: people.js `ctx.onRace` gives the plan, its jobs and the day; the workers run them with the tracer, `traceTrials`), and the place says it is being prepared until they come; `scripts/test_ask_engine.js` checks that the bundle traces the example exactly as `race.json`. A file of several days has no race yet.
4. **Your warehouse** (under your own orders, in `.yours`): one line
   that says which room is played ("Played: the shoe warehouse of the example." or "Your room: 7 aisles of 9.6 m, 4 shelves,
   a cart.", with the note that the answer cannot take it yet) and a button. The button opens the room form (`#ask-room`,
   `room.js`, `docs/design/two-rooms.md`): on a phone directly under its button, from 900 px beside the inputs where the answer was, the answer under it, so the form takes its wide layout with the drawing beside the numbers; with the file the visitor chose (its
   text as the engine reads it, `AskEngine.text`) or none; "Close the form" closes it back to the line. The form's script,
   count, style and words (`room.words.<lang>.js`) load only then, or at once for a room in the address (`#room=`, behind the # so that the host is never sent it; `?room=` of an older link is read and written back behind the #), which the
   line then says. The form's first guess is not the visitor's room: the page takes it out of the address again and the form guesses again
   for every file (the people button asks in a guess, but a later file is not asked in it); a changed number, what people
   carry or where products stand makes it the visitor's, and then it stays, also for a file it is too small for: that
   answer says the room is short with the counts, and the form, which counts the file at once, keeps its people button
   from running and offers the smallest change as a button. The answer's line "This is not your warehouse" links to step 2. The form's button "How many people does this
   room need?" asks the engine with the room (`AskEngine.ask(file, { room })`, people's object form, lengths in metres): the
   visitor's file shown above, or the example's orders when they gave none; every later file is asked in the visitor's room too. Such
   an answer says so in its label, its caution ("your room on a few guesses"), the room's own sentences among what was
   assumed (`peopleRoomWords.js`, the page's form: nothing to type, no seed) and what it does not cover (no 1.47 m aisles);
   the day played through draws the room's floor from the trace; the 3D link says it shows the example's warehouse.
5. **The folds** (`#ask-more`, under the day played through), each closed under a plain heading: **The same numbers as a table** (the
   chart is hidden from screen readers; the table is not); **What it assumes, and its limits**: the rest of the answer's paragraph,
   the sentence on what limits the finish, what was assumed (first what could change the visitor's decision: this is not your
   warehouse, the packers, when work starts), and **What this answer does not cover**. The page names no option (the command line
   says "give unitSec (e.g. 4.3)"; the page leaves the hint out: `how` in `lab/lib/crewWords.js`).
6. **And if you stay at 2 pickers?** A fold, under the example only: the why answer for one picker fewer, with the deadline
   the answer's crew meets. The cause in one sentence, the rest, where the late orders' time went as a table.
7. **What if I move my shelves?** (the owner's third answer, chosen 2026-12-27) is the form's own "What if I change it?": it has
   no box of its own on the page (gone 2026-12-27, with the box on 3D: the button under the answer does that). Beside the changed room the form has "How many people would the changed
   room need?" (on once the change differs and holds the file's products): the same file asked in the changed room, the
   label adding ", as you would change it"; a later file is asked in the room as it is. Once both rooms were asked for the
   same file, a line under that button names both ("Your room as it is: 3 pickers, the last order packed at 12:24. As you
   would change it: ..."), and it goes as soon as either room is no longer the one asked (roomstep.js).
8. **Words used here**, the last fold.
9. Footer: data credit (CC BY 4.0), licence.

On the Korean page nothing is English: the why answer (`lab/lib/whyWords.ko.js`), the table's cells, and the reader's notes
and refusals (`lab/lib/noteWords.js`, a table of the reader's sentences; a sentence it does not know stays as it is).

Korean text breaks between words (`word-break: keep-all`, with `overflow-wrap: anywhere` for a long run).

Light and dark follow the system setting. Everything a file brings (file name, column names, order numbers, SKUs,
the engine's error text) is set as text, never as HTML.

## States

One region holds the answer; a status line (`aria-live`) says what changed.

| State | What shows | Next step offered |
|---|---|---|
| example | the saved footwear answer | drop your own file |
| reading | "Reading orders.csv …" | cancel |
| refused | the reason(s) from `lab/lib/orders.js`, as a list | fix the rows, or choose the columns |
| columns | "Which column is the order, which the product?" two lists of the file's own headers | run with these |
| question | what the reader is not sure of ("Which column holds the order number?"), a button per column that could be meant, with why and sample values when given | run with that column |
| several days | one headline, a normal day and the busiest day each with its chart on one scale | run one day |
| days | the answer for one day of several, and the other days with their pairs | run another day, or both again |
| refused day or deadline | the sentence of the question (a day the file does not have, a deadline before the first order), as the command line says it | change it |
| running | which crew sizes are done, progress by trials, cancel | cancel |
| coming in | the chart fills crew by crew (one try each at first: the search scouts, then settles), no sentence until the search ends | wait or cancel |
| final | as the example, with "your file" as the label | back to the example |
| not enough | the answer says 8 is the most the model can simulate, or no crew meets the deadline | split the file, or a later deadline |
| cannot trust | no time given, why (short picks) | check the SKUs |
| engine error | the error text, said to be our fault, not the file's | try again; report it |

## Next, already announced

- **One question before the answer**: how big is a typical item (fits in a hand, about a shoe box, bigger). Three
  buttons above the drop zone, the first chosen; it sets `unitSec` and the assumption sentence says which.

## What the page needs that `people --json` does not give

1. **Korean.** Done: `people.js` returns each day's `ctx` beside its `decision` as plain data. The sentences about the
   file are kept as calls of the words table (`lab/lib/sayLater.js`: `{ $w: "units", args: [0.9, false] }`), and
   `lab/lib/answerWords.js` words any answer again in either language from the answer alone. The Korean table is
   `lab/lib/crewWords.ko.js` (registered in `crewWords.js`, its keys checked by `test_lab`). `crewDays.js` gives the
   headline over days, the day titles, the day not simulated and the lead sentence in Korean. The engine returns
   `words: { en, ko }`, and `words.en` is the command line's own sentences (checked on every case). Still in English on a
   Korean page: the reader's own notes and warnings (item 5), the table's "to" and "%" (item 10), and why late (item 9).
2. **A refusal as data.** Partly: the engine gives `{ refused, header, ask }`, where `ask` is what the reader is not sure
   of (`[{ field, label, candidates: [{ column, why, samples? }], best, option }]`), shown as a question with buttons.
   The reasons are still one English sentence each, without a code.
3. **Partial results per crew.** Done: after each round `people.js` calls
   `ctx.onRound({ role, day, decision })` (`decision` in the answer's own shape, with `deadlineMin` and `originClock`;
   `role` is null until the normal and the busiest day come). The engine keeps the rounds per day, and a round of a new
   day starts a second chart. Still missing: the most trials the search can still ask for, so the bar has no end.
4. **Cancel.** `ask(file, options, onProgress)` takes `options.signal` (an `AbortSignal`). The engine ends the running
   trials' workers at once, as `trials.js` kills its processes; finished trials stay in the page's store.
5. **The orders' own warnings** (`orders.js`: header on line 3, rows left out, dates read day first) reach the page as
   English sentences inside `assumptions`, so a Korean page shows them in English. They need codes and values.
6. **A day in the 3D view.** The 3D page has no address for a day of the dataset, so the link opens the depot list.
7. **The answer as sentences, not one string.** `answer` joins its sentences; the page cuts off the first one at the
   first full stop outside brackets. An array would be safer.
8. **The file's bytes.** Done: with the engine the page passes the `File` and reads no text itself; the engine hands
   its bytes to the lab's `readTextInfo` (`decode()`: CP949, UTF-16, xlsx). Only the stand-in still reads text.
9. **Why late in Korean**, and its moment as a clock time: `whyWords.js` has no Korean table, so the why answer says
   "English only" on the Korean page; `moment` has seconds and a tick, the page needs the clock time and an address
   in the 3D view.
10. **Words in the table.** `render()` writes the range as `"12:40 to 13:26"` and percentages as `"26 %"` itself, not
   through a word key, so a Korean table still says "to".

## Saved answers

`src/ask/answers/`, written by `node src/ask/make/answers.js` (`--check` compares):

| Answer | Made how |
|---|---|
| `example`, `late` | `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv --jobs 1 --json` (25 trials: 8+2 saves 12.8 min on its first try and 15.3 on the mean, so the chart's packers run on every seed and the chart is at 3 packers; 4+2 then runs on every seed so that "a fourth picker would save" is said at the answer's own 2 packers; late: `--deadline 12:00`, its trials all from the store). Made again after a row became one visit, and after "little" became 15 min (2026-12-27) |
| `why` | `node lab/cli.js why src/ask/examples/footwear-2023-01-12.csv --pickers 2 --deadline 12:30 --jobs 1 --json` (6 trials) |
| `refused`, `columns` | the command line's refusal of `examples/refused.csv` and `examples/columns.csv`, two hostile files; nothing simulated |
| `days` | the example's answer, worded as if its file had held three days (one day of several) |
| `week` | `node src/ask/make/footwear_csv.js week.csv 2023-01-09 … 2023-01-13`, then `node lab/cli.js people week.csv --jobs 1 --json` (`answers/cli/week.json`): five days of the dataset, a normal day (10 January, 2 pickers) and the busiest (12 January, 3) |
| `twodays`, `skipped` | two made-up files of five days: 3 pickers on the normal day and 6 on the busiest; a normal day no crew finishes, so the busiest is not simulated |
| `ask` | the reader's own question (`lab/lib/columns.js`) for a file whose transaction and basket columns could both be the order number; nothing simulated |
| `deadline`, `impossible`, `atmost`, `unfinished`, `untrusted`, `stuck`, `partial`, `climb` (every order there at the start and no deadline: the crews named, crew.js `climbOf`) | `crew.js` `nextTrials`/`decide` and `crewWords.js` `render` on a made-up shift: the engine's own search and sentences, not a simulated day (field `synthetic`) |

The example file is one lab day of the public dataset written as an order file (`src/ask/make/footwear_csv.js`): 1,574
of 1,613 pairs; the lines of 16 SKUs that have no pick place in the 3D warehouse are left out, or the tool would map every
SKU by demand, or count short picks.

## The engine on the page

`window.AskEngine.ask(file, options, onProgress)` (`src/ask/engine/index.js`, built to `dist/ask/engine.js`) gives
what `node lab/cli.js people <file> --json` gives, computed in the browser. It is the lab's own code bundled by webpack,
with nothing copied. The file's bytes go to `spec.js` `readTextInfo`, the input is checked against `people.js`'s
schema as `lab/lib/tools.js` `call()` does, and `people.js` `run()` does the rest. Trials run in Web Workers
(`dist/ask/trial.js`: `engine.runJob(job, inputs)`, as `lab/lib/worker.js`).

**The seam** is one list in `webpack.config.js` (`askEngine`) and one folder:

| Node part | On the page | Why it is enough |
|---|---|---|
| `node:fs` | `src/ask/engine/node/fs.js`: files in memory. `/data` holds the three data files, `/visitor` the dropped file, `/out` the store's trials and results | `engine.js` `raw()`, `spec.js`, `store.js` and `people.js` run unchanged |
| `node:path` | `node/path.js`, POSIX, working folder `/` (`__dirname` is `/` too) | |
| `node:crypto` | `node/crypto.js`: `createHash("sha256")` in plain JS, synchronous as Node's (WebCrypto is asynchronous) | trial and input names, the state digest; equal to `node:crypto`, checked byte for byte through the digests |
| `node:zlib` | `node/zlib.js`: `inflateRawSync` answered from parts that `DecompressionStream("deflate-raw")` unpacked beforehand (`prepare()` runs `readTextInfo` until no part is missing), with the same `RangeError` past the bound | `decode()` stays synchronous |
| `node:vm` | `node/vm.js` refuses: the page has no policy file of its own | |
| `process` | `node/process.js`: `env` empty, `cwd()` `/`, `pid` 1 | |
| `lab/lib/trials.js` | `src/ask/engine/trials.js`: the same `runTrials` contract with a pool of Web Workers, `cpuSec` null and `wallSec` instead | a trial's name, the cache, error records, order, cancel |
| `engine.versions()` | stamped in at build (`__LAB_VERSIONS__`), with the sha256 of the three data files (`__DATA_SHA__`); data that does not match is refused | a trial here has the name it has on the command line |

Two build settings matter for equality. The minifier keeps class and function names, because `sim_clone.js` digests a
state by its constructors' names. `sim_clone.js`'s own check (`require.main`) does not pull the data files into the
bundle. Addresses are relative to `engine.js`: the data one folder up, the worker beside it. The page fetches the data
once (4.4 MB) and posts it to each worker. Workers: one fewer than `navigator.hardwareConcurrency`, at most 8. Sizes:
`engine.js` 518 KB and `trial.js` 465 KB before compression, on top of the 56 KB page.

**While it runs** `onProgress(done, partial)` gets `partial = { estimate: { rows, jobs, lowSec, highSec }, rounds }`.
- **Before the first trial**, the page says how long it will take on this computer. The estimate comes from the rows and
  the trials run at once: about 0.8 s + 1.9 ms per row per trial (measured in Node on one computer). How many rounds and trials it counts on is
  in `src/ask/engine/index.js` `estimate()`, each round waiting for its longest trial; measured again only by test:ask:engine (the example, 25 trials, took 134 s in Node against 31 to 125 s). The range shown is half to
  twice that. `engine-timing.json` from CI puts a browser's real time beside it.
- **The crews** come in round by round, as charts.
- **Background tab:** Web Workers keep running in a hidden tab. A phone may pause the page while its screen is off,
  and the page says so.
- **A missing browser part:** a browser without `Worker` is told so at once, and so is a workbook without
  `DecompressionStream` (`{ kind: "unsupported", missing }`, never a page that waits for ever).
- **A file too big:** over 20 MB the page says so before reading it (the lab refuses beyond 50,000 pairs).

**Refusals:** a plain sentence about the file or the question thrown before any trial (the reader's, the day's, the
deadline's) is `{ refused, header, ask }`; anything else, or anything once trials run, is the engine's fault and shown as
one. A visitor's file is answered in Korean on the Korean page from first to last sentence, the reader's own notes aside.

**Same file, same answer in other browsers?** Not promised. ECMA-262 (21.3.2) returns `𝔽(the square root of ℝ(n))`
for `Math.sqrt`, an exact rounding like `+ - * /`. For `sin`, `cos`, `atan2`, `exp` and `hypot` it returns "an
implementation-approximated Number value", and the same holds for `**` (Number::exponentiate, 6.1.6.1.3, not read
word for word). So two engines, or two versions of one engine, may differ in the last bit. One run of the example
(3 pickers, seed 1, 69,840 ticks) makes these calls per tick:

| sin | cos | atan2 | hypot | sqrt | atan | log1p | exp | log | tan |
|---|---|---|---|---|---|---|---|---|---|
| 29.4 | 27.9 | 20.5 | 11.7 | 2.6 | 0.9 | 0.6 | 0.4 | 0.1 | under 0.1 |

`**` appears at 110 places in the code on top of these. That is about 6 million approximated calls per trial. One
last-bit difference that flips a comparison (who reaches an aisle first) sends a trial down another path: a valid try,
but not the same one.

What is known:
- The bundle in Node equals the command line in Node, because it is one V8 build (`scripts/test_ask_engine.js`).
- V8 computes `sin`/`cos` with code it bundles, the same on every system. Today that is a copy of llvm-libc
  (`src/base/ieee754.cc`); fdlibm was used before. So the routine depends on the V8 version.
- The goldens are byte-identical on Node 20, 22 and 24 in CI, three V8 versions.
- `ask:screen` compares the whole late answer computed in CI's Chrome with the command line's.
- Firefox (SpiderMonkey) uses the system's library for `sin`/`cos`/`tan` unless fingerprinting protection is on (then
  fdlibm). Safari (JavaScriptCore) uses the system's.

The page therefore says "computed in your browser", never "the same answer everywhere". The CI job `engines`
(`scripts/e2e/engines.js`, Playwright pinned in the job, not a dependency) computes the example and a 30-order file in
Firefox and WebKit on Linux and compares each with the command line's answer, every trial record and state digest included.
Where they differ, its report (`engines-report` artifact) says what changes: the recommended crew, each crew's finish
(mean, earliest, latest), and per trial its finish, its last pick and every other record field that differs.

First result (CI runs 52017917805 and 52022577530, 2026-12-27, Linux runner, Playwright 1.66.1): Firefox 162.0.1 and
WebKit 27.2 give the command line's whole answer for both files, the recommended crew, every crew's row and every trial's
summary. The final state digest differs in 41 of 56 trials (Firefox 10 of 14 and 7 of 14, WebKit 12 of 14 and 12 of 14);
in each of them every other field of the record is equal, the metrics as the record keeps them (finish and last pick to
0.01 min). Several of those digests are the same in Firefox and WebKit, which both use the system's `sin`/`cos` (glibc
here) where V8 has its own: last bits of positions differ, no event did. So the job fails when a
sentence, a crew or any field of a trial record differs, and only counts the digests (decided 2026-12-27). Safari on a Mac and
Firefox on Windows use other system libraries and were not run; a day where two events nearly tie could still come out differently there.

## Checks

- `node scripts/test_ask_page.js` (Node, under a second): words of both languages complete, saved answers as the maker
  writes them and equal to the command line's English, every state in both languages, the view on a fake document with
  hostile file text (only ever text, never an attribute or HTML), `page.js` in a fake window (opens on the example, language,
  paste, bad deadline, stop, every state, a column chosen by a button kept for the next, both days again), the stand-in,
  only the page's language loaded and every address taken from the script's own (the page may open at the site's root
  while its files stay in `ask/`), and size: what one visitor loads (the shared files and the larger language) against
  a limit set to what is needed plus 10 %.
- `node scripts/test_ask_engine.js` (`npm run test:ask:engine`, after `npm run build`, about 2 minutes, two processes):
  runs the built `dist/ask/engine.js` and `trial.js` in contexts without `require`, `process` or `Buffer` (`fetch`
  serves `dist/`, `Worker` is a second context). The cases go in as bytes: the example, a CP949 file, the same rows as an
  xlsx, six days (a normal day and the busiest), a refused file, and a day the file does not have (refused by the question). Each is compared with `node lab/cli.js people --json --jobs 1`: the whole answer, the trial
  names and every trial record (state digest included). A control with one quantity changed must differ.
  `--mutate=orders` changes one number in every file for the page, so every case must fail. `--mutate=data` serves
  `waves.json` with one digit changed, so the page must refuse it. Changing one constant inside `dist/ask/trial.js` also
  fails it.
- `node scripts/e2e/ask.js [outDir]` (Chrome, CI): serves `src/ask/` itself and the built engine and data from `dist/`, screenshots of the states at 360, 768 and
  1440 px in light and dark (English, Korean for some), no console or CSP error, no sideways scrolling, labels, Tab order,
  a chosen file and Stop. With the engine: the example with deadline 12:00 is computed in Chrome, and its whole answer
  must equal `answers/cli/late.json` (it fails when that file is stale, which `make/answers.js` does not check). The first
  30 orders of an unseen day as UTF-8, CP949 and xlsx must give one decision in Chrome's own decoders. A day the page has never seen (2023-01-16) is answered and timed, written to `engine-timing.json` (time to the
  first finished trial and to the answer, workers, memory with the workers through `measureUserAgentSpecificMemory`;
  the server sends COOP/COEP for it). Another unseen day is stopped after its first trial. The runner's times are not a
  visitor's. `node scripts/e2e/ask.js --serve` only serves it, on `http://localhost:3042/ask/`. Printed (print media, `Page.printToPDF`): the
  example from a dark screen, in Korean, a late day and the answer in the visitor's room, each on one or two A4 pages, the
  answer, chart and assumptions shown, the form, buttons, race and 3D section not, the room's drawing only for the room; the
  PDFs are kept beside the pictures.

## Sentences that are bad on a page

Not edited; for the owner. From `lab/tools/people.js` and `lab/lib/orders.js`:

- "Fix these rows, or name your columns with --column "order=…"; check_orders shows how the file is read." JSON
  and a tool name; the page shows its own next step instead.
- "no order number column found: no column's name says it, and no column's cells look like one. Name it with --column "order=<header>"." JSON; the page offers two lists instead. When a name or the cells give candidates the sentence is "Is the order number in "A" (sample, sample) or "B" (…)? Add --column "order=A" to say so." and the same question is the `ask` list of the refusal (field, candidates with samples, best, option).
- "… 12/22/2026 09:10 AM, 09:10, or minutes)": "or minutes" says nothing to a stranger.

From `lab/lib/crewWords.js`:

- `untrusted`, `unfinished`: "check_orders lists them", "check it with check_orders": a command, on a page.
- `units`: "give unitSec, e.g. 4.3": an option name, on a page.
- `noStart`: "give start (e.g. 08:00)"; `day`: "give day for another": options of the command line. The page has a day
  list but no start field.
- `mapping`: "(by-demand)"; `scout` and the table: "1 (finding the way)"; `stock`: "reach truck", not explained.
- `waves`: "up to 24 pairs": pairs, for a file that is not shoes; `layout`: "three corridors" beside "aisles".
- `oneMoreLittle` with a negative saving: "An eighth picker would save 0 min" when 8 finish 11 min *later* on average.
- `nextHelps` when the next crew had a stuck try: "A sixth picker would still bring it 0 min earlier, if you want room to
  spare" (`crew.js` `limitOf` leaves `beyond` null when `up` is not ok; see `answers/stuck.json`).
- `packingUntested`: "8 packers is the most this model has".

From `lab/lib/whyWords.js` (the example's why answer):

- "try 2, tick 240": a tick means nothing to a visitor, and "try 2" only to one who read the glossary.
- "the engine holds them as an exception ("pack queue: no recorded pick")": the engine's log, quoted.
- "The tick is where the 3D replay will open; runs of your own orders cannot be opened in the browser yet.": an
  assumption that is a plan.

## Read as a stranger with an order file and no patience

On the example as made again (3 pickers, 12:26 then; 12:25 since every order is packed, 2026-12-27):

1. *Why 56 minutes?* "The last ones arrive at 11:30 and are packed about 56 min later. Even 8 pickers finish no
   earlier." Nothing says what fills those 56 minutes, so the visitor cannot tell whether it is the warehouse or the model.
2. The chart was set by its slowest crew (1 picker, 18:51), which squeezed the crews that matter into a few pixels.
   Fixed: the scale now comes from the answer's crew, one smaller and the larger ones; a slower crew sits at the edge
   with an arrow and its time. Crews 3 to 8 are still within eight minutes of each other, which is the answer.
3. "A fourth picker would save 0 min, which is little": true, and read as "the tool did not try".
4. Ten assumptions, some about options the page does not have (start, day, unitSec).
5. "Excel" is welcome in the text; part 1 cannot play through any file it has not seen before. The line beside the drop
   zone now says so before the drop, not after.
6. "Pairs", "pick trip", "reach truck": a shoe warehouse's words for someone who sells tea.
7. The why answer under the example is the most useful part and the hardest to read: "182 of 183 late orders are on
   time (3 tries with the same luck)", "tick 240".
