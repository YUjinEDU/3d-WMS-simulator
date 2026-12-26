#!/usr/bin/env node
"use strict";
// The lab's one entry point. See lab/README.md.
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { TOOLS, call } = require("./lib/tools");
const store = require("./lib/store");
// the command as the person started it: `npx <package>` from the package command (bin/cli.js), else the script of a checkout
const CMD = process.env.WAREHOUSE_LAB_CMD || "node lab/cli.js";

const HELP = `Warehouse lab: simulate a shift, compare settings, keep the evidence.

  ${CMD} <tool> [input] [--jobs N] [--out answer.json]
  ${CMD} people orders.csv [--deadline 11:30]   a tool that takes a file takes it alone; --<field> <value> sets one more field
  ${CMD} <tool> --help        the tool's input, as a JSON Schema
  ${CMD} mcp                  MCP server on standard input and output
  ${CMD} wms-connect <name>   keep a WMS session open: one message per line in, one answer per line out

Results are kept on this computer: in lab/out of a checkout of the repository; from the npm package in ./lab-results of the folder you
run it in. WAREHOUSE_LAB_OUT="<folder>" puts them elsewhere.
input is a JSON file, "-" for standard input, or JSON text. Files named inside a JSON file are looked up beside that file.
A tool given a plain file (people, check_orders) prints its answer as text; --json prints the whole answer.

Tools:
${TOOLS.map((t) => `  ${t.name.padEnd(13)} ${t.description}`).join("\n")}
`;

function readInput(arg, tool) {
  if (arg === undefined) return { input: {}, baseDir: process.cwd() };
  if (tool?.fromFile && arg !== "-" && !arg.trim().startsWith("{") && !/\.json$/i.test(arg)) return { input: null, baseDir: process.cwd(), plain: true };
  const inline = arg.trim().startsWith("{"), text = arg === "-" ? fs.readFileSync(0, "utf8") : inline ? arg : fs.readFileSync(arg, "utf8");
  try { return { input: JSON.parse(text.replace(/^\uFEFF/, "")), baseDir: inline || arg === "-" ? process.cwd() : path.dirname(path.resolve(arg)) }; }
  catch (e) { throw Error(`the input is not valid JSON (${e.message}).${inline ? " Some shells change quotes; put the JSON in a file instead." : ""}`); }
}

function connectWms(name) {
  if (!name) throw Error(`give the session a name: ${CMD} wms-connect <name>`);
  const { sendTo } = require("./tools/outside"), lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  console.log = console.error;
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let message = null;
    try { message = JSON.parse(line); } catch { /* the session answers BAD_MESSAGE */ }
    const { answers: [answer] } = sendTo(name, undefined, [message], process.cwd());
    process.stdout.write(JSON.stringify(answer) + "\n");
  });
}

async function main(argv) {
  const args = [], flags = {}, fields = {}, tool = TOOLS.find((t) => t.name === argv[0]);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].slice(2), field = argv[i].startsWith("--") && tool && !["jobs", "out", "help", "json"].includes(key) && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--");
    if (argv[i] === "--jobs" || argv[i] === "--out" || field) {
      if (argv[i + 1] === undefined) throw Error(`${argv[i]} needs a value`);
      if (field) fields[key] = value(argv[++i]); else flags[key] = argv[++i];
    } else if (argv[i] === "--help" || argv[i] === "-h") flags.help = true;
    else if (argv[i] === "--json") flags.json = true;
    else if (argv[i].startsWith("--")) throw Error(`unknown option ${argv[i]}${tool ? `; ${tool.name} takes ${Object.keys(tool.schema.properties || {}).map((k) => "--" + k).join(", ")}` : ""}`);
    else args.push(argv[i]);
  }
  const [name, arg] = args;
  if (!name || (flags.help && !tool)) return void process.stdout.write(HELP);
  if (flags.help) return void process.stdout.write(`${tool.name}: ${tool.description}\n\n${JSON.stringify(tool.schema, null, 2)}\n`);
  if (name === "mcp") return require("./mcp").serve();
  if (name === "wms-connect") return connectWms(arg);
  if (args.length > 2) throw Error("one input at most");
  const jobs = flags.jobs === undefined ? undefined : Number(flags.jobs);
  if (jobs !== undefined && !(Number.isInteger(jobs) && jobs >= 1 && jobs <= 5)) throw Error("--jobs must be from 1 to 5");
  const { input, baseDir, plain } = readInput(arg, tool);
  // With a plain file the tool places the options itself (check_orders puts them under orders); otherwise they are top-level fields.
  const unknown = plain ? [] : Object.keys(fields).filter((k) => !Object.hasOwn(tool?.schema.properties || {}, k));
  if (unknown.length) throw Error(`unknown option --${unknown[0]}${tool ? `; ${tool.name} takes ${Object.keys(tool.schema.properties || {}).map((k) => "--" + k).join(", ")}` : ""}`);
  const answer = await call(name, plain ? tool.fromFile(arg, fields) : { ...input, ...fields }, { baseDir, ...(jobs && { jobs }), onProgress: (done, total) => process.stderr.write(`${done} of ${total} trials\n`) });
  const text = plain && !flags.json && !flags.out ? (typeof answer.text === "string" ? answer.text : JSON.stringify(answer, null, 2) + "\n") : JSON.stringify(answer, null, 2) + "\n";
  if (flags.out) fs.writeFileSync(flags.out, text); else process.stdout.write(text);
  if (store.installed()) process.stderr.write(`Results are kept in ${store.home()} (WAREHOUSE_LAB_OUT changes the place).\n`);
}
// A field's value on the command line: JSON if it reads as JSON, 1,2,3 as a list of numbers, otherwise the text itself.
function value(text) {
  try { return JSON.parse(text); } catch { return /^\d+(,\d+)+$/.test(text) ? text.split(",").map(Number) : text; }
}
main(process.argv.slice(2)).catch((e) => { process.stderr.write(`Error: ${e.message}\n`); process.exitCode = 1; });
