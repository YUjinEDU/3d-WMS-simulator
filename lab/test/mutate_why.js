"use strict";
// A clock with two stages swapped must fail the known cases: node lab/test/mutate_why.js <case,...>
// The mutant is applied as the file is loaded, in this process only; the file on disk is not changed.
// Exit 0 with "killed" when the cases catch it, 1 when they do not.
const Module = require("node:module");
const path = require("node:path");
const target = path.join(__dirname, "../lib/orderClock.js");
const SWAP = [['else if (pending.has(id)) stage = "picker";', 'else if (pending.has(id)) stage = "bench";'],
  ['else if (so && so.status === "PICKED") [stage, place] = ["bench", "packing"];', 'else if (so && so.status === "PICKED") [stage, place] = ["picker", null];']];
const compile = Module.prototype._compile;
Module.prototype._compile = function (source, filename) {
  if (path.resolve(filename) === target) for (const [from, to] of SWAP) {
    if (source.split(from).length !== 2) { console.error(`mutant target not found exactly once: ${from}`); process.exit(2); }
    source = source.replace(from, to);
  }
  return compile.call(this, source, filename);
};
const { run, verify } = require("./why_cases");
const problems = [];
for (const name of (process.argv[2] || "bench,picker").split(",")) { let sim; const r = run(name, undefined, (w) => { sim = w.sim; }); problems.push(...verify(name, r, sim)); }
console.log(problems.length ? `killed: ${problems.slice(0, 3).join("; ")}` : "survived: the cases did not notice two swapped stages");
process.exit(problems.length ? 0 : 1);
