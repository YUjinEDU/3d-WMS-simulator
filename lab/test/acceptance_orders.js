#!/usr/bin/env node
"use strict";
// The acceptance set for the order reader: real files cut to one day, kept outside the repository (external-data/ is
// gitignored), each given to the lab with NO option. Prints one table.
//
//   node lab/test/acceptance_orders.js <folder> [--days | --people [--seconds N]]
//
// Without --people: reads each file the way `people` does (check_orders) and says what was found. Quick (about a minute).
// With --days: a file of many days (a month, a year): cuts the busiest day the engine takes (orderDay.js, the way `people` will), then reads that
// day like the first mode. Says days found, the day, its units, the normal day's share, seconds to read the file and to cut the day.
// With --people: runs `node lab/cli.js people <file> --jobs 2` itself (no other option) and counts only a real answer; a file
// that is still simulating after --seconds (1800) is stopped and counted as no answer.
// Nothing here is committed: the folder holds third-party data.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const os = require("node:os");
const { call } = require("../lib/tools");
const { readTextInfo } = require("../lib/spec");
const { splitDays } = require("../lib/orderDay");

const argv = process.argv.slice(2), folder = argv.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
const days = argv.includes("--days"), people = argv.includes("--people"), seconds = Number(argv[argv.indexOf("--seconds") + 1]) || 1800;
if (!folder || !fs.existsSync(folder)) { console.error("usage: node lab/test/acceptance_orders.js <folder with order files> [--people [--seconds N]]"); process.exit(2); }
const files = fs.readdirSync(folder).filter((f) => /\.(csv|xlsx|tsv|txt)$/i.test(f)).sort();
const CLI = path.join(__dirname, "..", "cli.js");
// What each file means, taken from its own header: a reading that finds other columns is "misread", not "reads".
const EXPECT = { uci352: ["InvoiceNo", "StockCode", "Quantity", "InvoiceDate"], uci502: ["Invoice", "StockCode", "Quantity", "InvoiceDate"],
  zenodo14211836: ["Order_Num", "Product_ID", undefined, "Date"], petco: ["Order ID", "Lineitem sku", "Lineitem quantity", "Created at"], bartholdi3: ["ORDER_ID", "SKU", "ACT_QTY", "DT_START"] };
const expected = (f) => EXPECT[Object.keys(EXPECT).find((k) => f.startsWith(k))];
const first = (s, n = 150) => String(s).split("\n").filter((l) => l.trim())[0]?.slice(0, n) ?? "";

(async () => {
  const rows = [];
  for (const f of files) {
    const file = path.resolve(folder, f), t0 = Date.now();
    let status, detail;
    if (people) {
      // At most 2 simulator processes (--jobs 2). --json gives the columns it used, to hold against what the file means.
      const r = spawnSync(process.execPath, [CLI, "people", file, "--json", "--jobs", "2"], { encoding: "utf8", timeout: seconds * 1000, maxBuffer: 1 << 28, killSignal: "SIGKILL" });
      if (r.error && r.error.code === "ETIMEDOUT") [status, detail] = ["timeout", `still simulating after ${seconds} s`];
      else if (r.status === 0) {
        const a = JSON.parse(r.stdout), c = a.orders.columns, want = expected(f), got = ["order", "sku", "qty", "time"].map((k) => c?.[k]);
        const wrong = want && want.some((w, i) => w !== got[i]);
        [status, detail] = [wrong ? "MISREAD" : "answer", (wrong ? `read ${got.join("/")} instead of ${want.join("/")}; ` : "") + first(a.answer, 170)];
      } else [status, detail] = ["refused", first((r.stderr || "").replace(/^Error: /, ""))];
    } else {
      let file2 = file, cut = "";
      if (days) {
        try {
          const info = readTextInfo(file, process.cwd()), t1 = Date.now(), d = splitDays(info.text, { which: "largest", sourceNote: info.note });
          if (!d.ok) { rows.push({ f, status: "refused", detail: first(d.errors[0], 200), s: ((Date.now() - t0) / 1000).toFixed(1) }); continue; }
          cut = `${d.days.length} days, ${d.chosen ? `${d.chosen.day} ${d.chosen.units} units (normal day ${d.shares ? Math.round(d.shares.normalOfBusiest * 100) : "-"} % of the busiest), ` : ""}read ${((t1 - t0) / 1000).toFixed(1)} s, cut ${((Date.now() - t1) / 1000).toFixed(1)} s; `;
          file2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "acc-")), "day.csv"); fs.writeFileSync(file2, d.text);
        } catch (e) { rows.push({ f, status: "refused", detail: first(e.message), s: ((Date.now() - t0) / 1000).toFixed(1) }); continue; }
      }
      try {
        let a = await call("check_orders", { orders: { file: file2 } }, { baseDir: process.cwd() });
        // `people` tries the SKUs as they are and then by demand; so does this, whatever check_orders itself does.
        if (!a.ok && a.errors.every((e) => /not in this warehouse/.test(e))) a = await call("check_orders", { orders: { file: file2, skuMapping: "by-demand" } }, { baseDir: process.cwd() });
        const s = a.summary, c = a.columns, want = expected(f), got = ["order", "sku", "qty", "time"].map((k) => c?.[k]);
        const wrong = a.ok && want && want.some((w, i) => w !== got[i]);
        [status, detail] = a.ok ? [wrong ? "MISREAD" : "reads", (wrong ? `read ${got.join("/")} instead of ${want.join("/")}; ` : "") + cut + `${s.orders} orders, ${s.pairs} pairs, ${s.skus} SKUs, span ${s.spanMin} min` + (a.warnings.length ? `; ${a.warnings.length} warning(s)` : "")] : ["refused", first(a.errors[0])];
      } catch (e) { [status, detail] = ["refused", first(e.message)]; }
    }
    rows.push({ f, status, detail, s: ((Date.now() - t0) / 1000).toFixed(1) });
  }
  const w = Math.max(...rows.map((r) => r.f.length));
  console.log(`${"file".padEnd(w)}  result   seconds  detail`);
  for (const r of rows) console.log(`${r.f.padEnd(w)}  ${r.status.padEnd(7)}  ${r.s.padStart(7)}  ${r.detail}`);
  const ok = rows.filter((r) => (people ? r.status === "answer" : r.status === "reads")).length;
  console.log(`\n${ok} of ${rows.length} files ${people ? "give an answer" : "are read correctly"} with no option.`);
  process.exitCode = ok === rows.length ? 0 : 1;
})().catch((e) => { console.error(e); process.exit(2); });
