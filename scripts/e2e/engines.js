#!/usr/bin/env node
"use strict";
// Same file, same answer in Firefox and WebKit? (docs/design/screen.md, "The engine on the page".) CI only, in its own job:
// Playwright is not a dependency of the project; the job installs a pinned version with --no-save and its browsers.
// Serves dist/ (npm run build), opens the answer page in each browser, and has its engine (window.AskEngine) answer two
// files: the page's example and its first 30 orders. Each answer is compared with `node lab/cli.js people <file> --json
// --jobs 1`: the whole answer and every trial record, state digest included. A difference is reported by what it changes:
// the recommended crew, each crew's finish (mean, earliest, latest), and per trial its finish and last pick in minutes.
// The state digest hashes positions to the last bit, and those bits depend on the browser's own sin/cos; it is counted and
// printed, and fails nothing. Any other difference (a sentence, a crew, one field of one trial record) fails.
// Writes out/engines/report.json; exit 1 if any browser differs in more than digests.
//   node scripts/e2e/engines.js [firefox] [webkit] [chromium]     (default firefox webkit)
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../.."), DIST = path.join(ROOT, "dist"), OUT = path.join(__dirname, "out", "engines");
const BROWSERS = process.argv.slice(2).length ? process.argv.slice(2) : ["firefox", "webkit"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".csv": "text/csv" };
let playwright;
try { playwright = require("playwright"); } catch (e) { console.error("playwright is not installed: in CI the engines job installs it (npm install --no-save playwright@<pinned>)"); process.exit(1); }

const files = fs.mkdtempSync(path.join(os.tmpdir(), "engines-files-"));
const { smallRows, ROOM } = require("../test_ask_engine");
const example = path.join(ROOT, "src/ask/examples/footwear-2023-01-12.csv"), small = smallRows(30);
// The third: the same 30 orders in the visitor's own room (the form's object for the page, the text for the command line).
const CASES = [{ name: "example", file: example, url: "/ask/examples/footwear-2023-01-12.csv" }, { name: "30 orders", file: path.join(files, "small.csv"), url: "/files/small.csv" },
  { name: "30 orders in a room", file: path.join(files, "small.csv"), url: "/files/small.csv", room: ROOM }];
fs.writeFileSync(CASES[1].file, [small.head.join(","), ...small.rows.map((r) => r.join(","))].join("\n") + "\n");

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = p.startsWith("/files/") ? path.join(files, path.basename(p)) : path.join(DIST, p.endsWith("/") ? p + "index.html" : p);
  if (!(f.startsWith(DIST + path.sep) || f.startsWith(files + path.sep)) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
});

function cli(file, room) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "engines-cli-"));
  const r = spawnSync(process.execPath, [path.join(ROOT, "lab/cli.js"), "people", file, "--json", "--jobs", "1", ...(room ? ["--room", room.text] : [])], { env: { ...process.env, WAREHOUSE_LAB_OUT: out }, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw Error(`command line failed: ${r.stderr}`);
  const answer = JSON.parse(r.stdout), records = Object.fromEntries(answer.trials.map((t) => [t.id, JSON.parse(fs.readFileSync(path.join(out, "trials", t.id + ".json"), "utf8"))]));
  fs.rmSync(out, { recursive: true, force: true });
  return { answer, records };
}
const strip = (r) => { const x = { ...r }; delete x.cpuSec; delete x.wallSec; return JSON.stringify(x); };
/** The record's fields that differ, the state digest aside, with both values (at most 20): what a different digest changed. */
function fields(a, b, where = "", out = []) {
  if (out.length >= 20 || JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object") for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (where || k !== "state") fields(a[k], b[k], where ? `${where}.${k}` : k, out); }
  else out.push({ field: where, commandLine: a, browser: b, delta: typeof a === "number" && typeof b === "number" ? b - a : undefined });
  return out;
}
const DIGEST_ONLY = "none: only the state digest differs";
const KEEP = ["answer", "limit", "table", "problems", "assumptions", "decision", "orders", "trials", "text"]; // as test_ask_engine compares

function compare(want, got) {
  const same = KEEP.every((k) => JSON.stringify(want.answer[k]) === JSON.stringify(got.answer[k]));
  const d = want.answer.decision, e = got.answer.decision;
  const crews = d.rows.map((r) => {
    const o = (e.rows || []).find((x) => x.pickers === r.pickers);
    return JSON.stringify(r) === JSON.stringify(o) ? null : { pickers: r.pickers, commandLine: r, browser: o || null };
  }).filter(Boolean);
  const trials = want.answer.trials.map((t) => {
    const a = want.records[t.id], b = got.records[t.id];
    if (!b) return { pickers: t.pickers, seed: t.seed, id: t.id, browser: "no such trial (another job: the file was read differently)" };
    if (strip(a) === strip(b)) return null;
    const { cpuSec, wallSec, ...x } = a, { cpuSec: c2, wallSec: w2, ...y } = b, other = fields(x, y);
    return { pickers: t.pickers, seed: t.seed, id: t.id, state: [a.state, b.state], otherFields: other.length ? other : DIGEST_ONLY,
      finishedAtMin: [a.metrics.finishedAtMin, b.metrics.finishedAtMin], lastPickAtMin: [a.metrics.lastPickAtMin, b.metrics.lastPickAtMin],
      finishDeltaMin: a.metrics.finishedAtMin !== null && b.metrics.finishedAtMin !== null ? +(b.metrics.finishedAtMin - a.metrics.finishedAtMin).toFixed(2) : null };
  }).filter(Boolean);
  const extra = Object.keys(got.records).filter((id) => !want.records[id]).length;
  const digestOnly = trials.filter((x) => x.otherFields === DIGEST_ONLY).length;
  return { same: same && digestOnly === trials.length && !extra, digestOnly, extraTrials: extra, answerSame: same, recommended: [d.shown, e.shown], headline: [want.answer.answer.split(". ")[0], got.answer.answer.split(". ")[0]],
    crews, trials, trialsCompared: want.answer.trials.length };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of ["ask/engine.js", "ask/trial.js", "waves.json"]) if (!fs.existsSync(path.join(DIST, f))) throw Error(`dist/${f} is missing: run npm run build first`);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`, report = { playwright: require("playwright/package.json").version, browsers: {} };
  console.log("command line: computing the two answers");
  const wants = CASES.map((c) => cli(c.file, c.room));
  let differ = 0;
  for (const name of BROWSERS) {
    let browser = null;
    const errors = [];
    try {
      browser = await playwright[name].launch();
      const page = await browser.newPage();
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`${origin}/ask/?lang=en`);
      await page.waitForFunction(() => window.AskEngine && document.getElementById("ask-app").getAttribute("data-ready"), null, { timeout: 30000 });
      const version = browser.version(), out = report.browsers[name] = { version, cases: {} };
      for (const [i, c] of CASES.entries()) {
        const started = Date.now();
        const got = await page.evaluate(async ([url, room]) => {
          const bytes = await (await fetch(url)).arrayBuffer(), answer = await window.AskEngine.ask({ name: "orders.csv", bytes }, { jobs: 2, ...(room && { room }) });
          return JSON.stringify({ answer, records: Object.fromEntries(answer.trials.map((t) => [t.id, JSON.parse(window.AskEngine.record(t.id))])) });
        }, [origin + c.url, c.room ? c.room.object : null]);
        const result = compare(wants[i], JSON.parse(got));
        out.cases[c.name] = { seconds: Math.round((Date.now() - started) / 100) / 10, ...result };
        if (!result.same) differ++;
        console.log(`${name} ${version}, ${c.name}: ${result.same ? "same" : "DIFFERS"} (${out.cases[c.name].seconds} s); state digest differs in ${result.digestOnly} of ${result.trialsCompared} trials` +
          (result.same ? "" : `; recommended ${result.recommended.join(" vs ")}; ${result.trials.length - result.digestOnly} trials differ in other fields; crews ${result.crews.map((x) => x.pickers).join(", ") || "none"}`));
        for (const t of result.trials.filter((x) => x.otherFields !== DIGEST_ONLY).slice(0, 8)) console.log(`  ${t.pickers} pickers, seed ${t.seed}: finish ${t.finishedAtMin ? t.finishedAtMin.join(" vs ") : "-"} min (${t.finishDeltaMin ?? t.browser}); other fields: ${typeof t.otherFields === "string" ? t.otherFields : t.otherFields.map((d) => d.field).join(", ")}`);
      }
      if (errors.length) out.errors = errors;
    } catch (e) {
      differ++;
      report.browsers[name] = { ...(report.browsers[name] || {}), failed: String(e.stack || e) };
      console.log(`${name}: FAILED ${e.message}`);
    } finally { if (browser) await browser.close(); }
  }
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 1));
  console.log(differ ? `engines: ${differ} case(s) differ or failed; see ${path.relative(ROOT, OUT)}/report.json` : "engines: every browser gives the command line's answer and trial records (state digests aside)");
  process.exitCode = differ ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { server.close(); fs.rmSync(files, { recursive: true, force: true }); });
