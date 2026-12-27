#!/usr/bin/env node
"use strict";
// Study-1 confirmatory run (docs/study1/experiment-design.md sec. 10a; docs/study1/decisions-2026-12-19.md item 5).
//
// The only entry point that opens the test role. It sets STUDY1_CONFIRMATORY (study1_registry.js, assertConfirmatory)
// for itself and the run processes it starts, runs the frozen panel and applies the analysis of pilot.js unchanged:
//   - units: the registered `test` role, 10 test blocks x 20 seeds (15001-15200);
//   - arms: F0, M1-L1, M2-L1, M3-L1 at L1, normal mode, coefficients and M3 model as tracked (tuned.json,
//     m3_model.json), each recorded with its hash in every run manifest;
//   - analysis: pilot.js analyse() with that role, arm set and normal mode only (the no-conflict control is a
//     development diagnostic, decisions item 4); the primary family is the panel estimand (10a items 4 and 5).
// Runs go to research/study1/out/confirm/, the summary to research/study1/confirm_summary.json.
//
// The analysis is run once (10a item 13): with an existing summary the runner refuses to start. A run that crashes
// is rerun once from the identical manifest (10a item 12); if it fails again the analysis refuses (missing run)
// and the failure is reported, never dropped.
//
//   node scripts/research/confirm.js --dry-run                 build every job and its manifest, step no simulator
//   node scripts/research/confirm.js --rehearse dev|tune       the same pipeline on a development role (own dirs)
//   node scripts/research/confirm.js --open-test [--jobs 5]    the confirmatory run
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const ARMS = Object.freeze(["F0", "M1-L1", "M2-L1", "M3-L1"]);

function setup() {
  const rehearse = arg("rehearse", null);
  if (rehearse && !["dev", "tune"].includes(rehearse)) throw new Error("--rehearse takes dev or tune");
  const role = rehearse || "test";
  if (role === "test" && !argv.includes("--open-test") && !argv.includes("--dry-run")) {
    throw new Error("confirm.js: pass --open-test for the confirmatory run, --dry-run to check it, or --rehearse dev|tune");
  }
  if (role === "test") process.env.STUDY1_CONFIRMATORY = require("./study1_registry").CONFIRM_TOKEN;
  // dev rehearsal reads the development pilot's own verified records (its family must come out identical).
  const runs = role === "test" ? path.join(STUDY, "out", "confirm") : role === "dev" ? path.join(STUDY, "out", "pilot") : path.join(STUDY, "out", `rehearse_${role}`);
  const summary = role === "test" ? path.join(STUDY, "confirm_summary.json") : path.join(STUDY, "out", `rehearse_${role}_summary.json`);
  return { role, runs, summary };
}

async function main() {
  const { role, runs, summary } = setup();
  const reg = require("./study1_registry");
  const prov = require("./provenance");
  const P = require("./pilot");
  const { runMatrix } = require("./run_arm");
  P.configure({ role, runs, arms: [...ARMS], refs: [], modes: ["normal"], summary,
    kind: role === "test" ? "study1.confirm" : `study1.rehearse.${role}`, development: role !== "test" });
  const units = reg.ROLES[role].units;
  const seeds = units.map((u) => u.seed);
  const jobs = [];
  for (const arm of ARMS) for (const s of seeds) jobs.push({ ...P.jobOf(arm, "normal", s), ...(role === "test" ? { allowTest: true } : {}) });
  // Every job passes the role checks and has a manifest (tape block, coefficients, model hash) before anything runs.
  const manifests = jobs.map((j) => { prov.assertJobRole(j, role); return prov.expected(j, { role }); });
  const blocks = new Set(manifests.map((m) => m.tape.id));
  const inputs = [...new Set(manifests.map((m) => JSON.stringify(m.inputs)))];
  console.log(`${role}: ${units.length} units on ${blocks.size} blocks, ${ARMS.length} arms, ${jobs.length} runs; source ${manifests[0].source}; inputs ${inputs.join(" ")}`);
  if (argv.includes("--dry-run")) { console.log("dry run: every job built and checked, no simulator stepped"); return; }

  if (role === "test") {
    if (fs.existsSync(summary)) throw new Error(`confirm.js: ${path.relative(REPO, summary)} exists; the analysis is run once (10a item 13)`);
    const dirty = execSync(`git status --porcelain -- ${[...prov.SOURCE_DIRS, ...prov.SOURCE_FILES].join(" ")}`, { cwd: REPO, encoding: "utf8" }).trim();
    if (dirty) throw new Error(`confirm.js: uncommitted changes in the hashed source:\n${dirty}`);
  }
  const nJobs = Number(arg("jobs", 5));
  if (role !== "dev") {
    let r = await runMatrix(jobs, runs, { jobs: nJobs, role });
    console.log(`runs: ${JSON.stringify(r)}`);
    if (r.failed) { r = await runMatrix(jobs, runs, { jobs: nJobs, role }); console.log(`rerun of the failed runs (once, 10a item 12): ${JSON.stringify(r)}`); }
  }
  P.analyse(seeds);
  if (role === "test") {
    const o = JSON.parse(fs.readFileSync(summary, "utf8"));
    o.commit = execSync("git rev-parse HEAD", { cwd: REPO, encoding: "utf8" }).trim();
    o.decisions = "docs/study1/decisions-2026-12-19.md";
    fs.writeFileSync(summary, JSON.stringify(o, null, 1));
  }
}

main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
