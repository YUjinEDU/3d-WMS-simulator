// The page's own words in English. The answer's sentences are not here: they come with the answer, worded by
// lab/lib/crewWords.js. words.ko.js has the same keys (scripts/test_ask_page.js checks), and also the Korean table
// for crewWords. Values a file brings (its name, its columns) reach these functions as strings and the page sets
// the result as text, never as HTML.
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_WORDS = root.ASK_WORDS || {}).en = words;
})(this, {
  lang: "en", other: "ko", otherName: "한국어", otherLabel: "Read this page in Korean",
  title: "How many pickers do you need?",
  tagline: "Give it a day of your orders. It plays the day through with 1 to 8 pickers and shows when the last order is packed.",
  skip: "Skip to the answer",

  exampleLabel: "Example: one day of a shoe warehouse, 12 January 2023, 1,574 pairs in 208 orders",
  lateLabel: "The same day, with a deadline of 12:00",
  yoursLabel: (name) => `Your file: ${name}`,
  pastedName: "pasted rows",
  soFar: "Still coming in: the answer can change until every crew size is done.",

  chartTitle: "When the last order is packed, by number of pickers",
  chartKey: "Dot: the mean over the tries. Line: from the earliest to the latest try. Open dot: one try only. Red dot: a try went wrong. An arrow: later than the scale; its time is beside it.",
  duration: (min) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; },
  pickers: (n) => `${n} picker${n === 1 ? "" : "s"}`,
  chosen: "the answer",
  deadline: (t) => `Deadline ${t}`,
  notSimulated: "not simulated",
  oneTry: "1 try only",
  failed: "a try went wrong",
  rowTitle: (n, mean, min, max) => `${n} picker${n === 1 ? "" : "s"}: ${mean}` + (min !== max ? `, ${min} to ${max}` : ""),
  tableCaption: "The same numbers as a table",

  assumedHead: "What was assumed",
  notCoveredHead: "What this answer does not cover",
  notCovered: [
    "Your own warehouse. The layout is the shoe warehouse of the example; your aisles, shelves and walking distances cannot be entered yet.",
    "Shifts and people arriving late: everyone is there from the first order to the last. Pickers' breaks are in (see what was assumed); packers' breaks are not.",
    "Stock running out, refilling, and goods coming in.",
    "The size of your products. Each further piece of an order line adds a little time, measured for loose pieces that fit in a hand; whole cases or bulky goods take longer.",
    "Wide aisles. Here aisles are 1.47 m and nobody can pass, so the time lost waiting for each other is the worst case.",
    "More than 8 pickers or 8 packers.",
  ],
  problemsHead: "Tries that went wrong (kept, not averaged away)",

  yoursHead: "Try your own orders",
  yoursIntro: "An export from your shop or warehouse system, as CSV or Excel: one row per order line, with an order number and a product code (SKU). A time and a quantity column help, but are not needed.",
  privacy: "Your file stays on your computer: it is read in this page and sent nowhere.",
  standInNote: "This version of the page plays through only its own example files. Playing your own file through in the page comes in the next version.",
  drop: "Drop your order file here",
  choose: "Choose a file",
  pasteLabel: "Or paste rows, with the header line",
  pasteRun: "Use the pasted rows",
  deadlineLabel: "Every order packed by (optional)",
  deadlineHint: "A clock time such as 15:00",
  deadlineBad: (t) => `"${t}" is not a clock time like 15:00.`,
  exampleFile: "Download the example file, to see what a file looks like",

  reading: (name) => `Reading ${name} …`,
  running: "Playing the day through with different crew sizes …",
  progress: (done) => `${done} tries done.`,
  crewsDone: (list) => `Crew sizes with every try done: ${list}.`,
  noneDone: "No crew size is done yet.",
  cancel: "Stop",
  cancelled: "Stopped. Nothing was kept; your file was not sent anywhere.",
  back: "Back to the example",
  status: { example: "Showing the example.", final: "The answer for your file is ready.", partial: "New results came in." },

  refusedHead: "This file cannot be used yet",
  refusedNext: "Fix the rows named above in your spreadsheet, save it, and drop the file again.",
  refusedMore: (n) => `and ${n} more`,
  columnsHead: "Which column is the order, and which the product?",
  columnsIntro: "The column names of this file are not ones the reader knows. Choose them:",
  orderColumn: "Order number",
  skuColumn: "Product code (SKU)",
  columnNone: "– choose –",
  columnsRun: "Use these columns",
  columnsSame: "Choose two different columns.",
  readerSaid: "What the reader said",

  daysHead: "Your file has orders on several days",
  daysIntro: (used) => `This answer is for ${used}, the busiest day. You can choose another day:`,
  dayOption: (day, units) => `${day}: ${units} units`,
  daysRun: "Show this day",

  errorHead: "Something went wrong on our side",
  errorText: "The simulation stopped with an error. Your file did not cause this by being wrong. Try again; if it happens again, please report it with the message below.",
  retry: "Try again",
  unavailableHead: "This page cannot play your file through yet",
  unavailableText: "The page can read files, but simulating them in the page comes in the next version. Today the same answer comes from the command line of the project: node lab/cli.js people your-orders.csv",
  englishOnly: "This answer is worded in English only for now.",
  tooBig: (mb) => `The file is ${mb} MB. Keep the rows of one day (filter the date column in your spreadsheet), save, and drop that file.`,

  whyHead: (n) => `And if you stay at ${n} picker${n === 1 ? "" : "s"}?`,
  whyIntro: (n, deadline) => `The same day with ${n} picker${n === 1 ? "" : "s"}, every order due by ${deadline}: which orders are late, and where their time went.`,
  whyMoment: "The 3D view will open at that moment; it cannot yet.",
  whyAssumed: "What this answer assumed",
  comingHead: "Coming later",
  coming: [
    { q: "Which products should I move, and where?", a: "Will need a file of where each product stands today. Not started yet." },
  ],
  watchHead: "Watch it in 3D",
  watchText: "The 3D warehouse shows pickers, aisles and packing as they move. The link opens the list of warehouses; this example's day cannot be chosen from here yet.",
  watchLink: "Open the 3D warehouse",

  wordsHead: "Words used here",
  glossary: [
    ["Picker", "a person who walks the aisles and takes products from the shelves for orders."],
    ["Packer", "a person who packs the picked orders at a bench."],
    ["Try", "each crew size is played through 3 times, with small differences in walking pace and interruptions."],
    ["Pick trip", "one walk through the aisles with a trolley, for several small orders at once."],
  ],
  credit: "Example data: R. Furlan de Assis (2024), Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company, Mendeley Data, CC BY 4.0. Changed: one day written as an order file; 39 lines of 16 products without a shelf place left out.",
  creditLink: "https://doi.org/10.17632/pf2w725pw3.1",
  licence: "Code under the MIT licence.",
});
