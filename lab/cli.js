#!/usr/bin/env node
"use strict";
// The lab's one entry point. See lab/README.md.
// Exit codes: 0 an answer; 1 it could not be answered (the tool refused the file or failed; the message is "Error: " and the
// tool's own words, which scripts/test_ask_engine.js compares with the page); 2 wrong use (an unknown tool or option, a file
// that is not there or not an order file, input that does not fit the tool). The Python client only tells 0 from the rest.
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { TOOLS, call } = require("./lib/tools");
const { check } = require("./lib/schema");
const { checkText, quote } = require("./lib/checkWords");
const { toolHelp } = require("./lib/toolHelp");
const { peoplePage, whyPage } = require("./lib/terminalPage");
const store = require("./lib/store");
// the command as the person started it: `npx <package>` from the package command (bin/cli.js), else the script of a checkout
const CMD = process.env.WAREHOUSE_LAB_CMD || "node lab/cli.js";
const PACKAGE = require("../package.json");

class WrongUse extends Error {} // exit 2; anything else a tool throws is exit 1
const wrong = (message) => new WrongUse(message);

// Tool descriptions wrapped to the window (80 columns when the output goes into a file), beside their names.
function toolList() {
  const width = Math.max(50, Math.min(process.stdout.columns || 80, 120) - 1), indent = 16, out = [];
  for (const t of TOOLS) {
    let line = `  ${t.name.padEnd(indent - 3)} `;
    for (const word of t.description.split(" ")) {
      if (line.length + word.length + 1 > width && line.trim().length > t.name.length) { out.push(line.trimEnd()); line = " ".repeat(indent); }
      line += word + " ";
    }
    out.push(line.trimEnd());
  }
  return out.join("\n");
}
const help = () => `Warehouse lab: drop in a day of orders, see what happens before you hire people.

  ${CMD} people orders.csv
      how many pickers you need, and when the last order is packed
  ${CMD} check_orders orders.csv
      how the file is read, before anything runs
  ${CMD} why orders.csv --pickers 2
      why the last order is packed when it is
  ${CMD} rooms orders.csv --now "aisles=8 length=12 shelves=5" --then aisles=9
      whether a change to the room makes people walk less (a count, no sim)

The file is CSV or Excel, one row per order line. Options:
  --column "order=Order No"   which column is which: order, sku, qty, time
  --where-column "product=Style"  the same for the list given with --where: product, place, qty
  --deadline 11:30, --start 08:00, --maxPickers 6, ...
                              any field of the tool (people --help lists them)
  --json                      the whole answer as JSON
  --out answer.txt            the answer into a file (JSON if it ends in .json)
                              (in Windows PowerShell use this, not >)
  --jobs N                    trials at once, 1 to 5 (3)

  ${CMD} --version
      the versions of the package, the engine and its data, for a bug report
  ${CMD} <tool> input.json
      every other tool: JSON in a file, - for standard input, or the text itself
  ${CMD} <tool> --help
      a tool's options with examples (--schema: as a JSON Schema)
  ${CMD} mcp
      the tools for an MCP client, on standard input and output
  ${CMD} wms-connect <name>
      keep a WMS session open: one message per line in, one answer per line out

Results stay on this computer: in lab/out of a checkout of the repository; from
the npm package in ./lab-results of the folder you run it in.
WAREHOUSE_LAB_OUT="<folder>" puts them elsewhere. Files named inside a JSON file
are looked up beside that file.
Exit code: 0 an answer, 1 it could not be answered, 2 wrong use.

All tools:
${toolList()}
`;

function versionsNow() {
  const { model, data, lab } = require("./lib/engine").versions();
  return { package: PACKAGE.version, model, data, lab };
}
const versionLine = (v) => `${PACKAGE.name} ${v.package} (engine ${v.model.slice(0, 12)}, data ${v.data.slice(0, 12)}, lab ${v.lab.slice(0, 12)})\n`;

// The nearest name: one letter wrong, missing, extra or two swapped (one more per four letters), else one it starts.
function nearest(name, names) {
  const d = (a, b) => {
    const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) m[i][j] = Math.min(m[i][j], m[i - 2][j - 2] + 1);
    }
    return m[a.length][b.length];
  };
  const lower = name.toLowerCase().replace(/-/g, "_"), best = names.map((n) => [d(lower, n.toLowerCase()), n]).sort((a, b) => a[0] - b[0])[0];
  if (best && best[0] <= Math.max(1, Math.floor(name.length / 4))) return best[1];
  return lower.length >= 4 ? names.find((n) => n.toLowerCase().startsWith(lower)) ?? null : null; // "check" is check_orders
}

const q = (text) => `"${text}"`; // a file name in a message, as it would be typed (no JSON escapes in Windows paths)
const ORDER_FILE = /\.(csv|tsv|txt|xlsx|xlsm)$/i;
const filesIn = (dir) => { try { return fs.readdirSync(dir).filter((f) => ORDER_FILE.test(f)).slice(0, 5); } catch { return []; } };
const PICTURES = [["PNG", [0x89, 0x50, 0x4e, 0x47]], ["JPEG", [0xff, 0xd8, 0xff]], ["GIF", [0x47, 0x49, 0x46, 0x38]], ["PDF", [0x25, 0x50, 0x44, 0x46]], ["WebP", [0x52, 0x49, 0x46, 0x46]]];
/** Before a tool reads the file: is it there, a file, not empty, not a picture, readable? Each answer names the next step. */
function checkFile(arg) {
  const full = path.resolve(arg), here = path.dirname(full);
  let stat;
  try { stat = fs.statSync(full); } catch {
    const near = filesIn(here);
    throw wrong(`there is no file ${q(arg)} in ${here}.\n` + (near.length ? `Order files there: ${near.join(", ")}.` : "Check the name, or give the whole path; put it in quotes if it has spaces."));
  }
  if (stat.isDirectory()) {
    const inside = filesIn(full);
    throw wrong(`${q(arg)} is a folder; give an order file${inside.length ? `, e.g. ${CMD} people ${q(path.join(arg, inside[0]))}` : " in it"}.`);
  }
  if (stat.size === 0) throw wrong(`${q(arg)} is empty (0 bytes). If it is still open in Excel, save it there first.`);
  let head = Buffer.alloc(0);
  try { const fd = fs.openSync(full, "r"); try { head = Buffer.alloc(8); fs.readSync(fd, head, 0, 8, 0); } finally { fs.closeSync(fd); } }
  catch (e) { throw plainError(e, arg); }
  const picture = PICTURES.find(([, magic]) => magic.every((b, i) => head[i] === b));
  if (picture) throw wrong(`${q(arg)} is a ${picture[0]} file, not a list of orders. Export the orders from your shop or spreadsheet as CSV or Excel and give that file.`);
}

// A file error in words: what is wrong and what to do (no stack, no error code alone).
function plainError(e, file) {
  const name = e.path ? q(path.basename(e.path)) : file ? q(file) : "the file";
  if (e.code === "EBUSY" || (process.platform === "win32" && e.code === "EPERM" && !e.syscall?.startsWith("mkdir")))
    return Error(`${name} is open in another program (Excel?) that keeps others out. Close it there, or save a copy under another name, and try again.`);
  if (e.code === "EACCES" || e.code === "EPERM") return Error(`${name} cannot be opened: this user may not read or write it. Copy it to a folder of your own and try again.`);
  if (e.code === "ENOENT") return wrong(`there is no file or folder ${q(e.path ?? file)}. Check the name.`);
  if (e.code === "EISDIR") return wrong(`${name} is a folder; give a file.`);
  if (e.code === "ENOSPC") return Error("the disk is full: there is no room for the results.");
  return e;
}

function readInput(arg, tool) {
  if (arg === undefined) return { input: {}, baseDir: process.cwd() };
  if (tool?.fromFile && arg !== "-" && !arg.trim().startsWith("{") && !/\.json$/i.test(arg)) return { input: null, baseDir: process.cwd(), plain: true };
  const inline = arg.trim().startsWith("{");
  if (!inline && arg !== "-") checkFile(arg);
  const text = arg === "-" ? fs.readFileSync(0, "utf8") : inline ? arg : fs.readFileSync(arg, "utf8");
  try { return { input: JSON.parse(text.replace(/^\uFEFF/, "")), baseDir: inline || arg === "-" ? process.cwd() : path.dirname(path.resolve(arg)) }; }
  catch (e) { throw wrong(`the input is not valid JSON (${e.message}).${inline ? " Some shells change quotes; put the JSON in a file instead." : ""}`); }
}

function connectWms(name) {
  if (!name) throw wrong(`give the session a name: ${CMD} wms-connect <name>`);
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

const OWN = ["jobs", "out", "help", "json", "column", "version", "schema", "all"];
const options = (tool, plain) => {
  const top = Object.keys(tool.schema.properties || {}), orders = tool.schema.properties?.orders?.properties;
  return plain ? [...top, ...Object.keys(orders || {})].filter((k) => k !== "file" && k !== "orders") : top;
};
const EXAMPLE = { deadline: "11:30", start: "08:00", cutoff: "15:00", day: "2026-03-05", which: "busiest", pickers: "3", minPickers: "2", maxPickers: "6", packers: "3", seeds: "1,2,3", perShoeBox: "2", unitSec: "4.3", little: "10", skuMapping: "by-demand", dateOrder: "dmy", now: '"aisles=8 length=12 shelves=5"', then: '"aisles=9 length=10.8"', products: "800", pass: "no", columns: "'{\"order\": \"Nr\"}'" };
// An option the tool does not take: the nearest it does (--column among them), else where the list is; one line either way.
function unknownOption(arg, tool, first, takes = tool ? options(tool, !!tool.fromFile) : []) {
  if (!tool) return wrong(`unknown option ${arg}.${first ? ` Start with a tool: ${CMD} people orders.csv` : ""}`);
  const near = arg.startsWith("--") ? nearest(arg.slice(2), [...takes, ...OWN]) : null;
  return wrong(`unknown option ${arg}. ${near ? `Did you mean --${near}?` : `${CMD} ${tool.name} --help lists what ${tool.name} takes.`}`);
}
// A value an option does not take, in words: what it takes and an example, not the schema's pattern.
function refusedValue(tool, fields, e) {
  const k = Object.keys(fields).find((f) => e.message.startsWith(`${tool.name}.${f} `) || e.message.startsWith(`${tool.name}.orders.${f} `) || e.message.startsWith(`${tool.name}.${f}[`));
  if (!k) return `${e.message}. ${CMD} ${tool.name} --help shows what it takes.`;
  const spec = tool.schema.properties?.[k] ?? tool.schema.properties?.orders?.properties?.[k] ?? {}, v = fields[k];
  const takes = spec.enum ? `one of ${spec.enum.join(", ")}` : spec.minItems ? `at least ${spec.minItems} numbers` : spec.minimum !== undefined && spec.maximum !== undefined ? `a number from ${spec.minimum} to ${spec.maximum}` : null;
  const shown = Array.isArray(v) ? v.join(",") : typeof v === "object" ? JSON.stringify(v) : String(v);
  return `--${k} ${shown} is not what it takes${takes ? `: ${takes}` : ""}.${EXAMPLE[k] ? ` For example --${k} ${EXAMPLE[k]}.` : ""} ${CMD} ${tool.name} --help lists the options.`;
}
/** --column order=Nr: one column of the file, the part before the first = names what it holds, the rest is the header. */
function column(text) {
  const at = text.indexOf("=");
  const key = at < 0 ? "" : text.slice(0, at).trim(), header = at < 0 ? "" : text.slice(at + 1).trim();
  if (!key || !header) throw wrong(`--column takes what=header, e.g. --column order=Nr or --column "sku=Item No" (got ${JSON.stringify(text)}).`);
  return [key, header];
}

function unknownTool(name, arg) {
  const near = nearest(name, TOOLS.map((t) => t.name));
  if (near) return wrong(`there is no tool "${name}". Did you mean ${near}? ${CMD} ${near}${arg ? " " + quote(arg) : ""}`);
  if (ORDER_FILE.test(name) || fs.existsSync(name)) return wrong(`say what to do with the file first: ${CMD} people ${q(name)} (or check_orders, why).`);
  return wrong(`there is no tool "${name}". The tools are listed by ${CMD} --help; most people want ${CMD} people orders.csv`);
}

async function main(argv) {
  const args = [], flags = {}, fields = {}, columns = {}, whereColumns = {}, tool = TOOLS.find((t) => t.name === argv[0]);
  // A tool name that is not one is said first, whatever options follow it.
  if (!tool && argv[0] !== undefined && !argv[0].startsWith("-") && argv[0] !== "/?" && !["mcp", "wms-connect"].includes(argv[0]) && !argv.some((a) => ["--help", "-h", "--version", "-v"].includes(a)))
    throw unknownTool(argv[0], argv[1]?.startsWith("-") ? undefined : argv[1]);
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i], given;
    const eq = arg.startsWith("--") ? arg.indexOf("=") : -1; // --deadline=11:30 is --deadline 11:30
    if (eq > 2) [arg, given] = [arg.slice(0, eq), arg.slice(eq + 1)];
    const key = arg.slice(2), next = given ?? argv[i + 1];
    const takes = arg === "--jobs" || arg === "--out" || arg === "--column" || arg === "--where-column", field = arg.startsWith("--") && tool && !OWN.includes(key) && next !== undefined && (given !== undefined || !next.startsWith("--"));
    if (takes || field) {
      if (next === undefined || (given === undefined && next.startsWith("--"))) throw wrong(`${arg} needs a value, e.g. ${arg === "--column" ? "--column order=Nr" : arg === "--where-column" ? "--where-column product=Style" : arg === "--jobs" ? "--jobs 2" : arg === "--out" ? "--out answer.txt" : `${arg} <value>`}.`);
      if (given === undefined) i++;
      if (arg === "--column") { const [k, v] = column(next); columns[k] = v; }
      else if (arg === "--where-column") { const [k, v] = column(next); whereColumns[k] = v; }
      else if (field) fields[key] = value(next); else flags[key] = next;
    } else if (arg === "--help" || arg === "-h" || arg === "/?") flags.help = true;
    else if (arg === "--schema") flags.schema = true;
    else if (arg === "--all") flags.all = true;
    else if (arg === "--json") flags.json = true;
    else if (arg === "--version" || arg === "-v") flags.version = true;
    else if (tool && options(tool, true).includes(key)) throw wrong(`${arg} needs a value, e.g. ${EXAMPLE[key] ? `${arg} ${EXAMPLE[key]}` : `${arg} <value>; ${CMD} ${tool.name} --help says what it takes`}.`);
    else if (arg.startsWith("--") || (arg.startsWith("-") && arg.length > 1 && arg !== "-")) throw unknownOption(arg, tool, args.length === 0);
    else args.push(arg);
  }
  const [name, arg] = args;
  if (flags.version) return void process.stdout.write(versionLine(versionsNow()));
  if (!name || (flags.help && !tool)) return void process.stdout.write(help());
  if (name === "mcp") return require("./mcp").serve();
  if (name === "wms-connect") return connectWms(arg);
  if (!tool) throw unknownTool(name, arg);
  if (flags.schema) return void process.stdout.write(JSON.stringify(tool.schema, null, 2) + "\n"); // the Python client's schema() reads this
  if (flags.help) return void process.stdout.write(toolHelp(tool, CMD, Math.max(50, Math.min(process.stdout.columns || 80, 100))));
  if (args.length > 2) throw wrong(`one input at most, got ${args.length - 1}: ${args.slice(1).map(q).join(" ")}. Put a file name with spaces in quotes.`);
  const jobs = flags.jobs === undefined ? undefined : Number(flags.jobs);
  if (jobs !== undefined && !(Number.isInteger(jobs) && jobs >= 1 && jobs <= 5)) throw wrong("--jobs must be a whole number from 1 to 5.");
  const { input, baseDir, plain } = readInput(arg, tool);
  // Windows PowerShell 5.1 drops the quotes inside '{"order":"Nr"}' on the way to a program: say what works there.
  if (typeof fields.columns === "string" && fields.columns.trim().startsWith("{")) throw wrong(`--columns lost the quotes inside its JSON on the way (Windows PowerShell does that). Write each column as --column order=Nr, e.g. --column "order=Order No".`);
  // --column fills columns: for a plain file the tool places it (check_orders puts it under orders); in JSON it is a top-level field.
  if (Object.keys(columns).length) {
    if (!plain && !Object.hasOwn(tool.schema.properties || {}, "columns")) throw wrong(`--column goes with an order file: ${CMD} ${tool.fromFile ? tool.name : "people"} orders.csv --column order=Nr`);
    const json = fields.columns ?? input?.columns;
    if (json !== undefined && (typeof json !== "object" || json === null || Array.isArray(json))) throw wrong('--columns must be JSON like {"order": "Nr"}; --column order=Nr is the same without quotes inside.');
    fields.columns = { ...json, ...columns };
  }
  // --where-column fills whereColumns: the columns of the list given with --where (rooms, people, why), as --column for the order file.
  if (Object.keys(whereColumns).length) {
    if (!Object.hasOwn(tool.schema.properties || {}, "whereColumns")) throw wrong(`--where-column goes with a list of where products stand: ${CMD} rooms orders.csv --now "length=12" --where stock.csv --where-column product=Style`);
    fields.whereColumns = { ...(fields.whereColumns ?? input?.whereColumns), ...whereColumns };
  }
  if (plain) checkFile(arg);
  else if (arg === undefined && tool.fromFile) throw wrong(`${tool.name} needs an order file: ${CMD} ${tool.name} orders.csv`);
  // An option the tool does not take, with the nearest one it does. With a plain file the tool places the options itself
  // (check_orders puts most under orders), so those count too.
  const takes = options(tool, plain), unknown = Object.keys(fields).filter((k) => !takes.includes(k));
  if (unknown.length) throw unknownOption("--" + unknown[0], tool, false, takes);
  // One value for a list option is a list of one: --seeds 1 is --seeds [1].
  for (const [k, v] of Object.entries(fields)) {
    const spec = tool.schema.properties?.[k] ?? tool.schema.properties?.orders?.properties?.[k];
    if (spec?.type === "array" && !Array.isArray(v)) fields[k] = [v];
  }
  const request = plain ? tool.fromFile(arg, fields) : { ...input, ...fields };
  try { check(tool.schema, request, name); } catch (e) { throw wrong(plain ? refusedValue(tool, fields, e) : `${e.message}. ${CMD} ${name} --help shows what it takes.`); }
  // Ctrl+C: say what is kept. Trials that finished are saved one by one and are not run again when the same is asked.
  process.once("SIGINT", () => { process.stderr.write("\nStopped. Trials that finished are kept; ask the same again and it goes on from there.\n"); process.exit(130); });
  const answer = await call(name, request, { baseDir, cmd: CMD, fileShown: plain ? quote(arg) : undefined, ...(jobs && { jobs }), onProgress: (done, total) => process.stderr.write(`${done} of ${total} tries done\n`) });
  // Text for a plain file (people and why write their own; check_orders in checkWords.js); JSON with --json, an --out ending in .json, or JSON input.
  const asJson = !plain || flags.json || /\.json$/i.test(flags.out ?? "");
  // people and why: laid out for the window (terminalPage.js); their text field and --json are left as they are.
  const screen = !flags.out && process.stdout.isTTY === true, width = screen ? process.stdout.columns || 80 : 80;
  const words = name === "people" && plain && !asJson ? peopleText(answer, { width, screen, all: flags.all })
    : name === "why" && plain && !asJson ? whyPage(answer, { width, words: require("./lib/whyWords").words("en"), also: require("./lib/crewWords").words("en").also })
    : typeof answer.text === "string" ? answer.text : name === "check_orders" ? checkText(answer, { cmd: CMD, file: arg, columns: fields.columns, day: fields.day, which: fields.which }) : null;
  const text = asJson || words === null ? JSON.stringify(plain || flags.json ? { ...answer, versions: answer.versions ?? versionsNow() } : answer, null, 2) + "\n" : words;
  if (flags.out) { try { fs.writeFileSync(flags.out, text); } catch (e) { throw plainError(e, flags.out); } process.stderr.write(`The answer is in ${path.resolve(flags.out)}\n`); }
  else process.stdout.write(text);
  if (store.installed()) process.stderr.write(`Results are kept in ${store.home()} (WAREHOUSE_LAB_OUT changes the place).\n`);
}
function peopleText(answer, opts) {
  const { words } = require("./lib/crewWords"), { dayWords } = require("./lib/crewDays"), said = dayWords("en");
  return peoplePage(answer, { ...opts, words: words("en"), title: (p) => said.title(p.role, p.day, answer.ctx?.withYear ?? false) });
}
// A field's value on the command line: JSON if it reads as JSON, 1,2,3 as a list of numbers, otherwise the text itself.
function value(text) {
  try { return JSON.parse(text); } catch { return /^\d+(,\d+)+$/.test(text) ? text.split(",").map(Number) : text; }
}

// Output into a pipe that closes early (| more, | head): stop quietly.
process.stdout.on("error", (e) => { if (e.code !== "EPIPE") process.stderr.write(`Error: the answer could not be written (${e.message}).\n`); process.exit(e.code === "EPIPE" ? 0 : 1); });
main(process.argv.slice(2)).catch((e) => {
  const shown = e instanceof WrongUse ? e : e.usage ? wrong(e.message) : plainError(e); // a tool's usage: true is wrong use too (rooms: a room it cannot read)
  process.stderr.write(`Error: ${shown.message}\n`);
  process.exitCode = shown instanceof WrongUse ? 2 : 1;
});
module.exports = { WrongUse };
