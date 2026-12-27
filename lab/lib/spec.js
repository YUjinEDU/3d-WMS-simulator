"use strict";
// The trial: one simulated shift, fully described. Everything the lab does (futures, benchmarks, tuning, fitting,
// layouts, external WMS sessions) is a set of these. freeze() turns what a person writes into a job that holds
// the content of every input file, so the same job always means the same run.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { PARAMETER_SPECS } = require("../../src/core/sim/parameters");
const { settings, live } = require("../../src/core/session/scenario");
const { normalizeLayout, isBlock, BLOCK_RULES, blockJobProblems } = require("./layout");
const { BUILT_IN } = require("./policy");
const { check } = require("./schema");

const FORMAT = "warehouse-lab-trial/1";
const TICKS_PER_MIN = 240, MAX_HOURS = 24;
// In the engine's table but read by no simulation code: setting them would silently change nothing.
const NOT_USED = new Set(["shortHandlingDelay", "radioResponseDelay", "narrowAisleAdjustFactor", "putawayCycleTime", "packStationsCount"]);
const PARAMETERS = Object.freeze(Object.fromEntries(PARAMETER_SPECS
  .filter((s) => s.role !== "benchmark" && !NOT_USED.has(s.key) && !Object.hasOwn(live, s.key))
  .map((s) => [s.key, { default: s.value, min: s.range[0], max: s.range[1], unit: s.unit, label: s.label, evidence: s.grade }])));
const RULES = Object.freeze(Object.keys(live).filter((k) => k !== "autoRelease"));

const whole = (minimum, maximum, description) => ({ type: "integer", minimum, maximum, description });
const TRIAL_SCHEMA = {
  type: "object", additionalProperties: false, description: "One simulated shift. Everything has a default; {} runs the public dataset for one hour.",
  properties: {
    name: { type: "string", maxLength: 80, description: "Your label for this setting" },
    orders: { type: "object", additionalProperties: false, description: "Leave out for the public dataset's waves; give file for your own CSV", properties: {
      file: { type: "string", description: "CSV with an order and a sku column; quantity, time, wave and size are optional" },
      columns: { type: "object", description: 'Your header names, e.g. {"order": "Order No"}' },
      skuMapping: { enum: ["strict", "by-demand"], description: "strict: SKUs must exist in the racks. by-demand: your SKUs take the place of warehouse SKUs of equal demand rank" },
      dateOrder: { enum: ["dmy", "mdy"], description: "Dates like 03/04/2027: day first (dmy) or month first (mdy). Only needed when no date in the file settles it; the answer says which was read" },
      linesPerWave: whole(1, 500, "Close a wave at this many lines (24)"), waveWindowMin: { type: "number", minimum: 0, maximum: 1440, description: "or this long after its first order (30)" },
      day: { type: "string", description: "Public dataset only: the waves of this day, e.g. 2023-01-18, each known from its own time on (release arrivals)" },
      from: whole(0, 1e6, "First wave to use (0)"), count: whole(1, 1e6, "How many waves to use (all)") } },
    release: { type: "object", additionalProperties: false, description: "asap: next wave whenever a picker is free. arrivals: the same, but a wave is unknown before its time (dataset day, or your file's time column). recorded: released exactly at your file's times, all at once if they share one. rate: evenly at linesPerHour", properties: {
      mode: { enum: ["asap", "arrivals", "recorded", "rate"] }, linesPerHour: { type: "number", minimum: 1, maximum: 5000 } } },
    strategy: { enum: ["RANDOM", "CLASS-BASED", "DEDICATED", "HYBRID"], description: "Slotting of the public dataset (CLASS-BASED)" },
    pickers: whole(1, 8, "Pickers (6)"), packers: whole(1, 8, "Packing stations with a packer (4)"), forklifts: whole(0, 2, "Reach trucks (2); 0 only with rules.stockRule \"enough\""),
    rules: { type: "object", description: "Named work rules and settings: " + RULES.join(", ") },
    parameters: { type: "object", description: "Model parameters, within their evidence range. See the describe tool" },
    policy: { type: ["string", "object"], description: 'Route decision at dispatch: a built-in name or {"file": "my-policy.js"}' },
    layout: { type: "object", description: "Rack rows, bays and slotting edits. See the layout tool" },
    seed: whole(0, 15000, "Random seed (1)"), stockSeed: whole(0, 15000, "Seed of the starting stock (follows seed)"),
    hours: { type: "number", minimum: 0.1, maximum: MAX_HOURS, description: "Longest simulated time (1; with your own orders 8, with a dataset day 14)" },
    warmupMin: { type: "number", minimum: 0, maximum: 600, description: "Leave the first minutes out of the metrics (0)" },
    stopWhenDone: { type: "boolean", description: "End once every order is packed (true with your own orders or a dataset day)" },
    commands: { type: "array", maxItems: 5000, description: "Changes during the shift", items: { type: "object", additionalProperties: false, required: ["atMin", "type"], properties: {
      atMin: { type: "number", minimum: 0, maximum: MAX_HOURS * 60 }, type: { enum: ["pickers", "packers", "settings", "disrupt", "release"] }, value: {} } } },
  },
};

// Study 1 keeps these for its confirmatory run (CLAUDE.md, scripts/research/study1_registry.js).
function checkSeed(name, s) {
  if ((s >= 5001 && s <= 5200) || s >= 15001) throw Error(`${name} ${s} is reserved for study 1's untouched test set; use a seed below 5001`);
  return s;
}
const sha = (text) => createHash("sha256").update(text).digest("hex");
// Files as spreadsheets save them: UTF-8 with or without BOM, UTF-16 with BOM, and when the bytes are not UTF-8,
// the legacy code page whose header gives the most known order columns (Excel on Korean, Western or Japanese Windows).
const LEGACY = [["cp949", "euc-kr"], ["cp1252", "windows-1252"], ["shift_jis", "shift_jis"]];
function decode(bytes) {
  // An Excel workbook (a zip file), or the older container Office uses for .xls and for password-protected workbooks:
  // the first sheet with an order and a SKU column becomes CSV text (xlsx.js).
  if ((bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0)) {
    const { toCsv } = require("./xlsx"), { looksLikeOrders } = require("./orders"), { text, read, sheets } = toCsv(bytes, looksLikeOrders);
    const named = read.map((n) => `"${n}"`), others = sheets.filter((n) => !read.includes(n));
    return { text, encoding: null, note: (read.length > 1 ? `Read the sheets ${named.slice(0, -1).join(", ")} and ${named.at(-1)} of an Excel workbook one after the other (same columns); check that they are not copies of each other` :
      `Read the sheet ${named[0]} of an Excel workbook`) + (others.length ? ` (not read: ${others.join(", ")})` : "") + "; dates and numbers are as the sheet shows them." };
  }
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "UTF-16" };
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "UTF-16" };
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: null }; } catch { /* not UTF-8: a legacy code page */ }
  if (bytes.subarray(0, 512).includes(0)) throw Error("this file is not text (it holds zero bytes); save it as CSV UTF-8 and give that file");
  const { readOrders } = require("./orders"), none = { all: new Set(), face: new Set(), demand: {} };
  const known = (text) => { try { return Object.keys(readOrders(text.split("\n")[0] + "\n", none).columns).length; } catch { return 0; } };
  const tried = LEGACY.map(([name, label], i) => { const text = new TextDecoder(label).decode(bytes); return { name, text, known: known(text), bad: text.split("\uFFFD").length - 1, i }; });
  const best = tried.sort((a, b) => b.known - a.known || a.bad - b.bad || a.i - b.i)[0];
  return { text: best.text, encoding: best.name };
}
/** { text, encoding, note }: encoding is null for UTF-8, else the name of the one used; note says which sheet of a workbook was read (else absent). */
const readTextInfo = (file, baseDir) => {
  const full = path.resolve(baseDir, file);
  if (!fs.existsSync(full)) throw Error(`file not found: ${full}`);
  const { text, encoding, note } = decode(fs.readFileSync(full));
  return { text: text.replace(/\r\n/g, "\n"), encoding, ...(note && { note }) };
};
const readText = (file, baseDir) => readTextInfo(file, baseDir).text;

// A disturbance is written in minutes: {kind, target, amount, minutes}. The engine wants start and end ticks.
function engineCommand({ atMin, type, value }) {
  const tick = Math.round(atMin * TICKS_PER_MIN);
  if (type === "settings") { settings(value); return { tick, type, value }; }
  if (type !== "disrupt") return value === undefined ? { tick, type } : { tick, type, value };
  const { minutes, ...rest } = value || {};
  const spec = { ...rest, start: tick };
  if (rest.kind !== "burst") {
    if (!(minutes > 0)) throw Error("disrupt needs minutes: how long it lasts");
    spec.end = tick + Math.round(minutes * TICKS_PER_MIN);
  }
  return { tick, type, value: spec };
}

/** Returns { job, inputs }: job is plain data naming inputs by hash; inputs is { hash: text }. */
function freeze(spec, baseDir = process.cwd()) {
  check(TRIAL_SCHEMA, spec, "trial");
  const inputs = {};
  const keep = (text) => { const h = sha(text); inputs[h] = text; return h; };
  const own = spec.orders?.file !== undefined, { file, ...orderOptions } = spec.orders || {};
  if (!own && Object.keys(orderOptions).some((k) => k !== "count" && k !== "from" && k !== "day")) throw Error("orders: columns, skuMapping, dateOrder, linesPerWave and waveWindowMin need a file");
  const day = orderOptions.day !== undefined, release = { mode: day ? "arrivals" : "asap", ...spec.release };
  if (day && (own || Object.keys(orderOptions).length > 1)) throw Error("orders: day takes a whole day of the public dataset; leave out file, from and count");
  if (release.mode === "recorded" && !own) throw Error('release "recorded" needs your own orders with a time column' + (day ? '; the dataset has the times waves were created, so a day takes "arrivals"' : ""));
  if (release.mode === "arrivals" && !own && !day) throw Error('release "arrivals" needs orders.day, or your own orders with a time column');
  if ((release.mode === "rate") !== (release.linesPerHour !== undefined)) throw Error('release "rate" needs linesPerHour, and only "rate" takes it');
  const parameters = {};
  for (const [k, v] of Object.entries(spec.parameters || {})) {
    const p = PARAMETERS[k];
    if (!p) throw Error(NOT_USED.has(k) ? `parameter ${k} is listed by the engine but read by no simulation code, so changing it would do nothing` :
      RULES.includes(k) ? `${k} belongs under rules` : `unknown parameter ${k}`);
    if (typeof v !== "number" || !(v >= p.min && v <= p.max)) throw Error(`parameter ${k} must be from ${p.min} to ${p.max} ${p.unit}`);
    parameters[k] = v;
  }
  // A block layout (lab/lib/layout.js BLOCK_KEYS) runs with pickers who walk with a tote and no reach truck.
  const block = isBlock(spec.layout), forklifts = spec.forklifts ?? (block ? 0 : 2);
  const rules = settings({ ...(block ? BLOCK_RULES : {}), ...(spec.rules || {}) });
  if (forklifts === 0 && rules.stockRule !== "enough") throw Error('forklifts 0 needs rules.stockRule "enough": otherwise nobody refills the pick faces');
  delete rules.phantomInitialRate;
  if ("autoRelease" in rules) throw Error("autoRelease is set by release.mode");
  let policy = spec.policy ?? "shipped";
  if (typeof policy === "object") {
    if (typeof policy.file !== "string" || Object.keys(policy).length !== 1) throw Error('policy takes a name or {"file": "my-policy.js"}');
    policy = { source: keep(readText(policy.file, baseDir)), file: path.basename(policy.file) };
  } else if (!Object.hasOwn(BUILT_IN, policy)) throw Error(`policy "${policy}" is unknown. Built in: ${Object.keys(BUILT_IN).join(", ")}; or {"file": "my-policy.js"}`);
  let layout = null;
  if (spec.layout) {
    layout = { ...spec.layout };
    if (layout.slotting) layout.slotting = keep(readText(layout.slotting, baseDir));
    // The file's own products in their places (lab/lib/roomFill.js): kept by hash like a slotting file, so a job stays small.
    if (Array.isArray(layout.placement)) { normalizeLayout(layout); layout.placement = keep(JSON.stringify(layout.placement)); }
    normalizeLayout(layout);
  }
  if (block) {
    const problems = blockJobProblems({ pickers: spec.pickers ?? 6, forklifts, rules });
    if (problems.length) throw Error("layout: " + problems.join("; "));
  }
  const hours = spec.hours ?? (own ? 8 : day ? 14 : 1), seed = checkSeed("seed", spec.seed ?? 1), warmupMin = spec.warmupMin ?? 0;
  if (warmupMin >= hours * 60) throw Error("warmupMin must be shorter than the run");
  const commands = (spec.commands || []).map(engineCommand).sort((a, b) => a.tick - b.tick), endTick = Math.round(hours * 60 * TICKS_PER_MIN);
  if (commands.some((c) => c.tick >= endTick)) throw Error("a command lies after the end of the run");
  return { inputs, job: {
    format: FORMAT, orders: own ? { source: "csv", file: keep(readText(file, baseDir)), ...orderOptions } : { source: "dataset", ...orderOptions },
    release, strategy: spec.strategy ?? "CLASS-BASED", pickers: spec.pickers ?? 6, packers: spec.packers ?? 4, forklifts,
    rules, parameters, policy, layout, seed, stockSeed: checkSeed("stockSeed", spec.stockSeed ?? seed), endTick, warmupTick: Math.round(warmupMin * TICKS_PER_MIN),
    stopWhenDone: spec.stopWhenDone ?? (own || day), commands, fork: null } };
}
module.exports = { freeze, engineCommand, checkSeed, readText, readTextInfo, sha, TRIAL_SCHEMA, PARAMETERS, NOT_USED, RULES, FORMAT, TICKS_PER_MIN };
