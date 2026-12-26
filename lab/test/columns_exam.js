#!/usr/bin/env node
"use strict";
// Scores the column reader on a file of cases: node lab/test/columns_exam.js cases.json [--show]
// A case is { "header": ["Invoice", "StockCode", ...], "rows": [[...], ...] (optional: a few rows of cells), "answer": { "order": "Invoice", "sku": "StockCode",
// "qty": "Quantity" | null, "time": "InvoiceDate" | "Date + Time" | null } } (a field left out or null is "this file has no such column").
// Counts four things, separately: right (every field as the answer says), asked well (the reader did not choose, and the column the answer names is among
// the candidates it offers for each field it could not read), refused badly (not read and not asked well), and WRONG WITHOUT A WORD (a field read as
// another column than the answer says, or a column read where the answer says there is none). The last one must be 0.
const fs = require("node:fs");
const path = require("node:path");
const { readColumns } = require("../lib/columns");
const { knownIn } = require("../lib/orders");
const { when } = require("../lib/csv");

const file = process.argv[2], show = process.argv.includes("--show");
if (!file) { console.error("usage: node lab/test/columns_exam.js cases.json [--show]"); process.exit(2); }
const cases = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")), cellOf = (c) => { const a = when(c, "dmy"); return a.kind ? a : when(c, "mdy"); };
const count = { right: 0, asked: 0, refused: 0, wrong: 0 }, lines = [];
for (const c of cases) {
  const header = c.header ?? c.headers, want = c.answer ?? c.expected ?? {}, rows = (c.rows ?? []).map((cells) => ({ cells }));
  let r; try { r = readColumns(header, rows, { known: knownIn(header), when: cellOf }); } catch (e) { count.refused++; lines.push(`refused badly  ${header.join(" | ")}: ${e.message}`); continue; }
  const got = Object.fromEntries(r.reading.map((x) => [x.field, x.column]));
  const fields = ["order", "sku", "qty", "time"], wrong = [], missing = [];
  for (const f of fields) {
    const w = want[f] ?? null, g = got[f] ?? null;
    if (w === g) continue;
    if (g !== null && w !== g) wrong.push(`${f}: read "${g}", answer "${w}"`); else missing.push(f);
  }
  if (wrong.length) { count.wrong++; lines.push(`WRONG          ${header.join(" | ")}: ${wrong.join("; ")}`); continue; }
  if (!missing.length) { count.right++; if (show) lines.push(`right          ${header.join(" | ")}`); continue; }
  const good = missing.every((f) => r.ask.some((a) => a.field === f && a.candidates.some((x) => x.column === want[f])));
  if (good) { count.asked++; lines.push(`asked well     ${header.join(" | ")}: ${missing.join(", ")}`); } else { count.refused++; lines.push(`refused badly  ${header.join(" | ")}: ${missing.join(", ")} not read and not asked well`); }
}
for (const l of lines) console.log(l);
console.log(`\n${cases.length} cases: right ${count.right}, asked well ${count.asked}, refused badly ${count.refused}, wrong without a word ${count.wrong}`);
process.exitCode = count.wrong ? 1 : 0;
