#!/usr/bin/env node
"use strict";
// Does the simulation earn its place (docs/design/two-rooms.md decision 7)? For pairs of rooms on the bundled order days:
// the count's verdict on walking (lab/lib/roomCount.js compareRooms), and the crew each room needs and when the last order
// is packed, found the way `people` finds them (lab/lib/crew.js nextTrials / decide, packers found too), on 10 seeds.
// The plan, fixed before the first run, is in two-rooms.md ("Does the simulation earn its place?"); this header repeats
// what the code does.
//
//   node scripts/room_decisions.js --count                 the count's verdicts for every pair (no simulation)
//   node scripts/room_decisions.js --run [--jobs=2]        everything, in the plan's order, until the CPU budget is spent
//   node scripts/room_decisions.js --report                the table from the results so far
//   node scripts/room_decisions.js --crew=<day>:<pickers>:<packers>   every room of a day at one crew, 10 seeds (exploratory)
//   node scripts/room_decisions.js --one=<day>:<pickers>:<packers>    one trial in the room now, timed
//   --search=<day>      people's search in every room of a day, once with each of the 10 seeds first: which crew each
//                       room names, and how many tries it took (exploratory; the answer should not hang on the first seed)
//   --out=<folder>  where the trials and results are kept (default: room-decisions/ under the system's temp folder)
//
// The 18 pairs again, as `people --room` answers them (two-rooms.md, "The 18 pairs again"; plan fixed before the run):
//   node scripts/room_decisions.js --people-count            the count's verdicts on people's day, a tote of 4 (no simulation)
//   node scripts/room_decisions.js --people [--jobs=2]       each room's crew searched as people searches (its day, its
//                                                            question, the map carried), then both rooms at the room now's crew
//   node scripts/room_decisions.js --people-report           the table
//
// Each trial is kept by its key (day, rule, room, pickers, packers, seed), so a stopped run goes on where it stopped.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OUT = path.resolve(arg("out", path.join(os.tmpdir(), "room-decisions")));
const SEEDS = Array.from({ length: 10 }, (_, i) => 11001 + i); // development seeds (CLAUDE.md), 10 pairs (decision 4)
const BUDGET_CPU_MIN = 110; // no new day is started once the trials so far have used this much CPU (all processes)
const T975 = 2.262;         // Student t, 9 degrees of freedom, two-sided 95 %

// ---------- the plan: days, rooms, pairs ----------
// In this order; a day is the unit of the budget (its four rooms are searched together, since three pairs share the room now).
const DAYS = [
  { key: "webshop sellers", file: "people/webshop.csv", day: "2026-11-03", places: { rule: "sellers" } },
  { key: "webshop scattered", file: "people/webshop.csv", day: "2026-11-03", places: { rule: "scattered", seed: 1 } },
  { key: "morning_peak", file: "people/morning_peak.csv", day: null, places: { rule: "scattered", seed: 1 } },
  { key: "long_orders", file: "people/long_orders.csv", day: null, places: { rule: "scattered", seed: 1 } },
  { key: "single_lines", file: "people/single_lines.csv", day: null, places: { rule: "scattered", seed: 1 } },
  { key: "orders", file: "orders.csv", day: null, places: { rule: "scattered", seed: 1 } },
];
// The room now: 6 aisles of 7.2 m (6 bays), 1.5 m clear.
// The room is filled: one shelf, and the fewest products a shelf (1 to 40) that hold every product of the file, so that
// the changed rooms have about as many places and differ by their shape (two-rooms.md: a room with a tenth fewer places
// wins by its places, not its shape).
function roomsFor(products) {
  const levels = 1;
  let per = 1;
  while (6 * 2 * 6 * levels * per < products) per++;
  const now = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels, productsPerShelf: per };
  const baysFor = (aisles) => { for (let b = 3; b <= 10; b++) if (aisles * 2 * b * levels * per >= products) return b; return null; };
  const b7 = baysFor(7), b4 = baysFor(4);
  return {
    now,
    pairs: [
      { key: "one aisle more", label: "one aisle more, each as short as still holds them", changed: b7 && { ...now, aisles: 7, aisleLengthM: +(b7 * 1.2).toFixed(1) } },
      { key: "wider", label: "aisles 2.0 m wide instead of 1.5", changed: { ...now, aisleWidthM: 2.0 } },
      { key: "two fewer", label: "two aisles fewer, each as long as holds them", changed: b4 && { ...now, aisles: 4, aisleLengthM: +(b4 * 1.2).toFixed(1) } },
    ],
  };
}
const roomKey = (r) => `${r.aisles}x${r.aisleLengthM}m/${r.aisleWidthM}m/${r.levels}x${r.productsPerShelf}`;

// ---------- a day and its rooms, as people builds them ----------
let libs = null;
const lib = () => libs ??= {
  rc: require("../lab/lib/roomCount"), ...require("../lab/lib/roomFill"), ...require("../lab/lib/question"),
  ...require("../lab/lib/spec"), E: require("../lab/lib/engine"), crew: require("../lab/lib/crew"),
};
function dayOf(d) {
  const { open, productsWarehouse, fillRoom, rc } = lib(), { compareRooms } = rc;
  const text = fs.readFileSync(path.join(root, "lab/samples", d.file), "utf8");
  // The count cuts a file into calendar days, people at the shop's start and cutoff (docs/design/workday.md): the day is named
  // midnight to midnight (start 00:00, cutoff 24:00), so that both see the same orders at the same times (room_metres.js).
  const q = open({ text, encoding: null }, { start: "00:00", cutoff: "24:00", ...(d.day && { day: d.day }) }, productsWarehouse(text));
  const ask = q.asks.find((a) => !d.day || a?.day === d.day) ?? q.asks[0], day = q.forDay(ask);
  const used = day.day ? day.day.used : null;
  const first = fillRoom({ aisles: 12, aisleLengthM: 12, aisleWidthM: 1.5, levels: 6, productsPerShelf: 6 }, text, { day: used, places: { rule: "scattered", seed: 1 } });
  const { now, pairs } = roomsFor(first.products.length);
  const fillNow = fillRoom(now, text, { day: used, places: d.places });
  const rooms = [{ key: roomKey(now), room: now, fill: fillNow }];
  const out = { d, q, day, text, used, products: first.products.length, now, rooms, pairs: [] };
  for (const p of pairs) {
    if (!p.changed) { out.pairs.push({ ...p, refused: "no room of whole bays holds the products" }); continue; }
    const cmp = compareRooms(now, p.changed, fillNow.day, d.places);
    // Scattered: the map drawn in the room now, carried over (each product keeps its number along the walk).
    const places = d.places.rule === "sellers" ? d.places : { rule: "given", list: Object.fromEntries(cmp.moves.map((m) => [m.product, m.to])) };
    const key = roomKey(p.changed);
    if (!rooms.some((r) => r.key === key)) rooms.push({ key, room: p.changed, fill: fillRoom(p.changed, text, { day: used, places }) });
    const share = cmp.diff.metres / cmp.now.walking.metres;
    out.pairs.push({ ...p, changedKey: key, count: { nowM: cmp.now.walking.metres, changedM: cmp.changed.walking.metres, share, verdict: share < -0.02 ? "changed" : share > 0.02 ? "now" : "same" } });
  }
  return out;
}

// ---------- trials ----------
const trialsFile = () => path.join(OUT, "trials.jsonl");
function loadTrials() {
  const m = new Map();
  if (fs.existsSync(trialsFile())) for (const line of fs.readFileSync(trialsFile(), "utf8").split("\n")) if (line) { const t = JSON.parse(line); m.set(t.key, t); }
  return m;
}
const trialKey = (dayKey, room, t) => `${dayKey}|${room}|${t.pickers}/${t.packers}|${t.seed}`;
function runTrial(D, R, t) {
  const { freeze, E, crew } = lib();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-decisions-")), name = "day.csv";
  fs.writeFileSync(path.join(tmp, name), D.day.text);
  const base = D.q.base(name, D.day, { packers: null });
  const { job, inputs } = freeze({ ...base, pickers: t.pickers, packers: t.packers, seed: t.seed, layout: R.fill.layout }, tmp);
  fs.rmSync(tmp, { recursive: true, force: true });
  const c0 = process.cpuUsage();
  let rec;
  try { rec = E.runJob(job, inputs); } catch (e) { rec = { status: "error", error: e.message.split("\n")[0] }; }
  const c = process.cpuUsage(c0);
  return { summary: crew.summarize(rec, D.day.arrivals, D.day.pairsOf), cpuSec: (c.user + c.system) / 1e6 };
}
/** people's search in one room: nextTrials until it has its answer; then decide. */
function searchRoom(D, R, trials, append, seeds = SEEDS) {
  const { crew } = lib();
  const question = { lo: 1, hi: 8, seeds, packers: null, little: null, deadline: null, deadlineImpossible: false };
  const seen = [];
  const get = (t) => {
    const key = trialKey(D.d.key, R.key, t);
    let r = trials.get(key);
    if (!r) { r = { key, ...t, ...runTrial(D, R, t) }; trials.set(key, r); append(r); }
    return r;
  };
  for (let next = crew.nextTrials(question, seen); next.length; next = crew.nextTrials(question, seen))
    for (const t of next) seen.push({ ...t, summary: get(t).summary });
  return { decision: crew.decide(question, seen), seen, get };
}

// ---------- one day: four rooms searched, then each pair at the room now's crew ----------
function runDay(D, trials, append) {
  const found = new Map();
  for (const R of D.rooms) found.set(R.key, searchRoom(D, R, trials, append));
  const nowS = found.get(D.rooms[0].key), nowCrew = nowS.decision.crew;
  const pairs = [];
  for (const p of D.pairs) {
    if (p.refused) { pairs.push({ key: p.key, refused: p.refused }); continue; }
    const chS = found.get(p.changedKey), R = D.rooms.find((r) => r.key === p.changedKey);
    // Both rooms at the crew the room now needs, the same 10 seeds (decision 5: the comparison is made at that crew).
    const at = nowCrew ? SEEDS.map((seed) => ({ seed, now: nowS.get({ pickers: nowCrew.pickers, packers: nowCrew.packers, seed }).summary, changed: chS.get({ pickers: nowCrew.pickers, packers: nowCrew.packers, seed }).summary })) : [];
    pairs.push({ key: p.key, label: p.label, count: p.count, nowCrew, changedCrew: chS.decision.crew, nowMode: nowS.decision.mode, changedMode: chS.decision.mode,
      nowLimit: nowS.decision.limit?.kind ?? null, changedLimit: chS.decision.limit?.kind ?? null, problems: [...nowS.decision.problems, ...chS.decision.problems].length, at, changedRoom: R.room });
  }
  return { day: D.d.key, file: D.d.file, products: D.products, now: D.now, orders: D.rooms[0].fill.day.orders.length, units: D.rooms[0].fill.day.units, pairs };
}

// ---------- the verdicts (two-rooms.md, the plan) ----------
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
function finishVerdict(at) {
  if (!at.length) return { verdict: "cannot tell", why: "no crew in the room now" };
  if (at.some((x) => !x.now.finished || !x.changed.finished || x.now.status !== "ok" || x.changed.status !== "ok")) return { verdict: "cannot tell", why: "a run stuck or not finished", unfinished: at.filter((x) => !x.now.finished || !x.changed.finished).length };
  const d = at.map((x) => x.changed.packedAt - x.now.packedAt), m = mean(d);
  const sd = Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1)), half = T975 * sd / Math.sqrt(d.length);
  const margin = Math.max(5, 0.02 * mean(at.map((x) => x.now.packedAt)));
  const lo = m - half, hi = m + half;
  const verdict = (lo > 0 || hi < 0) && Math.abs(m) > margin ? (m < 0 ? "earlier" : "later") : (lo >= -margin && hi <= margin ? "no difference" : "cannot tell");
  return { verdict, meanMin: m, lo, hi, margin };
}
const people = (c) => (c ? c.pickers + c.packers : null);
function simDecision(p) {
  const f = finishVerdict(p.at), a = people(p.nowCrew), b = people(p.changedCrew);
  let decision;
  if (a === null || b === null) decision = "cannot tell";
  else if (b < a) decision = "changed";
  else if (b > a) decision = "now";
  else decision = f.verdict === "earlier" ? "changed" : f.verdict === "later" ? "now" : f.verdict === "no difference" ? "same" : "cannot tell";
  return { decision, crew: a === null || b === null ? null : b - a, finish: f };
}
function category(count, sim) {
  if (sim.decision === "cannot tell") return "the simulation cannot tell";
  if (count === sim.decision) return "agrees";
  if (count === "same") return "adds a decision";
  if (sim.decision === "same") return "the count names a winner, the simulation none";
  return "contradicts";
}

// ---------- the 18 pairs as people --room answers them ----------
// The same days, rooms, pairs, seeds, margins and classes; what differs is the day and the search. Each room is opened as a
// visitor gives it to people (the room as text, products=scattered where the plan has scattered), so the day is people's: the
// shop's start and cutoff, a tote of 4, the file's own products, and people's question (its "little", the day that climbs
// when every order is there at the start). The search is people's own loop (crew.js nextTrials / decide) run here, because
// people draws a new scattered map in every room it is given, while the plan carries the room now's map over: the changed
// room's layout is filled from the room now's map carried (compareRooms' moves, a given list), as dayOf does. The crew is the
// one the answer names first (decision.shown pickers, decision.packers). The count's verdict is compareRooms on people's day.
const roomText = (r, places) => `aisles=${r.aisles} length=${r.aisleLengthM} width=${r.aisleWidthM} shelves=${r.levels} per-shelf=${r.productsPerShelf}${places.rule === "scattered" ? " products=scattered" : ""}`;
function peopleDay(d) {
  const { open, fillRoom, rc } = lib(), D = dayOf(d), text = fs.readFileSync(path.join(root, "lab/samples", d.file), "utf8");
  const opened = (room) => {
    const q = open({ text, encoding: null }, { room: roomText(room, d.places), ...(d.day && { day: d.day }) }, null);
    const ask = q.asks.find((a) => !d.day || a?.day === d.day) ?? q.asks[0], day = q.forDay(ask);
    return { q, ask, day, opts: { day: day.day?.used ?? null, read: {}, start: q.start, cutoff: q.cutoff, toteUnits: day.room.data.carry } };
  };
  const now = opened(D.now), places = { rule: now.day.room.data.places.rule === "scattered" ? "scattered" : "sellers", seed: 1 };
  // The replication is checked: the room now filled here is the layout people runs.
  const fillNow = fillRoom({ ...D.now }, text, { ...now.opts, places });
  if (JSON.stringify(fillNow.layout) !== JSON.stringify(now.day.room.layout)) throw Error(`${d.key}: the room now is not filled as people fills it`);
  const rooms = [{ key: roomKey(D.now), room: D.now, layout: now.day.room.layout }], pairs = [];
  for (const p of D.pairs) {
    if (!p.changed) { pairs.push({ key: p.key, refused: p.refused }); continue; }
    const cmp = rc.compareRooms(D.now, p.changed, fillNow.day, places);
    const carried = places.rule === "sellers" ? places : { rule: "given", list: Object.fromEntries(cmp.moves.map((m) => [m.product, m.to])) };
    const ch = opened(p.changed), layout = fillRoom({ ...p.changed }, text, { ...ch.opts, places: carried }).layout;
    if (places.rule === "sellers" && JSON.stringify(layout) !== JSON.stringify(ch.day.room.layout)) throw Error(`${d.key} | ${p.key}: not filled as people fills it`);
    const key = roomKey(p.changed);
    if (!rooms.some((r) => r.key === key)) rooms.push({ key, room: p.changed, layout });
    const share = cmp.diff.metres / cmp.now.walking.metres;
    pairs.push({ key: p.key, label: p.label, changed: p.changed, changedKey: key,
      count: { nowM: cmp.now.walking.metres, changedM: cmp.changed.walking.metres, share, verdict: share < -0.02 ? "changed" : share > 0.02 ? "now" : "same", planned: p.count } });
  }
  return { D, now, places, rooms, pairs };
}
const peopleTrialKey = (dayKey, room, t) => `people|${dayKey}|${room}|${t.pickers}/${t.packers}|${t.seed}`;
function peopleSearch(P, R, trials, append) {
  const { freeze, E, crew } = lib(), { q, day } = P.now;
  const deadline = q.deadlineOf(day, "first order");
  const question = { lo: 1, hi: 8, seeds: SEEDS, packers: null, little: null, deadline, deadlineImpossible: deadline !== null && deadline <= day.lastArrival, climb: deadline === null && day.lastArrival <= 0 };
  const run = (t) => {
    const key = peopleTrialKey(P.D.d.key, R.key, t);
    let r = trials.get(key);
    if (r) return r;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-decisions-")), name = "day.csv";
    fs.writeFileSync(path.join(tmp, name), day.text);
    const { job, inputs } = freeze({ ...q.base(name, day, { packers: null }), pickers: t.pickers, packers: t.packers, seed: t.seed, layout: R.layout }, tmp);
    fs.rmSync(tmp, { recursive: true, force: true });
    const c0 = process.cpuUsage();
    let rec;
    try { rec = E.runJob(job, inputs); } catch (e) { rec = { status: "error", error: e.message.split("\n")[0] }; }
    const c = process.cpuUsage(c0);
    r = { key, pickers: t.pickers, packers: t.packers, seed: t.seed, summary: crew.summarize(rec, day.arrivals, day.pairsOf), cpuSec: (c.user + c.system) / 1e6 };
    trials.set(key, r); append(r);
    return r;
  };
  const seen = [];
  for (let next = crew.nextTrials(question, seen); next.length; next = crew.nextTrials(question, seen)) for (const t of next) seen.push({ ...t, summary: run(t).summary });
  const d = crew.decide(question, seen);
  return { decision: d, crew: d.shown === null || d.packers === null ? null : { pickers: d.shown, packers: d.packers }, mode: d.mode ?? null, limit: d.limit?.kind ?? null, tries: seen.length, run };
}
function peopleShard(i, n) {
  const file = path.join(OUT, `people-trials-${i}.jsonl`), trials = new Map();
  for (const f of fs.readdirSync(OUT).filter((f) => /^people-trials.*\.jsonl$/.test(f))) for (const l of fs.readFileSync(path.join(OUT, f), "utf8").split("\n")) if (l) { const t = JSON.parse(l); trials.set(t.key, t); }
  const append = (r) => fs.appendFileSync(file, JSON.stringify(r) + "\n");
  for (let k = i; k < DAYS.length; k += n) {
    const P = peopleDay(DAYS[k]), found = new Map();
    for (const R of P.rooms) found.set(R.key, peopleSearch(P, R, trials, append));
    const nowS = found.get(P.rooms[0].key), c = nowS.crew, pairs = [];
    for (const p of P.pairs) {
      if (p.refused) { pairs.push(p); continue; }
      const chS = found.get(p.changedKey);
      const at = c ? SEEDS.map((seed) => ({ seed, now: nowS.run({ ...c, seed }).summary, changed: chS.run({ ...c, seed }).summary })) : [];
      pairs.push({ key: p.key, label: p.label, count: p.count, changedRoom: p.changed, nowCrew: c, changedCrew: chS.crew, nowMode: nowS.mode, changedMode: chS.mode, nowLimit: nowS.limit, changedLimit: chS.limit, tries: [nowS.tries, chS.tries], at });
    }
    fs.appendFileSync(path.join(OUT, "people.jsonl"), JSON.stringify({ day: DAYS[k].key, file: DAYS[k].file, places: P.places.rule, products: P.D.products, now: P.D.now, climb: P.now.day.lastArrival <= 0, pairs }) + "\n");
    console.log(`${DAYS[k].key} done`);
  }
}

// ---------- main ----------
fs.mkdirSync(OUT, { recursive: true });
if (arg("people-shard") !== undefined) {
  const [i, n] = arg("people-shard").split("/").map(Number);
  peopleShard(i, n);
} else if (process.argv.includes("--people-count")) {
  for (const d of DAYS) {
    const P = peopleDay(d), m = P.pairs.find((p) => p.count)?.count.nowM;
    console.log(`${d.key}: room now ${roomKey(P.D.now)}, ${P.places.rule}, ${m?.toFixed(0)} m`);
    for (const p of P.pairs) console.log(p.refused ? `  ${p.key}: refused (${p.refused})` : `  ${p.key} (${roomKey(p.changed)}): ${(100 * p.count.share).toFixed(1)} % ${p.count.verdict} (planned on the calendar day: ${(100 * p.count.planned.share).toFixed(1)} % ${p.count.planned.verdict})`);
  }
} else if (process.argv.includes("--people")) {
  const jobs = Math.min(2, Number(arg("jobs", 2)));
  fs.rmSync(path.join(OUT, "people.jsonl"), { force: true }); // the days again; the trials kept are reused
  for (let i = 0; i < jobs; i++) spawn(process.execPath, [__filename, `--people-shard=${i}/${jobs}`, `--out=${OUT}`], { stdio: "inherit" });
} else if (process.argv.includes("--people-report")) {
  const days = fs.readFileSync(path.join(OUT, "people.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)), tally = new Map();
  const crewS = (c) => (c ? `${c.pickers}+${c.packers}` : "-");
  for (const d of DAYS) {
    const r = days.find((x) => x.day === d.key);
    if (!r) { console.log(`${d.key}: not reached`); continue; }
    for (const p of r.pairs) {
      if (p.refused) { console.log(`${d.key} | ${p.key} | refused: ${p.refused}`); continue; }
      const s = simDecision(p), cat = category(p.count.verdict, s), f = s.finish;
      tally.set(cat, (tally.get(cat) ?? 0) + 1);
      console.log(`| ${d.key} | ${p.key} | ${(100 * p.count.share).toFixed(1)} % ${p.count.verdict} | ${crewS(p.nowCrew)} -> ${crewS(p.changedCrew)} | ${f.meanMin === undefined ? f.why : `${f.meanMin >= 0 ? "+" : ""}${f.meanMin.toFixed(1)} min [${f.lo.toFixed(1)}, ${f.hi.toFixed(1)}], margin ${f.margin.toFixed(1)}`} | ${s.decision} | ${cat} |`);
    }
  }
  console.log([...tally].map(([k, n]) => `${k}: ${n}`).join("; "));
} else if (process.argv.includes("--count")) {
  for (const d of DAYS) {
    const D = dayOf(d);
    console.log(`${d.key}: ${D.products} products, ${D.rooms[0].fill.day.orders.length} orders, ${D.rooms[0].fill.day.units} units; room now ${roomKey(D.now)}`);
    for (const p of D.pairs) console.log(p.refused ? `  ${p.key}: refused (${p.refused})` : `  ${p.key} (${roomKey(p.changed)}): ${p.count.nowM.toFixed(0)} -> ${p.count.changedM.toFixed(0)} m, ${(100 * p.count.share).toFixed(1)} %: ${p.count.verdict}`);
  }
} else if (arg("crew") !== undefined) { // --crew=<day index>:<pickers>:<packers>: every room of the day at that crew, 10 seeds (exploratory)
  const [k, p, n] = arg("crew").split(":").map(Number), D = dayOf(DAYS[k]);
  for (const R of D.rooms) { const xs = SEEDS.map((seed) => runTrial(D, R, { pickers: p, packers: n, seed }).summary); console.log(`${DAYS[k].key} ${R.key} ${p}+${n}: ${xs.map((x) => x.finished ? x.packedAt.toFixed(1) : "unfinished").join(" ")}; mean ${mean(xs.map((x) => x.packedAt ?? NaN)).toFixed(1)}`); }
} else if (arg("one") !== undefined) { // --one=<day index>:<pickers>:<packers>: one trial in the room now, timed
  const [k, p, n] = arg("one").split(":").map(Number), D = dayOf(DAYS[k]), r = runTrial(D, D.rooms[0], { pickers: p, packers: n, seed: SEEDS[0] });
  console.log(JSON.stringify({ day: DAYS[k].key, cpuSec: r.cpuSec, packedAt: r.summary.packedAt, finished: r.summary.finished, status: r.summary.status }));
} else if (arg("shard") !== undefined) {
  const [i, n] = arg("shard").split("/").map(Number), trials = loadTrials(), file = path.join(OUT, `trials-${i}.jsonl`);
  const append = (r) => fs.appendFileSync(file, JSON.stringify(r) + "\n");
  const cpuSoFar = () => { let s = 0; for (const f of fs.readdirSync(OUT).filter((f) => /^trials.*\.jsonl$/.test(f))) for (const l of fs.readFileSync(path.join(OUT, f), "utf8").split("\n")) if (l) s += JSON.parse(l).cpuSec; return s / 60; };
  for (let k = i; k < DAYS.length; k += n) {
    if (cpuSoFar() > BUDGET_CPU_MIN) { fs.appendFileSync(path.join(OUT, "days.jsonl"), JSON.stringify({ day: DAYS[k].key, notRun: `the budget of ${BUDGET_CPU_MIN} CPU minutes was spent` }) + "\n"); continue; }
    const D = dayOf(DAYS[k]), r = runDay(D, trials, append);
    fs.appendFileSync(path.join(OUT, "days.jsonl"), JSON.stringify(r) + "\n");
    console.log(`${DAYS[k].key} done (${cpuSoFar().toFixed(1)} CPU min so far)`);
  }
} else if (arg("search") !== undefined) { // --search=<day index>: the crew each room names, with each seed first in turn
  const k = Number(arg("search")), D = dayOf(DAYS[k]), trials = loadTrials(), file = path.join(OUT, "trials-search.jsonl");
  if (fs.existsSync(file)) for (const l of fs.readFileSync(file, "utf8").split("\n")) if (l) { const t = JSON.parse(l); trials.set(t.key, t); }
  const append = (r) => fs.appendFileSync(file, JSON.stringify(r) + "\n"), names = new Map();
  for (const R of D.rooms) for (let first = 0; first < SEEDS.length; first++) {
    const seeds = [...SEEDS.slice(first), ...SEEDS.slice(0, first)], s = searchRoom(D, R, trials, append, seeds), d = s.decision;
    const crewS = d.crew ? `${d.crew.pickers}+${d.crew.packers}` : d.mode, key = `${R.key} ${crewS}`;
    names.set(key, (names.get(key) ?? 0) + 1);
    console.log(JSON.stringify({ day: DAYS[k].key, room: R.key, first: seeds[0], crew: crewS, packed: d.crew ? Math.round(d.crew.packed.mean * 10) / 10 : null,
      together: d.together ? `${d.together.pickers}+${d.together.packers}` : null, tries: s.seen.length }));
  }
  for (const [key, n] of names) console.log(`${key}: ${n} of ${SEEDS.length}`);
} else if (process.argv.includes("--run")) {
  const jobs = Math.min(2, Number(arg("jobs", 2)));
  // Merge the shards' trial files into one before starting, so each shard sees every trial kept so far.
  const all = loadTrials();
  for (const f of fs.readdirSync(OUT).filter((f) => /^trials-\d+\.jsonl$/.test(f))) { for (const l of fs.readFileSync(path.join(OUT, f), "utf8").split("\n")) if (l) { const t = JSON.parse(l); all.set(t.key, t); } fs.rmSync(path.join(OUT, f)); }
  fs.writeFileSync(trialsFile(), [...all.values()].map((t) => JSON.stringify(t)).join("\n") + (all.size ? "\n" : ""));
  fs.rmSync(path.join(OUT, "days.jsonl"), { force: true });
  for (let i = 0; i < jobs; i++) spawn(process.execPath, [__filename, `--shard=${i}/${jobs}`, `--out=${OUT}`], { stdio: "inherit" });
} else if (process.argv.includes("--report")) {
  const days = fs.readFileSync(path.join(OUT, "days.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const tally = new Map();
  for (const d of DAYS) {
    const r = days.find((x) => x.day === d.key);
    if (!r) { console.log(`${d.key}: not reached`); continue; }
    if (r.notRun) { console.log(`${d.key}: not run (${r.notRun})`); continue; }
    for (const p of r.pairs) {
      if (p.refused) { console.log(`${d.key} | ${p.key} | refused: ${p.refused}`); continue; }
      const s = simDecision(p), cat = category(p.count.verdict, s), f = s.finish;
      tally.set(cat, (tally.get(cat) ?? 0) + 1);
      const crewS = (c) => (c ? `${c.pickers}+${c.packers}` : "-");
      console.log(`${d.key} | ${p.key} | count ${(100 * p.count.share).toFixed(1)} % ${p.count.verdict} | crew ${crewS(p.nowCrew)} -> ${crewS(p.changedCrew)} (${p.nowLimit}/${p.changedLimit}) | at ${crewS(p.nowCrew)}: ${f.meanMin === undefined ? f.why : `${f.meanMin.toFixed(1)} min [${f.lo.toFixed(1)}, ${f.hi.toFixed(1)}], margin ${f.margin.toFixed(1)}`} ${f.verdict} | sim ${s.decision} | ${cat}`);
    }
  }
  console.log([...tally].map(([k, n]) => `${k}: ${n}`).join("; "));
  let cpu = 0; for (const l of fs.readFileSync(trialsFile(), "utf8").split("\n").concat(...fs.readdirSync(OUT).filter((f) => /^trials-\d+\.jsonl$/.test(f)).map((f) => fs.readFileSync(path.join(OUT, f), "utf8").split("\n")))) if (l) cpu += JSON.parse(l).cpuSec;
  console.log(`${(cpu / 60).toFixed(1)} CPU min in trials`);
} else {
  console.error("usage: --count | --run [--jobs=2] | --report [--out=<folder>]");
  process.exit(2);
}
