"use strict";
// Wrong answers caught without knowing the right one: an order file is changed in a way whose consequence is known, the
// people answer is asked again, and every relation that breaks is reported with the smallest file that still shows it.
// docs/design/relations.md says which relations are kept, which were thrown out and why.
//
//   node lab/test/relations.js [--quick] [--only name,name] [--jobs 2] [file ...]
// Without files: the made-up files (always) and, unless --quick, the repository's samples and the example. Trials are
// kept by the lab's own cache (WAREHOUSE_LAB_OUT, default lab/out), so a second run only reads. Exit 1 when a relation
// breaks that is not listed as known in KNOWN below.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { parse, write } = require("../lib/csv");

const argv = process.argv.slice(2), flag = (n) => argv.includes("--" + n), opt = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : null; };
const QUICK = flag("quick"), ONLY = opt("only")?.split(",") ?? null, JOBS = Number(opt("jobs") ?? process.env.LAB_TEST_JOBS ?? 2);
const files = argv.filter((a, i) => !a.startsWith("--") && !["--only", "--jobs"].includes(argv[i - 1]));
const lab = path.join(__dirname, ".."), root = path.join(lab, "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "relations-"));
const { call } = require("../lib/tools");
const ctx = { baseDir: work, jobs: JOBS };
const SEEDS = [1, 2, 3]; // the why answer needs three
// The quick form searches crews of 1 to 3 only (base and changed file alike, so the relations still compare like with like).
const LIMIT = QUICK ? { maxPickers: 3 } : {};

// ------------------------------------------------------------------ a table and its columns
function load(file) {
  const bytes = fs.readFileSync(file), text = bytes.toString("utf8"), t = parse(text);
  return { name: path.basename(file, path.extname(file)), header: t.header, rows: t.rows.map((r) => r.cells), source: file };
}
const toText = (t) => write(t.header, t.rows);
function save(t, tag, ext = ".csv", data = null) {
  const name = `${t.name}${tag ? "_" + tag : ""}${ext}`;
  fs.writeFileSync(path.join(work, name), data ?? toText(t));
  return name;
}
async function columns(t) {
  const r = await call("check_orders", { orders: { file: save(t, "check") } }, ctx);
  if (!r.ok) throw Error(`${t.name}: ${r.errors.join("; ")}`);
  const at = (k) => (r.columns[k] === undefined ? -1 : t.header.indexOf(r.columns[k]));
  return { order: at("order"), sku: at("sku"), size: at("size"), qty: at("qty"), time: at("time"), mapped: Boolean(r.mapping), spanMin: r.summary.spanMin, days: at("time") < 0 ? 1 : new Set(t.rows.map((x) => TIME.exec(x[at("time")])?.slice(1, 4).join("-")).filter(Boolean)).size, summary: r.summary, w0: r.waves[0]?.atMin ?? 0 };
}
const clone = (t, rows = t.rows.map((r) => r.slice()), header = t.header.slice()) => ({ ...t, header, rows });

// Clock times as the files write them: date, time, optional seconds and zone, with a space or a T.
const TIME = /^(\d{4})-(\d{2})-(\d{2})([ T])(\d{1,2}):(\d{2})(:\d{2})?(.*)$/;
function shiftTime(s, min) {
  const m = TIME.exec(s);
  if (!m) return s;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6] + min));
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}${m[4]}${p(d.getUTCHours())}:${p(d.getUTCMinutes())}${m[7] ?? ""}${m[8]}`;
}
const minuteOf = (s) => { const m = TIME.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6]) / 60000 : null; };
const orderIds = (t, c) => [...new Set(t.rows.map((r) => r[c.order]))];
const qtyOf = (r, c) => (c.qty >= 0 ? Number(r[c.qty]) || 1 : 1);

// ------------------------------------------------------------------ asking
async function people(t, extra = {}, tag = "") {
  const file = save(t, tag || "p");
  try { return await call("people", { file, seeds: SEEDS, ...LIMIT, ...extra }, ctx); } catch (e) { return { error: String(e.message).split("\n")[0] }; }
}
async function trialFinish(id) { const r = await call("history", { trial: id }, ctx); return { finish: r.metrics?.finishedAtMin ?? null, metres: r.metrics?.plannedMetresPerLine ?? null, status: r.status }; }
// Per crew (pickers and packers: a climb tries one picker count with several packer counts) and seed: each try's finish.
async function finishes(ans) {
  const out = new Map();
  for (const t of ans.trials || []) if (t.id) out.set(`${t.pickers}/${t.packers}/${t.seed}`, { pickers: t.pickers, packers: t.packers ?? 4, seed: t.seed, ...(await trialFinish(t.id)) });
  return out;
}
// Rows by crew, "pickers/packers" (a climb's rungs can share a picker count); rowAt: crew k at the answer's own packers.
const rowsOf = (a) => new Map((a.decision?.rows || []).filter((r) => r.packed).map((r) => [`${r.pickers}/${r.packers}`, r]));
const rowAt = (a, k) => { const rs = (a.decision?.rows || []).filter((r) => r.packed && r.pickers === k); return rs.find((r) => r.packers === a.decision.packers) ?? rs[0]; };
const same = (a, b) => JSON.stringify([a.decision?.mode, a.decision?.recommended, [...rowsOf(a)].map(([k, r]) => [k, r.packed, r.picked])]) ===
  JSON.stringify([b.decision?.mode, b.decision?.recommended, [...rowsOf(b)].map(([k, r]) => [k, r.packed, r.picked])]);
// Not promised exactly: the order of rows decides which pairs share a trip (a wave and a trip are filled in file order,
// ties of one minute in file order too). Then: the same crew, and every finish within the larger spread of the two.
const close = (a, b) => a.decision?.recommended === b.decision?.recommended &&
  [...rowsOf(a)].every(([k, r]) => { const x = rowsOf(b).get(k); return !x || Math.abs(x.packed.mean - r.packed.mean) <= Math.max(1, r.packed.max - r.packed.min, x.packed.max - x.packed.min); });
// closeCall: the answer itself says the crew is a close call (crew.js closeCallOf); a flip it announces is not a fault.
const closeOf = (a) => (a.decision?.closeCall ? `, close call ${JSON.stringify(a.decision.closeCall)}` : "");
// A day whose orders are all there at the start and that has no deadline is a climb: no crew is "enough", the answer
// names crews and asks (crew.js climbOf), and "recommended" is the first named. Its crew is not comparable with a knee's.
const otherMode = (a, b) => !a.error && !b.error && a.decision?.mode !== b.decision?.mode && (a.decision?.mode === "climb" || b.decision?.mode === "climb");
const NA = (a, b) => ({ ok: true, na: true, detail: `not comparable: ${brief(b)} -> ${brief(a)}`, worst: 0 });
const brief = (a) => (a.error ? `error: ${a.error}` : `${a.decision.recommended ?? "-"} pickers (${a.decision.mode}${closeOf(a)}), ${[...rowsOf(a)].map(([k, r]) => `${k}:${r.packed.mean}`).join(" ")}`);

// ------------------------------------------------------------------ the relations
// Each: applies(c) -> bool; check(t, c, base) -> { ok, detail, worst } where base is the people answer on t.
const R = [];
const rel = (name, group, applies, check, note) => R.push({ name, group, applies, check, note });

// Same day, same answer (exactly).
const identity = (name, transform, applies = () => true, compare = same, note = "", naIf = () => false) =>
  rel(name, "same answer", applies, async (t, c, base) => {
    if (naIf(base)) return { ok: true, na: true, detail: "not comparable", worst: 0 };
    const changed = await transform(t, c);
    const a = changed.answer ?? (await people(changed.table, changed.extra || {}, name));
    const ok = !a.error && compare(base, a, changed);
    return { ok, detail: ok ? "" : `${brief(base)} -> ${brief(a)}`, worst: ok ? 0 : 1 };
  }, note);
identity("orders renamed", (t, c) => { const ids = new Map(orderIds(t, c).map((id, i) => [id, `R${String(i + 1).padStart(5, "0")}`])); return { table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.order]: ids.get(r[c.order]) }))) }; });
identity("orders renamed, reverse sort", (t, c) => { const all = orderIds(t, c), ids = new Map(all.map((id, i) => [id, `Q${String(all.length - i).padStart(5, "0")}`])); return { table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.order]: ids.get(r[c.order]) }))) }; });
identity("SKUs renamed (by demand)", (t, c) => { const s = [...new Set(t.rows.map((r) => r[c.sku]))], ids = new Map(s.map((k, i) => [k, `X${(i * 7919) % 100003}`])); return { table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.sku]: ids.get(r[c.sku]) }))) }; }, (c) => c.mapped);
identity("another date", (t, c) => ({ table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.time]: shiftTime(r[c.time], 7 * 1440) }))) }), (c) => c.time >= 0);
identity("columns in another place", (t) => { const ix = t.header.map((_, i) => i).reverse(); return { table: clone(t, t.rows.map((r) => ix.map((i) => r[i])), ix.map((i) => t.header[i])) }; });
identity("rows of an order reversed (within the spread)", (t, c) => {
  const by = new Map(); for (const r of t.rows) { if (!by.has(r[c.order])) by.set(r[c.order], []); by.get(r[c.order]).push(r); }
  // The first row stays first: a Shopify export gives the time only on an order's first row.
  return { table: clone(t, [...by.values()].flatMap((rs) => [rs[0], ...rs.slice(1).reverse()]).map((r) => r.slice())) };
}, () => true, close, "within the spread, not exactly; the first row of an order stays first");
identity("orders of one minute reversed (within the spread)", (t, c) => {
  // Orders keep their rows together; the orders that share a clock minute come in the opposite order.
  const by = new Map(); for (const r of t.rows) { if (!by.has(r[c.order])) by.set(r[c.order], []); by.get(r[c.order]).push(r); }
  const groups = []; for (const rs of by.values()) { const m = c.time >= 0 ? minuteOf(rs[0][c.time]) : 0, g = groups.at(-1); if (g && g.m === m) g.orders.push(rs); else groups.push({ m, orders: [rs] }); }
  return { table: clone(t, groups.flatMap((g) => g.orders.reverse().flat()).map((r) => r.slice())) };
}, (c) => c.time >= 0, close, "within the spread, not exactly");
identity("Korean header, UTF-8 and CP949", async (t, c) => {
  const names = { order: "주문번호", sku: "상품코드", qty: "수량", time: "주문일시" }, header = t.header.slice();
  for (const [k, v] of Object.entries(names)) if (c[k] >= 0) header[c[k]] = v;
  const kt = clone(t, undefined, header), utf = await people(kt, {}, "ko8");
  const cp = encodeCp949(toText(kt)), file = save(kt, "ko949", ".csv", cp);
  const a = await call("people", { file, seeds: SEEDS, ...LIMIT }, ctx).catch((e) => ({ error: e.message }));
  return { answer: same(utf, a) ? utf : a };
}, (c) => c.size < 0);
identity("the same file as xlsx", async (t) => {
  const file = save(t, "x", ".xlsx", workbookOf(t));
  return { answer: await call("people", { file, seeds: SEEDS, ...LIMIT }, ctx).catch((e) => ({ error: e.message })) };
});
// The clock an hour later: every clock time an hour later, the times after the start the same.
identity("clock an hour later", (t, c) => ({ table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.time]: shiftTime(r[c.time], 60) }))) }), (c) => c.time >= 0,
  (a, b) => same(a, b) && shiftTime("2000-01-01 " + a.decision.originClock, 60).slice(11) === b.decision.originClock.padStart(5, "0"),
  // A file of orders round the clock gets an assumed working day (start and cutoff 08:00, docs/design/workday.md): an
  // hour later moves orders across the cutoff into another day, so the answer may change, rightly.
  "", (base) => (base.ask || []).some((x) => x.assumed));

// More work never needs fewer people, and never finishes much earlier on a crew both answers tried.
const tolerance = (r) => Math.max(1, r.packed.max - r.packed.min);
// crewOnly: only "never fewer people". Bigger items come as more, smaller trips, which several pickers share better, so a
// finish may become earlier with them; that half of the relation is not true for item size (docs/design/relations.md).
function more(name, transform, applies, note, crewOnly = false) {
  rel(name, "more work", applies, async (t, c, base) => {
    const ch = await transform(t, c), a = await people(ch.table ?? t, ch.extra ?? {}, ch.tag ?? name.replace(/\W+/g, "_")), b = ch.base ?? base;
    if (a.error || b.error) return { ok: false, detail: a.error || b.error, worst: 1 };
    if (otherMode(a, b)) return NA(a, b);
    const fewer = (a.decision.recommended ?? 9) < (b.decision.recommended ?? 9);
    let worst = 0, at = null;
    // The spread of either answer: both carry the noise of their own tries.
    for (const [k, r] of rowsOf(b)) { const x = rowsOf(a).get(k); if (!x) continue; const d = r.packed.mean - x.packed.mean - Math.max(tolerance(r), tolerance(x)); if (d > worst) [worst, at] = [d, k]; }
    if (crewOnly) worst = 0;
    const ok = !fewer && worst <= 0;
    return { ok, detail: ok ? "" : `${brief(b)} -> ${brief(a)}${at ? `; ${at} pickers finish ${worst.toFixed(1)} min earlier than the spread allows` : ""}`, worst: fewer ? Infinity : worst };
  }, note);
}
const dup = (t, c, keep) => { const ids = new Set(orderIds(t, c).filter(keep)), extra = t.rows.filter((r) => ids.has(r[c.order])).map((r) => Object.assign(r.slice(), { [c.order]: "D-" + r[c.order] })); return clone(t, [...t.rows.map((r) => r.slice()), ...extra]); };
more("busy half doubled", (t, c) => {
  if (c.time < 0) return { table: dup(t, c, (_, i) => i % 2 === 0) };
  const m = t.rows.map((r) => minuteOf(r[c.time])), mt = m.filter((x) => x !== null), mid = (Math.min(...mt) + Math.max(...mt)) / 2, early = mt.filter((x) => x <= mid).length;
  const firstOf = new Map(); t.rows.forEach((r, i) => { if (!firstOf.has(r[c.order])) firstOf.set(r[c.order], m[i]); });
  return { table: dup(t, c, (id) => (early * 2 >= mt.length ? firstOf.get(id) <= mid : firstOf.get(id) > mid)) };
}, () => true);
more("one more order", (t, c) => { const ids = orderIds(t, c); return { table: dup(t, c, (id) => id === ids.at(-1)) }; }, () => true);
more("quantities doubled", (t, c) => {
  if (c.qty >= 0) return { table: clone(t, t.rows.map((r) => Object.assign(r.slice(), { [c.qty]: String(qtyOf(r, c) * 2) }))) };
  return { table: clone(t, t.rows.map((r) => [...r, "2"]), [...t.header, "qty"]) };
}, () => true);
more("item size 6 -> 1 a shoe box", async (t) => ({ base: await people(t, { perShoeBox: 6 }, "ps6"), extra: {}, tag: "p" }), () => true, "crew only", true);
more("item size 1 -> 0.5 a shoe box", async () => ({ extra: { perShoeBox: 0.5 }, tag: "ps05" }), () => true, "crew only", true);

// More people never finish much later, try by try on the same seed.
rel("more pickers never much later", "more people", () => true, async (t, c, base) => {
  const f = await finishes(base);
  let worst = 0, at = null;
  for (const x of f.values()) {
    if (x.finish === null || x.status !== "ok") continue;
    for (const y of f.values()) {
      if (y.seed !== x.seed || y.packers !== x.packers || y.pickers <= x.pickers || y.finish === null || y.status !== "ok") continue;
      const d = y.finish - x.finish - Math.max(5, 0.05 * x.finish);
      if (d > worst) [worst, at] = [d, `${y.pickers} pickers ${y.finish} min against ${x.pickers} pickers ${x.finish} min (${x.packers} packers), try ${x.seed}`];
    }
  }
  return { ok: worst <= 0, detail: at ?? "", worst };
}, "allowance 5 min or 5 % of the smaller crew's finish");

// Bounds by pencil. Lower: nobody picks faster than the fastest visit, and nothing is picked before it arrives or before
// the first trip; a "plain" estimate from the model's mean times, walking from the trial's own planned metres.
const VISIT_MIN = (3 + 0.82 * 4 + 2) / 1.2, UNIT_MIN = 0.9 / 1.2; // s: search, touch, scan at their floors, the fastest picker
const VISIT_MEAN = (3 + 6.2 + 15) / 3 + 4 * (0.82 + 1 + 1.22) / 3 + (2 + 3 + 4) / 3 + 0.095 * 55, SETUP_MEAN = (60 + 110 + 150) / 3, BREAK_SHARE = 1 - 900 / 7200;
function workOf(t, c) {
  // Per order: arrival minute on the engine's clock (minute 0 = the first wave going out, c.w0 after the first order;
  // an order before it counts as there at 0), visits, units.
  // A row without a time (a Shopify export gives it only on an order's first row) takes its order's time.
  const timed = c.time >= 0 ? t.rows.map((r) => minuteOf(r[c.time])).filter((m) => m !== null) : [];
  const m0 = timed.length ? Math.min(...timed) + c.w0 : 0, orders = new Map(), atOf = (r) => { const m = c.time >= 0 ? minuteOf(r[c.time]) : null; return m === null ? 0 : m - m0; };
  for (const r of t.rows) {
    const o = orders.get(r[c.order]) || { at: atOf(r), visits: 0, units: 0, lines: 0 };
    o.at = Math.max(o.at, atOf(r)); o.visits++; o.units += qtyOf(r, c); o.lines++;
    orders.set(r[c.order], o);
  }
  for (const o of orders.values()) o.at = Math.max(0, o.at);
  return [...orders.values()].sort((a, b) => a.at - b.at);
}
// Fluid bound: for every arrival time a, the work arriving at a or later cannot finish before a + work / servers.
function fluid(orders, sec, servers) {
  let best = 0, rest = orders.reduce((n, o) => n + sec(o), 0);
  for (const o of orders) { best = Math.max(best, o.at + rest / servers / 60); rest -= sec(o); }
  return best;
}
const packMin = (o) => (o.lines <= 3 ? 45 : 40 + 4.5 * o.units), packMean = (o) => (o.lines <= 3 ? (45 + 65 + 90) / 3 : (40 + 58 + 82) / 3 + 4.5 * o.units);
function pencil(orders, pickers, packers, metres) {
  const last = orders.at(-1), pickMin = (o) => o.visits * VISIT_MIN + (o.units - o.visits) * UNIT_MIN;
  const lower = Math.max(fluid(orders, pickMin, pickers), fluid(orders, packMin, packers), last.at + (pickMin(last) + packMin(last)) / 60);
  const walk = (o) => (metres ?? 15) * o.units / 1.02, pickMean = (o) => o.visits * VISIT_MEAN + (o.units - o.visits) * 0.9 + walk(o) + SETUP_MEAN * o.units / 24;
  const plain = Math.max(fluid(orders, pickMean, pickers * BREAK_SHARE) + packMean(last) / 60, fluid(orders, packMean, packers), last.at + (pickMean(last) + packMean(last)) / 60);
  return { lower, plain };
}
rel("no answer beats the work itself", "bounds", (c) => c.spanMin < 1440 && c.days === 1, async (t, c, base) => {
  const orders = workOf(t, c), f = await finishes(base);
  let worst = 0, at = "";
  for (const x of f.values()) {
    if (x.finish === null) continue;
    const { lower } = pencil(orders, x.pickers, x.packers, x.metres);
    const d = lower - x.finish;
    if (d > worst) [worst, at] = [d, `${x.pickers} pickers, ${x.packers} packers, try ${x.seed}: ${x.finish} min, bound ${lower.toFixed(1)}`];
  }
  return { ok: worst <= 0.5, detail: at, worst };
}, "fluid bound over arrivals, fastest visit; packing by its floor");
rel("not twice as slow as a plain estimate", "bounds", (c) => c.spanMin < 1440 && c.days === 1, async (t, c, base) => {
  const orders = workOf(t, c), f = await finishes(base);
  let worst = 0, at = "";
  for (const x of f.values()) {
    if (x.finish === null) continue;
    // Twice as slow and at least 5 min more: a few minutes on a tiny file are fixed costs the estimate leaves out.
    const { plain } = pencil(orders, x.pickers, x.packers, x.metres), r = x.finish / plain;
    if (r > worst && x.finish - 2 * plain > 5) [worst, at] = [r, `${x.pickers} pickers, ${x.packers} packers, try ${x.seed}: ${x.finish} min, estimate ${plain.toFixed(1)} (x${r.toFixed(2)})`];
  }
  return { ok: worst <= 2, detail: at, worst };
}, "mean times, walking from the trial's planned metres, breaks as lost capacity; twice and 5 min");

// Two halves: the day, then the same day again after a gap of four hours, needs the crew of one day.
rel("two halves with a long gap", "two halves", (c) => c.time >= 0 && c.spanMin <= 600, async (t, c, base) => {
  const span = c.spanMin, gap = span + 240, later = t.rows.map((r) => Object.assign(r.slice(), { [c.order]: "H-" + r[c.order], [c.time]: shiftTime(r[c.time], gap) }));
  const a = await people(clone(t, [...t.rows.map((r) => r.slice()), ...later]), {}, "halves");
  if (otherMode(a, base)) return NA(a, base);
  const ok = !a.error && a.decision.recommended === base.decision.recommended;
  return { ok, detail: ok ? "" : `${brief(base)} -> ${brief(a)}`, worst: ok ? 0 : Math.abs((a.decision?.recommended ?? 0) - (base.decision.recommended ?? 0)) };
});

// The why answer agrees: at the crew people calls enough, with people's own latest finish as the deadline, nobody is late.
rel("why agrees with people", "why", () => true, async (t, c, base) => {
  const k = base.decision.recommended, row = rowAt(base, k);
  if (!k || !row) return { ok: true, detail: "no crew recommended", worst: 0 };
  const deadline = Math.ceil(row.packed.max + 0.01);
  // The packers of that crew's tries: the people answer finds the fewest that keep up, the why answer takes 4 unless told.
  const packers = base.decision.packers ?? (base.trials || []).find((x) => x.pickers === k && x.packers)?.packers ?? undefined;
  const w = await call("why", { file: save(t, "why"), pickers: k, ...(packers && { packers }), deadline, seeds: SEEDS }, ctx).catch((e) => ({ error: e.message }));
  const ok = !w.error && w.decision?.mode === "on-time";
  return { ok, detail: ok ? "" : w.error ?? `${k} pickers, ${packers ?? 4} packers, deadline ${deadline} min: ${w.decision.mode}, ${w.decision.late} late`, worst: ok ? 0 : w.decision?.late ?? 1 };
});

// Smaller items (coordinator): 1, 2, 3, 4, 6 and 10 pieces where one shoe box fits (perShoeBox), asked of the people
// answer itself. Two relations, reported apart: at the crew recommended for 1 a box the finish may not get later from
// one step to the next beyond the larger spread (at least 1 min); and the recommended crew may not grow by more than one
// from one step to the next.
const UNITS = [1, 2, 3, 4, 6, 10];
const sizeCache = new Map();
async function sizeAnswers(t, base) {
  if (sizeCache.has(t)) return sizeCache.get(t);
  const k = base.decision.recommended ?? 4, out = [];
  for (const u of UNITS) {
    const a = u === 1 ? base : await people(t, { perShoeBox: u }, `ps${u}`);
    if (a.error) { out.push({ u, error: a.error }); continue; }
    let row = rowAt(a, k);
    if (!row) { const f = await people(t, { perShoeBox: u, minPickers: k, maxPickers: k }, `ps${u}k${k}`); row = f.error ? null : rowAt(f, k); }
    out.push({ u, k, recommended: a.decision.recommended, mean: row?.packed.mean ?? null, spread: row ? row.packed.max - row.packed.min : 0 });
  }
  sizeCache.set(t, out);
  return out;
}
rel("smaller items never finish later", "more work", (c) => c.spanMin < 1440, async (t, c, base) => {
  const runs = await sizeAnswers(t, base), bad = runs.find((r) => r.error);
  if (bad) return { ok: false, detail: `${bad.u} a box: ${bad.error}`, worst: 1 };
  let worst = 0, at = "";
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].mean === null || runs[i - 1].mean === null) continue;
    const d = runs[i].mean - runs[i - 1].mean - Math.max(1, runs[i].spread, runs[i - 1].spread);
    if (d > worst) [worst, at] = [d, `${runs[i].k} pickers: ${runs[i - 1].u} a box ${runs[i - 1].mean.toFixed(1)} min, ${runs[i].u} a box ${runs[i].mean.toFixed(1)} min`];
  }
  return { ok: worst <= 0, detail: at || runs.map((r) => `${r.u}:${r.mean?.toFixed(1)}`).join(" "), worst };
}, "finish at the crew recommended for 1 a box");
rel("smaller items never need more than one more picker", "more work", (c) => c.spanMin < 1440, async (t, c, base) => {
  const runs = await sizeAnswers(t, base), bad = runs.find((r) => r.error);
  if (bad) return { ok: false, detail: `${bad.u} a box: ${bad.error}`, worst: 1 };
  const list = runs.map((r) => `${r.u}:${r.recommended ?? "-"}`).join(" ");
  let worst = 0;
  for (let i = 1; i < runs.length; i++) worst = Math.max(worst, (runs[i].recommended ?? 9) - (runs[i - 1].recommended ?? 9) - 1);
  return { ok: worst <= 0, detail: worst <= 0 ? "" : `crew by pieces a box ${list}`, worst };
}, "the recommendation, step by step");

// Rest owed is taken (breakRule "due"): every picker has rested at least as often as a roster of 15 min every 2 h (the
// first at 60 min plus 260 s a picker) gives for breaks due 30 min or more before the finish; and a day with one more
// order two hours after the last does not give anybody less rest. In this process (break counts are not in a record).
function restRun(t, c, k, seed, rows = t.rows) {
  const engine = require("../lib/engine"), { freeze } = require("../lib/spec"), file = save(clone(t, rows), `rest${rows === t.rows ? "" : "_more"}`);
  const { job, inputs } = freeze({ orders: { file, ...(c.mapped && { skuMapping: "by-demand" }) }, release: { mode: "arrivals" }, packers: 4, hours: 24, forklifts: 0,
    rules: { stockRule: "enough", lineRule: "visit", breakRule: "due", cartonRule: "space" }, pickers: k, seed }, work);
  let sim; const r = engine.runJob(job, inputs, (w) => { sim = w.sim; }), end = r.metrics.finishedAtMin ?? r.endTick / 240;
  const ps = sim.pickers.slice(0, k);
  return { end, owed: ps.map((_, i) => Math.max(0, Math.floor((end - 30 - 60 - i * 260 / 60) / 120) + 1)), took: ps.map((p) => p.breakCount + (p.phase === "break" ? 1 : 0)) };
}
rel("rest owed is taken (breakRule due)", "rest", (c) => c.time >= 0 && c.spanMin < 1440, async (t, c, base) => {
  const crews = orderIds(t, c).length <= 60 ? [1, 2, 3, 4, 5, 6, 7, 8] : [base.decision.recommended ?? 4], lastAt = Math.max(...t.rows.map((r) => minuteOf(r[c.time])));
  const lastRow = t.rows.find((r) => minuteOf(r[c.time]) === lastAt), extra = [...t.rows, Object.assign(lastRow.slice(), { [c.order]: "REST-1", [c.time]: shiftTime(lastRow[c.time], 120) })];
  const bad = [];
  for (const k of crews) for (const seed of SEEDS) {
    const a = restRun(t, c, k, seed), b = restRun(t, c, k, seed, extra);
    a.owed.forEach((o, i) => { if (a.took[i] < o) bad.push(`${k} pickers, try ${seed} P${i + 1}: owed ${o}, took ${a.took[i]} by ${a.end.toFixed(0)} min`); });
    b.took.forEach((x, i) => { if (x < a.took[i]) bad.push(`${k} pickers, try ${seed} P${i + 1}: ${a.took[i]} breaks, ${x} with a longer day`); });
  }
  return { ok: !bad.length, detail: bad.slice(0, 3).join("; "), worst: bad.length };
});

// ------------------------------------------------------------------ made-up files
const { floor } = require("../lib/engine");
const { data, warehouse: { face, demand } } = floor({ strategy: "CLASS-BASED", layout: null }, {});
const popular = [...face].sort((a, b) => (demand[b] || 0) - (demand[a] || 0) || (a < b ? -1 : 1));
const at = (min) => { const h = Math.floor(min / 60), m = Math.floor(min % 60); return `2026-11-02 ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };
const shelf = data.locations.find((l) => l.level <= 2 && data.strategies["CLASS-BASED"][l.id].cells.length >= 4);
const onShelf = data.strategies["CLASS-BASED"][shelf.id].cells.map(([r, size]) => `${data.refs[r]}|${size}`);
const made = (name, rows) => ({ name, header: ["order", "sku", "qty", "time"], rows: rows.map((r) => r.map(String)), source: "made up" });
const MADE = [
  made("one_order", popular.slice(0, 3).map((s) => ["O1", s, 1, at(480)])),
  made("one_row", [["O1", popular[0], 1, at(480)]]),
  made("order_500", Array.from({ length: 20 }, (_, i) => ["BIG", popular[i * 3], 25, at(480)])),
  made("orders_300_one_minute", Array.from({ length: 300 }, (_, i) => [`M${i + 1}`, popular[(i * 13) % 300], 1, at(480)])),
  made("one_shelf", Array.from({ length: 40 }, (_, i) => [`S${i + 1}`, onShelf[i % onShelf.length], 1, at(480 + i)])),
  made("morning_and_evening", [["E1", popular[0], 1, at(480)], ["E2", popular[1], 1, at(1200)]]),
  made("thirty_orders", Array.from({ length: 30 }, (_, i) => [`T${i + 1}`, popular[(i * 7) % 300], 1 + (i % 3), at(480 + i * 2)])),
];
const QUICK_FILES = ["one_order", "thirty_orders"];
const QUICK_RELATIONS = ["orders renamed", "columns in another place", "clock an hour later", "one more order", "more pickers never much later", "no answer beats the work itself", "why agrees with people"];
// In the quick form (a test in test:lab) only these set the exit code: exact, a bound, or why against people. The ones
// that compare with the spread of three tries are printed and do not fail it, so an engine change that moves a finish by
// a little does not turn the suite red.
const QUICK_GATE = new Set(["orders renamed", "columns in another place", "clock an hour later", "no answer beats the work itself", "why agrees with people"]);

// Known and reported, not this tool's to fix: a break listed here does not fail the run (docs/design/relations.md).
const KNOWN = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "relations_known.json"), "utf8")).map((k) => `${k.relation}\0${k.file}`));

// ------------------------------------------------------------------ smallest file that still breaks
async function shrink(t, c, relation, base0) {
  let cur = t, steps = 0;
  const ids = (x) => orderIds(x, c);
  while (steps < (QUICK ? 0 : 6) && ids(cur).length > 1) {
    const all = ids(cur), parts = [all.slice(0, all.length >> 1), all.slice(all.length >> 1)];
    let found = null;
    for (const keep of parts) {
      const k = new Set(keep), cand = clone(cur, cur.rows.filter((r) => k.has(r[c.order])).map((r) => r.slice()));
      cand.name = `${t.name}_s${steps}${keep === parts[0] ? "a" : "b"}`;
      const cc = await columns(cand), base = await people(cand);
      if (base.error || !relation.applies(cc)) continue;
      const res = await relation.check(cand, cc, base);
      steps++;
      if (!res.ok) { found = cand; break; }
    }
    if (!found) break;
    cur = found;
  }
  if (cur === t) return null;
  const name = save({ ...cur, name: `${t.name}__${relation.name.replace(/[^a-z0-9]+/gi, "_").replace(/_+$/, "")}` }, "smallest");
  fs.copyFileSync(path.join(work, name), path.join(OUT, name));
  return `${name} (${ids(cur).length} orders)`;
}

const OUT = path.join(process.env.WAREHOUSE_LAB_OUT ?? path.join(lab, "out"), "relations");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const t0 = Date.now(), cpu0 = process.cpuUsage();
  const tables = [...MADE.filter((m) => !QUICK || QUICK_FILES.includes(m.name))];
  const given = files.length ? files : QUICK ? [] : [...["single_lines", "morning_peak", "long_orders", "webshop"].map((n) => path.join(lab, "samples/people", n + ".csv")), path.join(root, "src/ask/examples/footwear-2023-01-12.csv")];
  for (const f of given) tables.push(load(f));
  const chosen = R.filter((r) => (ONLY ? ONLY.includes(r.name) : !QUICK || QUICK_RELATIONS.includes(r.name)));
  const results = [];
  for (const t of tables) {
    let c, base;
    try { c = await columns(t); base = await people(t); } catch (e) { results.push({ relation: "(file read)", file: t.name, ok: false, detail: e.message, worst: 1 }); continue; }
    if (base.error) { results.push({ relation: "(people answer)", file: t.name, ok: false, detail: base.error, worst: 1 }); continue; }
    for (const r of chosen) {
      if (!r.applies(c)) continue;
      let res;
      try { res = await r.check(t, c, base); } catch (e) { res = { ok: false, detail: "crashed: " + String(e.message).split("\n")[0], worst: 1 }; }
      const row = { relation: r.name, group: r.group, file: t.name, ok: res.ok, detail: res.detail, worst: res.worst, known: KNOWN.has(`${r.name}\0${t.name}`), na: res.na === true };
      if (!res.ok && !row.known) row.smallest = await shrink(t, c, r, base).catch((e) => "shrink failed: " + e.message);
      results.push(row);
      process.stderr.write(`${res.na ? "n/a   " : res.ok ? "holds " : row.known ? "known " : "BROKEN"} ${r.name} on ${t.name}${res.ok ? "" : ": " + res.detail}\n`);
    }
  }
  // The table: relation, files, holds, broken, worst case.
  const by = new Map();
  for (const r of results) { const e = by.get(r.relation) || { files: 0, holds: 0, broken: 0, na: 0, worst: null }; e.files++; if (r.na) e.na++; else if (r.ok) e.holds++; else { e.broken++; if (!e.worst || (r.worst ?? 0) > (e.worst.worst ?? 0)) e.worst = r; } by.set(r.relation, e); }
  const lines = ["| Relation | Files | Holds | Broken | Not comparable | Worst case |", "|---|---|---|---|---|---|",
    ...[...by].map(([n, e]) => `| ${n} | ${e.files} | ${e.holds} | ${e.broken} | ${e.na} | ${e.worst ? `${e.worst.file}${e.worst.known ? " (known)" : ""}: ${e.worst.detail}${e.worst.smallest ? `; smallest: ${e.worst.smallest}` : ""}` : ""} |`)];
  const report = lines.join("\n");
  fs.writeFileSync(path.join(OUT, QUICK ? "quick.md" : "report.md"), report + "\n");
  fs.writeFileSync(path.join(OUT, QUICK ? "quick.json" : "report.json"), JSON.stringify(results, null, 1));
  console.log(report);
  const cpu = process.cpuUsage(cpu0);
  console.log(`\n${results.length} checks on ${tables.length} files in ${((Date.now() - t0) / 1000).toFixed(0)} s (this process ${((cpu.user + cpu.system) / 1e6).toFixed(0)} s CPU); report in ${OUT}`);
  fs.rmSync(work, { recursive: true, force: true });
  process.exitCode = results.some((r) => !r.ok && !r.known && (!QUICK || QUICK_GATE.has(r.relation))) ? 1 : 0;
})();

// ------------------------------------------------------------------ encodings and workbooks
let CP949 = null;
function encodeCp949(text) {
  if (!CP949) {
    CP949 = new Map();
    const dec = new TextDecoder("euc-kr");
    for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) { const ch = dec.decode(Uint8Array.of(a, b)); if (ch.length === 1 && ch !== "\uFFFD" && !CP949.has(ch)) CP949.set(ch, [a, b]); }
  }
  const out = [];
  for (const ch of text) { const code = ch.codePointAt(0); if (code < 0x80) out.push(code); else { const p = CP949.get(ch); if (!p) throw Error(`no CP949 code for ${ch}`); out.push(...p); } }
  return Buffer.from(out);
}
function workbookOf(t) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const col = (i) => String.fromCharCode(65 + (i % 26)).padStart(i >= 26 ? 2 : 1, String.fromCharCode(64 + Math.floor(i / 26)));
  const row = (cells, n) => `<row r="${n}">${cells.map((v, i) => `<c r="${col(i)}${n}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join("")}</row>`;
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const parts = [
    { name: "xl/workbook.xml", data: `<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: `<worksheet ${NS}><sheetData>${[t.header, ...t.rows].map((r, i) => row(r, i + 1)).join("")}</sheetData></worksheet>` },
  ];
  const locals = [], central = [];
  let offset = 0;
  for (const { name, data } of parts) {
    const raw = Buffer.from(data), packed = zlib.deflateRawSync(raw), nameBuf = Buffer.from(name), local = Buffer.alloc(30), cd = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed); central.push(cd, nameBuf); offset += 30 + nameBuf.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
