#!/usr/bin/env node
"use strict";
// The lab's one entry point. See lab/README.md.
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { TOOLS, call } = require("./lib/tools");

const HELP = `Warehouse lab: simulate a shift, compare settings, keep the evidence.

  node lab/cli.js <tool> [input] [--jobs N] [--out answer.json]
  node lab/cli.js <tool> --help        the tool's input, as a JSON Schema
  node lab/cli.js mcp                  MCP server on standard input and output
  node lab/cli.js wms-connect <name>   keep a WMS session open: one message per line in, one answer per line out

input is a JSON file, "-" for standard input, or JSON text. Files named inside a JSON file are looked up beside that file.

Tools:
${TOOLS.map((t) => `  ${t.name.padEnd(13)} ${t.description}`).join("\n")}
`;

function readInput(arg) {
  if (arg === undefined) return { input: {}, baseDir: process.cwd() };
  const inline = arg.trim().startsWith("{"), text = arg === "-" ? fs.readFileSync(0, "utf8") : inline ? arg : fs.readFileSync(arg, "utf8");
  try { return { input: JSON.parse(text.replace(/^\uFEFF/, "")), baseDir: inline || arg === "-" ? process.cwd() : path.dirname(path.resolve(arg)) }; }
  catch (e) { throw Error(`the input is not valid JSON (${e.message}).${inline ? " Some shells change quotes; put the JSON in a file instead." : ""}`); }
}

function connectWms(name) {
  if (!name) throw Error("give the session a name: node lab/cli.js wms-connect <name>");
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
  const args = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--jobs" || argv[i] === "--out") { if (argv[i + 1] === undefined) throw Error(`${argv[i]} needs a value`); flags[argv[i].slice(2)] = argv[++i]; }
    else if (argv[i] === "--help" || argv[i] === "-h") flags.help = true;
    else if (argv[i].startsWith("--")) throw Error(`unknown option ${argv[i]}`);
    else args.push(argv[i]);
  }
  const [name, arg] = args, tool = TOOLS.find((t) => t.name === name);
  if (!name || (flags.help && !tool)) return void process.stdout.write(HELP);
  if (flags.help) return void process.stdout.write(`${tool.name}: ${tool.description}\n\n${JSON.stringify(tool.schema, null, 2)}\n`);
  if (name === "mcp") return require("./mcp").serve();
  if (name === "wms-connect") return connectWms(arg);
  if (args.length > 2) throw Error("one input at most");
  const jobs = flags.jobs === undefined ? undefined : Number(flags.jobs);
  if (jobs !== undefined && !(Number.isInteger(jobs) && jobs >= 1 && jobs <= 5)) throw Error("--jobs must be from 1 to 5");
  const { input, baseDir } = readInput(arg);
  const text = JSON.stringify(await call(name, input, { baseDir, ...(jobs && { jobs }), onProgress: (done, total) => process.stderr.write(`${done} of ${total} trials\n`) }), null, 2) + "\n";
  if (flags.out) fs.writeFileSync(flags.out, text); else process.stdout.write(text);
}
main(process.argv.slice(2)).catch((e) => { process.stderr.write(`Error: ${e.message}\n`); process.exitCode = 1; });
