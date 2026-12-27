#!/usr/bin/env node
"use strict";
// The answer page's engine gives the command line's answer (docs/design/screen.md, "The engine on the page").
// Runs the BUILT bundles dist/ask/engine.js and dist/ask/trial.js in JavaScript contexts that have what a browser has and
// nothing of Node (no require, process, Buffer, module, global): fetch serves dist/, Worker is a second such context. The
// file goes in as bytes. Each case is also asked of `node lab/cli.js people <file> --json --jobs 1`, and the two must agree on
// the whole answer (decision, sentences, orders, trial names) and on every trial's whole record (its state digest included),
// cpuSec and wallSec aside. Cases: the page's example (UTF-8), a small file in CP949, the same rows as an Excel workbook, and a
// file the lab refuses. Then a control: the CP949 file with one quantity changed must NOT agree, or the check proves nothing.
//
//   node scripts/test_ask_engine.js                    after npm run build; about 2 minutes, two processes (this one and the CLI)
//   node scripts/test_ask_engine.js --only=cp949       one case (example, cp949, xlsx, days, refused, room, room-then, room-then-more, room-then-less, room-small, room-pace, room-2, room-14, webshop, room-where, room-where-ask, where-no-room, noday)
//   node scripts/test_ask_engine.js --timeline         also when each trial finished, to set the page's estimate again
//   node scripts/test_ask_engine.js --mutate=orders    the bundle gets the files with one number changed: every case must fail
//   node scripts/test_ask_engine.js --mutate=data      the bundle is served waves.json with one number changed: it must refuse
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { wordsOf: answerWords } = require("../lab/lib/answerWords");
const TIMELINE = process.argv.includes("--timeline"); // when each trial finished, to set the estimate again (src/ask/engine/index.js)

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const EXAMPLE = path.join(ROOT, "src/ask/examples/footwear-2023-01-12.csv");
const REFUSED = path.join(ROOT, "src/ask/examples/refused.csv");
const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const ONLY = arg("only"), MUTATE = arg("mutate");
let failed = 0;
// unit: the visitor chose feet in the form; the page's words say feet, the answer's data stays in metres (the command line's).
const GARAGE = { text: "aisles=2 length=4.8 width=1.2 shelves=4 per-shelf=12", object: { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.2, levels: 4, productsPerShelf: 12 } };
const ROOM = { text: "aisles=6 length=7.2 width=1.5 shelves=2 per-shelf=5 carry=24", object: { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 2, productsPerShelf: 5, carry: 24 }, unit: "ft" };
// Rooms at the ends of the form's range (roomCount LIMITS, the one place it is written): 2 and 14 aisles, outside the old 4 to
// 12, asked as soon as the limits take them (until then said and left out).
const LIMITS = require("../lab/lib/roomCount").LIMITS, BAY = require("../lab/lib/roomCount").PILOT.bayLen;
const roomOf = (aisles, bays, levels, perShelf) => { const m = +(bays * BAY).toFixed(1); return { text: `aisles=${aisles} length=${m} width=1.5 shelves=${levels} per-shelf=${perShelf}`, object: { aisles, aisleLengthM: m, aisleWidthM: 1.5, levels, productsPerShelf: perShelf } }; };
const EDGE_ROOMS = [["room-2", roomOf(2, Math.min(8, LIMITS.bays[1]), 3, 5)], ["room-14", roomOf(14, LIMITS.bays[0], 1, 2)]];
const ok = (cond, msg) => { if (!cond) { failed++; console.log("FAIL " + msg); } return cond; };

// ---------- a browser without Node ----------
const toArrayBuffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
function served(url, mutate) {
  const u = new URL(String(url));
  if (u.origin !== "http://page.test") throw Error(`the engine asked another host: ${url}`);
  const file = path.join(DIST, decodeURIComponent(u.pathname));
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file)) return null;
  let bytes = fs.readFileSync(file);
  if (mutate === "data" && u.pathname === "/waves.json") bytes = Buffer.from(bytes.toString("latin1").replace(/(\d)(\D*)$/, (m, d, rest) => ((+d + 1) % 10) + rest), "latin1");
  return bytes;
}
// A context with an ordinary global object where Node has one (22.8 and later; 3 to 4 times faster: a contextified global
// answers every lookup of Math or Map through an interceptor), else the classic one.
const blank = (globals) => {
  if (!vm.constants || vm.constants.DONT_CONTEXTIFY === undefined) return vm.createContext(globals);
  const ctx = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  return Object.assign(ctx, globals);
};
function realm(stats, mutate) {
  const ctx = blank({
    TextEncoder, TextDecoder, URL, DecompressionStream, console, performance, queueMicrotask,
    setTimeout, clearTimeout, navigator: { hardwareConcurrency: 4 },
    fetch: async (url) => {
      stats.fetched.push(String(url));
      const bytes = served(url, mutate);
      return bytes ? { ok: true, status: 200, arrayBuffer: async () => toArrayBuffer(bytes) } : { ok: false, status: 404 };
    },
  });
  vm.runInContext("globalThis.self = globalThis;", ctx);
  const leaked = vm.runInContext("[typeof require, typeof process, typeof Buffer, typeof module, typeof global, typeof exports].join()", ctx);
  if (leaked !== "undefined,undefined,undefined,undefined,undefined,undefined") throw Error(`the context has Node in it: ${leaked}`);
  return ctx;
}
/** Worker(url) as a browser has it: its own context, messages copied (as JSON: the record already is text), terminate(). */
function workerClass(stats, mutate) {
  return class Worker {
    constructor(url) {
      const u = new URL(String(url));
      if (u.href !== "http://page.test/ask/trial.js") throw Error(`unexpected worker ${url}`);
      stats.workers++;
      this.inner = realm(stats, mutate);
      this.ended = false;
      this.onmessage = this.onerror = null;
      vm.runInContext("self.postMessage = (m) => __out(JSON.stringify(m));", Object.assign(this.inner, { __out: (text) => setImmediate(() => { if (!this.ended && this.onmessage) this.onmessage({ data: JSON.parse(text) }); }) }));
      vm.runInContext(fs.readFileSync(path.join(DIST, "ask/trial.js"), "utf8"), this.inner, { filename: "trial.js" });
    }
    postMessage(m) {
      const text = JSON.stringify(m);
      setImmediate(() => {
        if (this.ended) return;
        try { this.inner.__in = text; vm.runInContext("self.onmessage({ data: JSON.parse(__in) })", this.inner); } catch (e) { if (this.onerror) this.onerror({ message: e.message }); }
      });
    }
    terminate() { this.ended = true; }
  };
}
function page(mutate) {
  const stats = { workers: 0, fetched: [] }, ctx = realm(stats, mutate);
  ctx.Worker = workerClass(stats, mutate);
  ctx.document = { currentScript: { src: "http://page.test/ask/engine.js" } };
  vm.runInContext(fs.readFileSync(path.join(DIST, "ask/engine.js"), "utf8"), ctx, { filename: "engine.js" });
  return { engine: ctx.AskEngine, stats };
}

// ---------- the command line ----------
// One run per file, kept for the control (which asks the same file of the command line); the folders go at the end.
const asked = new Map(), folders = [];
function cli(file, day, room, where = null, times = {}, then = null) {
  const key = `${file}|${day || ""}|${room || ""}|${then || ""}|${where ? where.file + "|" + (where.parts || "") : ""}|${JSON.stringify(times)}`;
  if (asked.has(key)) return asked.get(key);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "ask-engine-"));
  folders.push(out);
  const run = new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, "lab/cli.js"), "people", file, "--json", "--jobs", "1", ...(day ? ["--day", day] : []), ...(room ? ["--room", room] : []), ...(then ? ["--then", then] : []), ...Object.entries(times).flatMap(([k, v]) => [`--${k}`, v]), ...(where ? ["--where", where.file, ...(where.parts ? ["--parts", where.parts] : [])] : [])], { env: { ...process.env, WAREHOUSE_LAB_OUT: out }, windowsHide: true });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ out, code, stdout, stderr: stderr.split("\n").filter((l) => !/^\d+ of \d+ (trials|tries done)$/.test(l)).join("\n") }));
  });
  asked.set(key, run);
  return run;
}

// ---------- the files ----------
// CP949 without an encoder: every two-byte sequence decoded once gives the table backwards.
let cp949 = null;
function encodeCp949(text) {
  if (!cp949) {
    cp949 = new Map();
    const dec = new TextDecoder("euc-kr");
    for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) { const c = dec.decode(new Uint8Array([a, b])); if (c.length === 1 && c !== "\ufffd" && !cp949.has(c)) cp949.set(c, [a, b]); }
  }
  const out = [];
  for (const ch of text) { if (ch.charCodeAt(0) < 0x80) out.push(ch.charCodeAt(0)); else if (cp949.has(ch)) out.push(...cp949.get(ch)); else throw Error(`no CP949 for ${ch}`); }
  return Buffer.from(out);
}
// The first orders of the example: small enough for a quick search, the same rows in each form.
function smallRows(orders) {
  const [head, ...lines] = fs.readFileSync(EXAMPLE, "utf8").replace(/\r\n/g, "\n").trim().split("\n"), keep = new Set();
  const rows = lines.filter((l) => { const o = l.split(",")[0]; if (keep.size < orders) keep.add(o); return keep.has(o); });
  return { head: head.split(","), rows: rows.map((l) => l.split(",")) };
}
// A list of where the small file's styles stand, written here (no shop's rows): 3 aisles, 2 shelves, bays 1 to 5, every size of a style at its place.
const whereText = (small) => ["Product,Location", ...[...new Set(small.rows.map((r) => r[1]))].map((p, i) => `${p},${"ABC"[i % 3]}-${String(1 + (Math.floor(i / 3) % 5)).padStart(2, "0")}-${1 + (Math.floor(i / 15) % 2)}`)].join("\n") + "\n";
// Six days of the example's own rows, each day a different number of orders (4, 5, 6, 7, 8, 9): a file of several days, so that the page and the
// command line both answer a normal day and the busiest day. Order numbers get the day appended, so no order is on two days.
function daysRows() {
  const base = smallRows(9), ids = [...new Set(base.rows.map((r) => r[0]))], rows = [];
  for (let d = 0; d < 6; d++) {
    const take = new Set(ids.slice(0, 4 + d));
    for (const r of base.rows) if (take.has(r[0])) rows.push([`${r[0]}-${d + 1}`, r[1], r[2], r[3], r[4].replace("2023-01-12", `2023-01-0${d + 1}`)]);
  }
  return { head: base.head, rows };
}
// A workbook in a few lines (as lab/test/test_lab.js builds one): a zip of the parts the reader needs, CRCs left 0.
function zipOf(parts) {
  const zlib = require("node:zlib"), locals = [], central = [];
  let offset = 0;
  for (const { name, data } of parts) {
    const raw = Buffer.from(data), packed = zlib.deflateRawSync(raw), nameBuf = Buffer.from(name), local = Buffer.alloc(30), cd = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed); central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
function workbook({ head, rows }) {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const col = (i) => String.fromCharCode(65 + i), text = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  // The time as Excel keeps it: days since 1899-12-30, shown by a date format.
  const serial = (s) => { const [d, hm] = s.split(" "), [y, m, dd] = d.split("-").map(Number), [h, mi] = hm.split(":").map(Number); return (Date.UTC(y, m - 1, dd) - Date.UTC(1899, 11, 30)) / 864e5 + (h * 60 + mi) / 1440; };
  const cells = (r, i) => r.map((v, j) => (head[j] === "qty" ? `<c r="${col(j)}${i}"><v>${v}</v></c>` : head[j] === "order_time" ? `<c r="${col(j)}${i}" s="1"><v>${serial(v)}</v></c>` : text(`${col(j)}${i}`, v))).join("");
  const sheet = [`<row r="1">${head.map((h, j) => text(`${col(j)}1`, h)).join("")}</row>`, ...rows.map((r, i) => `<row r="${i + 2}">${cells(r, i + 2)}</row>`)].join("");
  return zipOf([
    { name: "xl/workbook.xml", data: `<?xml version="1.0"?><workbook ${NS}><workbookPr/><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/styles.xml", data: `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet ${NS}><sheetData>${sheet}</sheetData></worksheet>` },
  ]);
}
/** One quantity of the file raised by one: the bytes the bundle gets under --mutate=orders and in the control. */
function oneNumberChanged(bytes) {
  const text = bytes.toString("latin1"), at = text.indexOf("\n", text.indexOf("\n") + 1); // the second data row
  const line = text.slice(at + 1, text.indexOf("\n", at + 1)), cells = line.split(","), q = cells.length - 2;
  cells[q] = String(Number(cells[q]) + 1);
  return Buffer.from(text.slice(0, at + 1) + cells.join(",") + text.slice(at + 1 + line.length), "latin1");
}

// ---------- the comparison ----------
const KEEP = ["answer", "limit", "table", "problems", "assumptions", "decision", "orders", "trials", "parts", "plan", "text"]; // id, reused and ran name this run, not the answer
// A file of several days answers in parts (a normal day and the busiest day), each with its own trials; one day answers with trials of its own.
const trialsOf = (a) => a.trials ?? (a.parts ?? []).flatMap((p) => p.trials ?? []);
const pick = (o) => Object.fromEntries(KEEP.map((k) => [k, o[k]]));
const recordOf = (text) => { const r = JSON.parse(text); delete r.cpuSec; delete r.wallSec; return JSON.stringify(r); };
function differences(a, b, where = "", out = []) {
  if (out.length >= 6) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${where}.${k}`, out);
    if (!out.length) out.push(`${where || "."}: key order`);
  } else out.push(`${where || "."}: command line ${JSON.stringify(a)?.slice(0, 120)}, page ${JSON.stringify(b)?.slice(0, 120)}`);
  return out;
}

async function compare(name, file, bytes, { refused = false, expectDifferent = false, mutate = null, day = null, room = null, where = null, times = {} } = {}) {
  const began = Date.now(), cliRun = cli(file, day, room && room.text, where, times, room && room.then), { engine, stats } = page(mutate);
  let progress = 0, answer = null, error = null;
  const partials = []; // as the page gets them: { done, partial } as JSON (the engine keeps one object and updates it)
  const t0 = performance.now();
  try { answer = await engine.ask({ name: path.basename(file), bytes: toArrayBuffer(bytes) }, { jobs: 2, ...times, ...(day && { day }), ...(room && { room: room.object, ...(room.unit && { unit: room.unit }) }), ...(where && { where: { bytes: toArrayBuffer(fs.readFileSync(where.file)), ...(where.parts && { parts: where.parts }) } }) }, (done, partial) => { progress = done; partials.push({ done, at: (performance.now() - t0) / 1000, partial: JSON.parse(JSON.stringify(partial)) }); }); } catch (e) { error = e; }
  const pageSec = (performance.now() - t0) / 1000, line = await cliRun, out = line.out;
  if (TIMELINE) console.log(`  ${name} timeline (trials done at s): ${partials.filter((p, i) => i === 0 || p.done !== partials[i - 1].done).map((p) => `${p.done}@${p.at.toFixed(1)}`).join(" ")}; ${pageSec.toFixed(1)} s`);
  const bad = [], timing = { page: 0, cli: 0 };
  if (error) bad.push(`the page threw: ${error.message}`);
  else if (refused) {
    if (line.code !== (where ? 2 : 1)) bad.push(`the command line did not refuse (exit ${line.code})`); // a question about the list is a usage question (exit 2)
    if (answer.refused === undefined) bad.push("the page did not refuse");
    else if (!Array.isArray(answer.ask)) bad.push("a refusal without ask (what the reader is not sure of, [] when nothing)");
    // A refusal of the room found while the day is read (room.says): the command line in its words, the page in the form's (no option to type).
    else if (room && room.says) { if (!room.says.test(line.stderr.replace(/^Error: /, "")) || !room.says.test(answer.refused) || /carry=|pace=/.test(JSON.stringify(answer.words)) || !(answer.words && room.saysKo.test(answer.words.ko.refused))) bad.push(`the room's refusal:\n  command line ${JSON.stringify(line.stderr)}\n  page         ${JSON.stringify(answer.words)}`); }
    else if (!where && `Error: ${answer.refused}\n` !== line.stderr) bad.push(`refusals differ:\n  command line ${JSON.stringify(line.stderr)}\n  page         ${JSON.stringify(answer.refused)}`);
    const header = fs.readFileSync(file, "utf8").split(/\r?\n/)[0].split(",");
    if (answer.header && JSON.stringify([...answer.header]) !== JSON.stringify(header)) bad.push(`header ${JSON.stringify(answer.header)}, file ${JSON.stringify(header)}`);
    // The question as data, for the page to show one click per candidate: what the lab's own reader asks of this file.
    const lab = require("../lab/lib/orders").readTable(fs.readFileSync(file, "utf8")).ask;
    if (JSON.stringify(answer.ask) !== JSON.stringify(lab)) bad.push(`ask differs:\n  command line ${JSON.stringify(lab)}\n  page         ${JSON.stringify(answer.ask)}`);
    if (where) {
      // The list's question, in the page's words (nothing to type) and as data for the form: the rooms tool's question.
      if (where.asks && (!answer.listAsk || !answer.listAsk.ask || !answer.listAsk.question)) bad.push(`a list the parts of which are not known came back without listAsk: ${JSON.stringify(answer).slice(0, 200)}`);
      for (const l of ["en", "ko"]) if (!answer.words || !answer.words[l].refused || /--parts|--where/.test(answer.words[l].refused)) bad.push(`words.${l}: the list's question is not in the page's words: ${JSON.stringify(answer.words && answer.words[l])}`);
    } else if (room && !room.says) for (const l of ["en", "ko"]) { const w = require("../lab/lib/peopleRoomWords").words(l, { page: true }).tooSmall(30, 24); if (!answer.words || answer.words[l].refused !== w || !answer.words[l].room) bad.push(`words.${l}: the room's refusal is not the page's: ${JSON.stringify(answer.words && answer.words[l])}`); }
  } else if (line.code !== 0) bad.push(`the command line failed (exit ${line.code}): ${line.stderr.trim()}`);
  else {
    const want = JSON.parse(line.stdout); const got = JSON.parse(JSON.stringify(answer));
    bad.push(...differences(pick(want), pick(got)));
    // Worded again from the answer's data (lab/lib/answerWords.js) it is the answer's own sentences; words.en, the page's, the
    // same but for the settings to type (the assumptions); words.ko the same shape, all sentences.
    const five = (o, all = true) => JSON.stringify({ answer: o.answer, limit: o.limit, table: o.table, assumptions: all ? o.assumptions : o.assumptions.length, problems: o.problems });
    const same = (w, all) => (got.parts ? w.answer === got.answer && got.parts.every((p, i) => (p.decision ? five(w.parts[i], all) === five(p, all) : w.parts[i].answer === p.answer)) : five(w, all) === five(got, all));
    if (!same(answerWords(got, "en"), true)) bad.push("worded again, the answer is not its own sentences");
    if (!same(got.words.en, false)) bad.push("words.en is not the answer's sentences");
    const setting = JSON.stringify(got.words).match(/\b(unitSec|itemSize|skuMapping|perShoeBox)\b|by-demand|give (start|day)\b/);
    if (setting) bad.push(`the page's words name a setting: ${setting[0]}`);
    // In the visitor's room: the room's own sentences in both languages, in the page's form (no option to type, no seed), and
    // nothing of the dataset's warehouse.
    if (room) {
      const said = JSON.stringify(got.words).match(/carry=|pace=|products=|--products|--room|\bseed\b|시드|not yours|1\.47 ?m|three corridors/);
      if (said) bad.push(`the page's words for a room say "${said[0]}"`);
      if (!got.ctx || !got.ctx.room) bad.push("a room answer without ctx.room");
      // With a list: how one of its codes was read, under the answer, in both languages and without a setting to type.
      if (where) for (const l of ["en", "ko"]) if (!got.words[l].listRead || /--/.test(got.words[l].listRead) || got.words[l].listRead !== answerWords(got, l, { page: true }).listRead) bad.push(`words.${l}.listRead: ${JSON.stringify(got.words[l].listRead)}`);
      if (where && got.listRead !== want.listRead) bad.push("listRead differs from the command line's");
      for (const l of ["en", "ko"]) {
        const said = got.words[l].assumptions.find((a) => a.startsWith(l === "en" ? "The room: " : "방: "));
        if (!said) bad.push(`words.${l}: the room is not said among the assumptions`);
        else if (room.unit === "ft" && (!/\d ?ft\b/.test(said) || /\d ?m\b/.test(said))) bad.push(`words.${l}: the room's lengths are not in feet: ${said}`);
      }
    }
    const ko = JSON.stringify(got.words.ko || null);
    if (!got.words.ko || /undefined|NaN|\[object/.test(ko) || (got.parts ? got.words.ko.parts.length !== got.parts.length : !got.words.ko.table)) bad.push(`words.ko is not a whole answer: ${ko.slice(0, 200)}`);
    if (!Array.isArray(got.header) || !got.header.length) bad.push("no header with the answer (the column form needs it)");
    let records = 0;
    // progress counts the trials of the day being run; in a room also the slow case's, the crew and one picker more on every try (people.js)
    const slowOf = (d) => (d.ctx && d.ctx.room && d.decision.shown !== null && d.decision.shown < d.ctx.hi ? 2 * d.ctx.seeds : 0);
    const lastPart = want.trials ? want : want.parts.filter((p) => p.trials).at(-1);
    const wantTrials = trialsOf(want), lastDay = lastPart ? lastPart.trials.length + slowOf(lastPart) : 0;
    for (const t of wantTrials) {
      const mine = engine.record(t.id), theirs = path.join(out, "trials", t.id + ".json");
      if (!fs.existsSync(theirs)) continue;
      records++;
      if (mine !== null) { timing.page += JSON.parse(mine).wallSec; timing.cli += JSON.parse(fs.readFileSync(theirs, "utf8")).cpuSec; }
      if (mine === null) { bad.push(`trial ${t.id}: the page has no such trial`); break; }
      if (recordOf(mine) !== recordOf(fs.readFileSync(theirs, "utf8"))) { bad.push(`trial ${t.id} (${t.pickers} pickers, seed ${t.seed}): records differ: ${differences(JSON.parse(recordOf(fs.readFileSync(theirs, "utf8"))), JSON.parse(recordOf(mine))).join("; ")}`); break; }
    }
    if (!bad.length && records !== wantTrials.length) bad.push(`only ${records} of ${wantTrials.length} trial records compared`);
    if (progress !== lastDay) bad.push(`progress ended at ${progress}, trials of the last day ${lastDay}`);
    // While it runs: the estimate before the first trial, the crews round by round, the last round's decision the answer's.
    const told = partials.find((p) => p.partial.trying);
    // A day that climbs (every order there at the start and no deadline, crew.js climbOf) starts from 1 picker and 1 packer, any other at the most pickers
    // (8, or the most the room has space for: ctx.hi).
    const climbs = (got.parts ? got.parts.map((p) => p.decision) : [got.decision]).filter(Boolean)[0]?.mode === "climb", firstPickers = climbs ? 1 : (got.ctx && got.ctx.hi) || 8;
    if (!told || !(told.done === 0 && told.partial.trying.length > 0 && told.partial.trying.every(([pickers]) => pickers === firstPickers))) bad.push(`what runs first is not said, or not ${climbs ? "1 picker on a day that climbs" : "the most pickers"}: ${JSON.stringify(told && told.partial.trying)}`);
    const first = partials[0], last = partials.at(-1);
    if (!first || first.done !== 0 || !first.partial.estimate || !(first.partial.estimate.lowSec < first.partial.estimate.highSec)) bad.push(`no estimate before the first trial: ${JSON.stringify(first)}`);
    const decisions = want.trials ? [want.decision] : want.parts.filter((p) => p.trials).map((p) => p.decision); // one per day answered, in the order they are run
    if (!last || last.partial.rounds.length !== decisions.length) bad.push(`rounds of ${last && last.partial.rounds.length} days, answers for ${decisions.length}`);
    else decisions.forEach((d, i) => { if (JSON.stringify(last.partial.rounds[i].decision) !== JSON.stringify(d)) bad.push(`day ${i + 1}: the last round's decision is not the answer's: ${differences(d, last.partial.rounds[i].decision).join("; ")}`); });
    const roundsSeen = new Set(partials.map((p) => JSON.stringify(p.partial.rounds))).size - 1;
    if (roundsSeen < 2) bad.push(`the crews came in ${roundsSeen} round(s), not round by round`);
  }
  // The room form's text of the file: as the lab reads it (CP949, a workbook), not as a page would read it.
  if ((name === "cp949" || name === "xlsx") && !mutate && !expectDifferent) {
    const got = await engine.text({ name: path.basename(file), bytes: toArrayBuffer(bytes) }), want = require("../lab/lib/spec").readTextInfo(path.resolve(file), "/").text;
    if (got !== want) bad.push(`the engine's text of the file is not the lab's (${got.length} against ${want.length} characters)`);
  }
  // The three rooms for a visitor's file: the answer's tries traced again in the workers are the example's race.json, made in Node.
  if (name === "example" && !mutate && !bad.length) {
    const t = performance.now(), got = await engine.race({}), want = JSON.parse(fs.readFileSync(path.join(ROOT, "src/ask/answers/race.json"), "utf8"));
    const keep = (r) => JSON.stringify({ origin: r.origin, seed: r.seed, seeds: r.seeds, answer: r.answer, packers: r.packers, crews: r.crews });
    if (!got || keep(got) !== keep(want)) bad.push(`the page's race is not race.json: ${got ? differences(JSON.parse(keep(want)), JSON.parse(keep(got))) : "none"}`);
    console.log(`  race: ${got ? got.crews.map((c) => c.pickers).join(", ") : "none"} pickers traced in ${((performance.now() - t) / 1000).toFixed(1)} s`);
    // "Watch this day in 3D": the page's own answer has a day, and the text it leaves for the 3D page is the example's days/example.json, character for character (src/ask/make/day.js)
    const w = performance.now();
    if (!engine.canWatch()) bad.push("the engine has no day to watch after answering the example");
    else {
      const day = await engine.watch(), file = fs.readFileSync(path.join(ROOT, "src/ask/days/example.json"), "utf8").replace(/\r\n/g, "\n").replace(/\n$/, ""); // the file ends in a line end
      if (day !== file) bad.push(`the page's day is not days/example.json (${day.length} against ${file.length} characters)`);
      console.log(`  day to watch: ${day.length} characters in ${((performance.now() - w) / 1000).toFixed(1)} s`);
    }
  }
  // The crew limit of a changed room (room.holds): the page's answer tried no larger crew than the changed room has space for, and
  // says the room's line exactly when the search stopped there (en, ko); the command line's answer is the same (above).
  if (room && room.holds && !refused && !mutate && answer && !bad.length) {
    const h = room.holds, c = answer.ctx || {}, enLine = "This room has space for 2 packing tables and 3 pickers, so larger crews were not tried.";
    const koLine = "이 방에는 포장대 2개와 피커 3명이 설 자리가 있어서, 더 큰 인원은 시도하지 않았습니다.";
    if (c.hi !== h.hi || c.packersMax !== h.packersMax) bad.push(`the changed room's limit: hi ${c.hi}, packersMax ${c.packersMax}; want ${h.hi} and ${h.packersMax}`);
    if ((answer.trials || []).some((t) => t.pickers > h.hi || t.packers > h.packersMax)) bad.push(`a crew larger than the changed room has space for was tried: ${JSON.stringify(answer.trials)}`);
    const en = JSON.stringify(answer.words && answer.words.en).includes(enLine), ko = JSON.stringify(answer.words && answer.words.ko).includes(koLine);
    if (en !== h.cut || ko !== h.cut || !!c.roomCut !== h.cut) bad.push(`the room's line ${h.cut ? "missing" : "said"} (en ${en}, ko ${ko}, roomCut ${JSON.stringify(c.roomCut)})`);
    console.log(`  the changed room's limit: ${c.hi} pickers and ${c.packersMax} packers${c.roomCut ? ", the search stopped there and says so" : ""}`);
  }
  // "Watch this day in 3D" in the visitor's room: the day left for the 3D page has that room as its floor (readDay); of
  // several days, the busiest day's crew is played.
  if ((name === "room" || name === "days") && !mutate && !bad.length) {
    const { readDay } = require("../src/core/session/yourDay");
    if (!engine.canWatch()) bad.push(`no day to watch after the answer (${engine.watchNot()})`);
    else {
      const seen = readDay(await engine.watch(), engine.about().versions), want = room && room.object;
      if (!seen.ok) bad.push(`the day to watch is not read by readDay (${seen.why})`);
      else if (want && (!seen.floor || seen.floor.kind !== "room" || seen.floor.spec.aisles !== want.aisles || seen.floor.spec.levels !== want.levels || seen.floor.spec.productsPerShelf !== want.productsPerShelf)) bad.push(`the day's floor is not the room asked: ${JSON.stringify(seen.floor && seen.floor.spec)}`);
      else if (!want && seen.floor) bad.push("a day of the shoe warehouse has a floor of a room");
      else if (!want) { const busy = answer.parts.find((p) => p.role === "busiest"); if (!busy || !busy.decision || seen.crew.pickers !== busy.decision.crew.pickers) bad.push(`the day played is not the busiest's crew (${JSON.stringify(seen.crew)})`); }
      // the next question lets the inputs of this one go (each is as long as the file); the trials' records stay
      const held = engine.about().inputs;
      await engine.ask({ name: "next.csv", bytes: toArrayBuffer(Buffer.from("nothing,here\n1,2\n")) }, {}).catch(() => null);
      if ((name === "days" && !(held > 0)) || engine.about().inputs !== 0) bad.push(`the store keeps ${engine.about().inputs} of ${held} inputs of an earlier question`);
      console.log(`  day to watch: ${seen.ok ? (seen.floor ? `room of ${seen.floor.spec.aisles} aisles` : "shoe warehouse") : seen.why}, ${seen.crew ? seen.crew.pickers : "?"} pickers`);
    }
  }
  const head = answer && (answer.answer || answer.refused || "").split("\n")[0];
  if (expectDifferent) ok(bad.length > 0, `${name}: the page agrees with the command line on a file with one number changed, so this check proves nothing`);
  else ok(!bad.length, `${name}:\n  ${bad.join("\n  ")}`);
  console.log(`${bad.length && !expectDifferent ? "differs" : expectDifferent ? (bad.length ? "differs, as it must" : "AGREES") : "same"}  ${name}: ${head}`);
  if (expectDifferent && bad.length) console.log(`  first difference: ${bad[0].slice(0, 300)}`);
  const est = partials[0] && partials[0].partial && partials[0].partial.estimate;
  console.log(`  page ${pageSec.toFixed(1)} s in this Node (estimate ${est ? `${est.lowSec} to ${est.highSec} s for ${est.rows} rows, ${est.jobs} at once` : "none"}), ${stats.workers} workers, trials ${timing.page.toFixed(1)} s in them; command line trials ${timing.cli.toFixed(1)} s CPU; both ${((Date.now() - began) / 1000).toFixed(1)} s`);
}

async function main() {
  for (const f of ["ask/engine.js", "ask/trial.js", "footwear.json", "cad_layout.json", "waves.json"]) if (!fs.existsSync(path.join(DIST, f))) { console.log(`dist/${f} is missing: run npm run build first`); process.exit(1); }
  // The bundle names trials with the versions stamped at build: they must be the code's versions now, or every name differs.
  const now = require("../lab/lib/engine").versions(), built = JSON.parse(JSON.stringify(page().engine.about().versions));
  if (JSON.stringify(now) !== JSON.stringify(built)) { console.log("dist/ask/engine.js was built from other code than is here now: run npm run build first"); process.exit(1); }
  if (MUTATE === "data") {
    const { engine } = page("data");
    let error = null;
    try { await engine.ask({ name: "example.csv", bytes: toArrayBuffer(fs.readFileSync(EXAMPLE)) }, {}); } catch (e) { error = e; }
    ok(error && /not the data this page was built with/.test(error.message), `served data with one number changed: the page did not refuse (${error ? error.message : "it answered"})`);
    if (error) console.log(`refused, as it must: ${error.message}`);
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ask-files-")), small = smallRows(30);
  const csvText = (head) => [head.join(","), ...small.rows.map((r) => r.join(","))].join("\r\n") + "\r\n";
  const files = {
    example: { file: EXAMPLE },
    cp949: { file: path.join(dir, "주문.csv"), bytes: encodeCp949(csvText(["주문번호", "상품코드", "size", "수량", "주문일시"])) },
    xlsx: { file: path.join(dir, "orders.xlsx"), bytes: workbook(small) },
    days: { file: path.join(dir, "days.csv"), bytes: Buffer.from([daysRows().head.join(","), ...daysRows().rows.map((r) => r.join(","))].join("\r\n") + "\r\n") },
    refused: { file: REFUSED, refused: true },
    // The visitor's own room, as the page's form gives it (an object, lengths in metres, a cart of 24) and as the command line takes it (text).
    room: { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), room: ROOM },
    // A changed room as the form's "What if" sends it (the changed room with the room now in it, roomNow) and as the command line asks it (--room, --then).
    "room-then": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), room: { ...ROOM, then: "aisles=7 length=6", object: { ...ROOM.object, aisles: 7, aisleLengthM: 6, roomNow: (({ carry, ...r }) => r)(ROOM.object) } } },
    // The garage (2 aisles of 1.2 m: 3 pickers, 2 tables) changed to 4 aisles (7 and 3), and the other way round, on the example's
    // orders: the limit is the changed room's (q.holds of the room played), in the answer's ctx and in its sentences, en and ko.
    "room-then-more": { file: EXAMPLE, room: { text: GARAGE.text, then: "aisles=4", object: { ...GARAGE.object, aisles: 4, roomNow: GARAGE.object }, holds: { hi: 7, packersMax: 3, cut: false } } },
    "room-then-less": { file: EXAMPLE, room: { text: GARAGE.text.replace("aisles=2", "aisles=4"), then: "aisles=2", object: { ...GARAGE.object, roomNow: { ...GARAGE.object, aisles: 4 } }, holds: { hi: 3, packersMax: 2, cut: true } } },
    // A room too small for the file's products: refused as the command line refuses it, and on the page in both languages with the way out.
    "room-small": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), refused: true, room: { text: "aisles=4 length=3.6 width=1.5 shelves=1 per-shelf=1", object: { aisles: 4, aisleLengthM: 3.6, aisleWidthM: 1.5, levels: 1, productsPerShelf: 1 } } },
    // A pace the room does not allow (lab/lib/pace.js): refused while the day is read, by the command line and on the page in both languages.
    "room-pace": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), refused: true, room: { text: "aisles=6 length=7.2 width=1.5 shelves=1 per-shelf=5 pace=900", object: { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: 5, pace: 900 }, says: /^900 order lines an hour cannot be picked in this room with 4 shoe boxes on a trip: even at 3 s a pick/, saysKo: /주문 900줄은 피킹할 수 없습니다/ } },
    ...Object.fromEntries(EDGE_ROOMS.map(([name, room]) => [name, { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), room }])),
    // A web shop's export, times round the clock: the visitor's day of work given (people --start --cutoff), with a deadline.
    webshop: { file: path.join(ROOT, "lab/samples/people/webshop.csv"), times: { start: "07:00", cutoff: "14:00", deadline: "17:00" } },
    // The visitor's own list of where products stand (people --where): the page and the command line agree on the whole answer;
    // without --parts both ask which part of a code is the aisle (the page as data, listAsk).
    "room-where": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), room: { text: "length=7.2 width=1.5 per-shelf=5", object: { aisleLengthM: 7.2, aisleWidthM: 1.5, productsPerShelf: 5 } }, where: { file: path.join(dir, "where.csv"), text: whereText(small), parts: "aisle=1 bay=2 shelf=3" } },
    "room-where-ask": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), refused: true, room: { text: "length=7.2 width=1.5 per-shelf=5", object: { aisleLengthM: 7.2, aisleWidthM: 1.5, productsPerShelf: 5 } }, where: { file: path.join(dir, "where.csv"), text: whereText(small), asks: true } },
    // A list without a room: refused as the command line refuses it (the list goes with a room).
    "where-no-room": { file: path.join(dir, "room.csv"), bytes: Buffer.from(csvText(small.head)), refused: true, where: { file: path.join(dir, "where.csv"), text: whereText(small), parts: "aisle=1 bay=2 shelf=3" } },
    // A sentence about the question, not the rows: a day the file does not have is refused as the command line refuses it, not an error of the page.
    noday: { file: path.join(dir, "days-one.csv"), bytes: Buffer.from([daysRows().head.join(","), ...daysRows().rows.map((r) => r.join(","))].join("\r\n") + "\r\n"), refused: true, day: "2023-02-01" },
  };
  for (const [name, f] of Object.entries(files)) {
    if (ONLY && ONLY !== name) continue;
    if (f.room && !f.where && !(f.room.object.aisles >= LIMITS.aisles[0] && f.room.object.aisles <= LIMITS.aisles[1])) { console.log(`not yet  ${name}: the form takes ${LIMITS.aisles[0]} to ${LIMITS.aisles[1]} aisles (roomCount LIMITS)`); continue; }
    if (f.bytes) fs.writeFileSync(f.file, f.bytes);
    if (f.where) fs.writeFileSync(f.where.file, f.where.text);
    const bytes = fs.readFileSync(f.file);
    if (MUTATE === "orders") {
      const changed = name === "xlsx" ? workbook({ ...small, rows: small.rows.map((r, i) => (i === 1 ? [...r.slice(0, 3), String(+r[3] + 1), r[4]] : r)) }) : oneNumberChanged(bytes);
      await compare(`${name} with one number changed for the page`, f.file, changed, { refused: f.refused, room: f.room, where: f.where });
    } else await compare(name, f.file, bytes, { refused: f.refused, day: f.day, room: f.room, where: f.where, times: f.times });
  }
  // The control: one quantity of the CP949 file raised by one for the page only.
  if (!MUTATE && (!ONLY || ONLY === "cp949")) await compare("control: cp949 with one quantity changed for the page", files.cp949.file, oneNumberChanged(files.cp949.bytes), { expectDifferent: true });
  fs.rmSync(dir, { recursive: true, force: true });
  for (const f of folders) fs.rmSync(f, { recursive: true, force: true });
}
module.exports = { page, workbook, smallRows, daysRows, encodeCp949, toArrayBuffer, ROOM };
if (require.main === module) main().then(() => {
  console.log(failed ? `ask engine: ${failed} FAILED` : "ask engine: the page's answers are the command line's");
  process.exitCode = failed ? 1 : 0;
}, (e) => { console.error(e); process.exitCode = 1; });
