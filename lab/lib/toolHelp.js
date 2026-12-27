"use strict";
// A tool's --help in words, for somebody with an order file: the options in the order they matter, each with an example
// value and one line of what it does, then complete commands to copy. The JSON Schema is --schema (the Python client
// reads that). Options a person with a file would not type are named on one line at the end; every field of the schema
// is either listed or named there (lab/test/test_lab.js checks it).

// [option, example, words]. "column" is the command line's own (lab/cli.js); out, json and jobs too. Each fits one line
// of 80 columns beside the widest example; an example command may be longer (it stays on one line, to be copied).
const OWN = [["out", "answer.txt", "the answer into a file (.json: as JSON)"], ["json", "", "the whole answer as JSON, for a program"],
  ["jobs", "2", "tries run at once, 1 to 5 (3)"]];
const COLUMN = ["column", "order=Nr", "which column is which: order, sku, qty, time (repeat)"];
const DAY = [["day", "2026-03-05", "answer only this day of a file with several days"], ["which", "busiest", "or normal; without day or which, both are answered"]];
const SHARED = {
  start: ["start", "08:00", "when pickers start; earlier orders wait for them"],
  cutoff: ["cutoff", "15:00", "orders placed later go out the next day"],
  packers: ["packers", "3", "people packing (4)"],
  perShoeBox: ["perShoeBox", "2", "how many items fit in a shoe box: 0.5, or 1 to 24 (1)"],
  unitSec: ["unitSec", "4.3", "seconds per extra piece in a row (0.9; cases 4.3)"],
  skuMapping: ["skuMapping", "strict", "refuse product codes this warehouse does not hold"],
  dateOrder: ["dateOrder", "dmy", "03/04/2027 is 3 April (dmy) or March 4 (mdy)"],
};
const PAGES = {
  people: {
    what: "how many pickers you need, and when the last order is packed.",
    options: [["deadline", "11:30", "the smallest crew with every order packed by then"], ["room", '"aisles=8 length=12 shelves=3"', "your own room, as rooms --now; carry= what one person carries, pace= order lines one person picks in an hour"],
      ["products", "800", "with room: how many products you keep, if more than the file shows"], COLUMN, ...DAY, SHARED.start, SHARED.cutoff, ["packers", "3", "people packing (without it: the fewest that keep up)"],
      ["maxPickers", "6", "most pickers to try (8, the model's limit)"], ["minPickers", "2", "fewest pickers to try (1)"], SHARED.perShoeBox, SHARED.unitSec,
      ["seeds", "1,2,3,4,5", "the tries per crew, each with its own luck (1,2,3)"], ["little", "10", "minutes one more person must save to count (15)"],
      SHARED.skuMapping, SHARED.dateOrder, ["all", "", "on screen too, every assumption (a file always has them)"]],
    examples: ["{file} --deadline 11:30", '{file} --room "aisles=8 length=12 shelves=3 carry=24"', "{file} --column order=Nr --column sku=Item", "{file} --packers 3 --out answer.txt"],
  },
  why: {
    what: "why the last orders are packed when they are, and what would help.",
    options: [["pickers", "3", "pickers on shift (4)"], ["deadline", "11:30", "when every order should be packed"], COLUMN, ...DAY, SHARED.start, SHARED.cutoff, SHARED.packers,
      SHARED.perShoeBox, SHARED.unitSec, ["seeds", "1,2,3,4,5", "the tries, each with its own luck (at least 3; 1,2,3)"], SHARED.skuMapping, SHARED.dateOrder],
    examples: ["{file} --pickers 3 --deadline 11:30", "{file} --pickers 2 --column order=Nr"],
  },
  check_orders: {
    what: "how your file is read: columns, rows, days, problems.",
    options: [COLUMN, ["day", "2026-03-05", "read only this day of a file with several days"], ["which", "normal", "or busiest; without day, the largest day that fits"], SHARED.start, SHARED.cutoff,
      SHARED.skuMapping, SHARED.dateOrder],
    examples: ["{file}", "{file} --column order=Nr --column sku=No", "{file} --day 2026-03-05 --json"],
  },
  rooms: {
    what: "does a change to your room make people walk less? Counted on your orders.",
    options: [["now", '"aisles=8 length=12 shelves=5"', "your room: aisles, metres of shelving along one aisle, shelves one above the other; also per-shelf= (6), width= of the aisle (1.5), carry= shoe boxes on one trip (4), pace= order lines one person picks in an hour, building=30x20, lengths in m or ft (40ft); products=beside-packing, fronts or scattered says where products stand"],
      ["then", '"aisles=9 length=10.8"', "only what changes; or products=fronts, products=closed-up"],
      ["where", "stock.csv", "your list of where each product stands: counted where they stand"],
      ["parts", '"aisle=1 bay=2 shelf=3"', "which part of a place code is which, counted from 1"],
      ["numbering", "bay1=back", "how your bays run, when asked: bay1=, sides=, gaps=empty"],
      ["products", "800", "how many products you keep, if more than the file shows"],
      ["pass", "no", "can two people pass each other in your aisles? yes or no"], SHARED.start, SHARED.cutoff, COLUMN, SHARED.dateOrder],
    examples: ['{file} --now "aisles=8 length=12 shelves=5" --then "aisles=9 length=10.8"',
      '{file} --now "aisles=8 length=12 shelves=5" --then "products=closed-up"',
      '{file} --now "aisles=6 length=40ft shelves=4 width=5ft" --then "width=6ft"',
      '{file} --where stock.csv --now "bay=1.2 width=1.5" --then "aisles=9 length=10.8"', "{file}"],
    jobs: false, // a count, no tries to run at once
  },
};
const HIDE = new Set(["file", "orders", "lang"]); // the file is the input; orders holds the fields listed; lang has one value

// Lines of at most width, the first after lead, the rest indented to it.
function wrap(lead, text, width) {
  const out = [], pad = " ".repeat(lead.length);
  let line = lead;
  for (const word of text.split(" ")) {
    if (line.length + word.length + 1 > width && line.trim()) { out.push(line.trimEnd()); line = pad; }
    line += (line.length && !line.endsWith(" ") ? " " : "") + word;
  }
  return [...out, line.trimEnd()].join("\n");
}

function fields(tool) {
  const p = tool.schema.properties || {};
  return [...Object.keys(p), ...Object.keys(p.orders?.properties || {})].filter((k) => !HIDE.has(k));
}

function toolHelp(tool, cmd, width = 80) {
  const page = PAGES[tool.name], out = [];
  if (!page) { // a tool given JSON: its description, the fields with the schema's words, the way to give them
    out.push(wrap(`${tool.name}: `, tool.description, width), "", `  ${cmd} ${tool.name} input.json`,
      wrap("  ", "input is JSON: a file, - for standard input, or the text itself (Windows PowerShell changes quotes in text: use a file).", width));
    const p = tool.schema.properties || {}, names = Object.keys(p);
    if (names.length) {
      const w = Math.min(18, Math.max(...names.map((n) => n.length)) + 2);
      out.push("", "Fields:", ...names.map((n) => wrap(`  ${n.padEnd(w)}`, p[n].description || (p[n].type ? `${p[n].type}` : "see --schema"), width)));
    } else out.push("", "It takes no input.");
    out.push("", `Exactly, as a JSON Schema: ${cmd} ${tool.name} --schema`);
    return out.join("\n") + "\n";
  }
  const listed = new Set(page.options.map(([k]) => k)), rows = [...page.options, ...OWN.filter(([k]) => k !== "jobs" || page.jobs !== false)];
  const left = rows.map(([k, ex]) => `--${k}${ex ? " " + ex : ""}`), w = Math.max(...left.map((l) => l.length)) + 2;
  out.push(`${tool.name}: ${page.what}`, "", `  ${cmd} ${tool.name} orders.csv [options]`, "", "Options:");
  rows.forEach(([, , words], i) => out.push(wrap(`  ${left[i].padEnd(w)}`, words, width)));
  out.push("", "For example:", ...page.examples.map((e) => `  ${cmd} ${tool.name} ${e.replace("{file}", "orders.csv")}`));
  const more = fields(tool).filter((k) => !listed.has(k));
  if (more.length) out.push("", wrap("", `Also, rarely needed: ${more.map((k) => "--" + k).join(", ")}.`, width));
  out.push(`Exactly, as a JSON Schema: ${cmd} ${tool.name} --schema`);
  return out.join("\n") + "\n";
}
module.exports = { toolHelp, fields, PAGES };
