"use strict";
// A count with a planted error must fail the cases: node lab/test/mutate_room_count.js <front-cross-aisle | one-way | hindsight | packing-legs>
// The mutant is applied as roomCount.js is loaded, in this process only; the file on disk is not changed.
// Exit 0 with "killed" when the cases catch it, 1 when they do not, 2 when the mutant's text is not in the file exactly once.
const Module = require("node:module");
const path = require("node:path");
const target = path.join(__dirname, "../lib/roomCount.js");
const MUTANTS = {
  // The front cross aisle left out: people walk along the face of the racks instead of the middle of the cross aisle.
  "front-cross-aisle": ["frontX = rackX1 + B.frontCross / 2;", "frontX = rackX1;"],
  // One way instead of there and back: into an aisle to its farthest place, and not out again.
  "one-way": ["entry === 0 ? 2 * Math.abs(minX - cx0) : 2 * Math.abs(maxX - cx1);", "entry === 0 ? Math.abs(minX - cx0) : Math.abs(maxX - cx1);"],
  // Products placed by the day answered: its own sales count as "the other days".
  // the other days' sales taken as all days', the day answered among them
  hindsight: ["others.set(p, x ? { units: t.units - x.units, lines: t.lines - x.lines, first: t.firstDay === key ? t.second : t.first } : { units: t.units, lines: t.lines, first: t.first });", "others.set(p, { units: t.units, lines: t.lines, first: t.first });"],
  // The packing legs without the half table pitch from I/O to the first table (as if the table stood level with I/O).
  "packing-legs": ["Math.hypot(P.lead, Math.abs(dzTable))", "Math.hypot(P.lead, 0)"],
};
const name = process.argv[2], mutant = MUTANTS[name];
if (!mutant) { console.error(`mutants: ${Object.keys(MUTANTS).join(", ")}`); process.exit(2); }
const compile = Module.prototype._compile;
Module.prototype._compile = function (source, filename) {
  if (path.resolve(filename) === target) {
    if (source.split(mutant[0]).length !== 2) { console.error(`mutant target not found exactly once: ${mutant[0]}`); process.exit(2); }
    source = source.replace(mutant[0], mutant[1]);
  }
  return compile.call(this, source, filename);
};
const { cases } = require("./room_count_cases");
const failed = [];
for (const [case_, fn] of cases) { try { fn(); } catch (e) { failed.push(`${case_}: ${e.message.split("\n")[0]}`); } }
console.log(failed.length ? `killed ${name}: ${failed.length} of ${cases.length} cases fail, first "${failed[0]}"` : `survived ${name}: no case noticed`);
process.exit(failed.length ? 0 : 1);
