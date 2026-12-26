# The answer page

The first page a visitor sees (goal: [`../product.md`](../product.md)). Code: `src/ask/`. Checked in Node by
`scripts/test_ask_page.js`, in Chrome by `scripts/e2e/ask.js`.

## Who comes, and the first ten seconds

Someone who runs a small warehouse where people pick by hand, has an order export from a shop or a WMS, and decides
staff with a spreadsheet. They have never seen a simulator. In ten seconds they want to know: *what does this tell
me, is it about my kind of problem, and what do I have to give it?* So the page opens on a finished answer, written
as a sentence they could say in a meeting, with the crew sizes beside it, and the place for their own file right
below. The 3D view comes last: it makes the answer believable, it is not the reason to come.

## Layout (one column on a phone, two from 900 px)

1. **Answer** (top). A label says whose orders these are ("Example: one day of a shoe warehouse"). The answer in one
   sentence, large. The sentence on what limits the finish. A bar per crew size 1 to 8: when the last order is
   packed, the range over the tries as a thin line, the deadline as a vertical line. Crew sizes the search did not
   need are shown as "not simulated", never drawn. The same numbers as a table below the chart (the chart is hidden
   from screen readers; the table is not).
2. **What was assumed** and **What this answer does not cover**, as two short lists beside the answer.
3. **Your own orders.** A drop zone that is also a button (opens the file picker), a "paste rows" box, an optional
   deadline, and one line: the file is read on this computer and not sent anywhere.
4. **Coming later**: "Why are we late?" and "Which products should I move?", said plainly as not working yet.
5. **Watch the day in 3D**: a link to the 3D page.
6. Footer: data credit (CC BY 4.0), licence, language switch also at the top.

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
| days | the answer for the busiest day, and the other days with their pairs | run another day |
| running | which crew sizes are done, progress by trials, cancel | cancel |
| coming in | the chart fills crew by crew, the sentence says "so far" | wait or cancel |
| final | as the example, with "your file" as the label | back to the example |
| not enough | the answer says 8 is the most the model can simulate, or no crew meets the deadline | split the file, or a later deadline |
| cannot trust | no time given, why (short picks) | check the SKUs |
| engine error | the error text, said to be our fault, not the file's | try again; report it |

## What the page needs that `people --json` does not give

1. **Korean.** The JSON carries finished English sentences, and the tool takes `lang: "en"` only. A page in Korean
   needs either the sentences in the page's language (the tool's `lang` accepting `ko`, with the Korean table of
   `src/ask/words.ko.js`, key for key the one of `crewWords.js`), or `render()`'s `ctx` beside `decision`, so that the
   page can word the decision itself. The saved answers here carry `words.ko`, made by `src/ask/make/answers.js` with
   the real `render()` and a rebuilt `ctx`.
2. **A refusal as data.** A refused file makes the tool throw; the command line prints `Error: …` and gives no JSON.
   The page needs `{ refused: { reasons: [...], next: "..." } }` with a code per reason, and for a missing column the
   file's headers as a list (today they are inside a sentence).
3. **Partial results per crew.** `onProgress(done, total)` counts trials, and `total` grows round by round, so no
   percentage can be drawn. The page needs, after each round, the rows of `decide()` so far, and the most trials the
   search can still ask for.
4. **Cancel.** `ask(file, options, onProgress)` takes `options.signal` (an `AbortSignal`); the engine must stop at the
   next trial.
5. **The orders' own warnings** (`orders.js`: header on line 3, rows left out, dates read day first) reach the page as
   English sentences inside `assumptions`, so a Korean page shows them in English. They need codes and values.
6. **A day in the 3D view.** The 3D page has no address for a day of the dataset, so the link opens the depot list.

## Saved answers

`src/ask/answers/`: `example.json` (the footwear day 2023-01-12, exported by `src/ask/make/footwear_csv.js`),
`late.json` (a real run where no crew meets the deadline), `refused.json` (the command line's refusal text for a hostile
file). The other states are made from `lab/lib/crew.js` `decide()` and `crewWords.js` `render()` with hand-made trial
summaries, so they are the engine's own sentences, but not simulated days; `src/ask/make/answers.js` says which.
