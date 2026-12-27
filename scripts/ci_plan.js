"use strict";
// Which checks a commit gets in CI (.github/workflows/warehouse.yml, job "plan"): prints the job outputs as key=value lines.
//   main, YUjinEDU/selkie, a pull request, or a commit message with [full]: everything, on Node 20, 22 and 24.
//   Any other branch is work in progress: Node 22, and of the browser checks only those for what the branch changed. The whole set
//   runs when the work is merged into the integration branch. (Until 2026-12-27 every push of ten branches ran all 13 jobs: an hour of queue.)
//   node scripts/ci_plan.js --ref=YUjinEDU/x --event=push --message="..." [--base=origin/YUjinEDU/selkie] [--files=a,b]
const { execFileSync } = require("node:child_process");

// The room form's pictures (room:screen) go with the answer page's, into the same kept folder (scripts/e2e/out/ask/room/).
// yourday and room3d: "Watch this day in 3D" the whole way, the example's hall and the visitor's own room, each a job of its own.
// readme:screen: the READMEs as GitHub renders them (scripts/e2e/readme.js), with the weight of their pictures.
const BROWSER = ["observation replay monitor", "operations roles experiments", "autonomous scanning shipment:screen handling", "words:screen", "ask:screen room:screen", "ask:film", "yourday", "room3d", "readme:screen"];
// What a changed file can break on a screen. The answer page is src/ask with the lab behind it; the 3D page is the rest of src.
const RULES = [
  { when: /^(src\/ask\/|lab\/(lib|tools)\/|scripts\/e2e\/(ask|room)\.js)/, checks: ["ask:screen room:screen"] },
  { when: /^(src\/ask\/|scripts\/e2e\/film)/, checks: ["ask:film"] },
  { when: /^src\/(?!ask\/)|^src\/ask\/(engine\/(watchDay|index)|days\/|make\/(day|whyday)|page|view|words|watch)|^scripts\/e2e\/(yourday|why_days)\.js|^lab\/lib\/why/, checks: ["yourday"] },
  { when: /^src\/core\/(room\/|OwnDay\.js|Page\.js|session\/(yourDay|recording)\.js|sim\/(blockLayout|floorPlan)\.js)|^src\/ask\/(engine\/watchDay|room\.js|page\.js)|^lab\/(lib\/(roomFill|roomCount|question|engine)|tools\/people)\.js|^scripts\/e2e\/room3d\.js/, checks: ["room3d"] },
  { when: /^(README(\.ko)?\.md|docs\/img\/|scripts\/e2e\/readme\.js)/, checks: ["readme:screen"] },
  { when: /^src\/core\/words\/|^scripts\/e2e\/words\.js/, checks: ["words:screen"] },
  { when: /^src\/(?!ask\/)|^(webpack|serve|package)[^/]*\.js(on)?$|^scripts\/(e2e\/(?!ask|film|words|engines|readme)|session\.js)/, checks: BROWSER.slice(0, 4), appearance: true },
  { when: /^src\/ask\/engine\/|^src\/core\/(sim|session)\/|^lab\/lib\/(engine|trials|job)|^scripts\/e2e\/engines\.js/, engines: true },
  { when: /^(package(-lock)?\.json|serve\.js|webpack[^/]*\.js|lab\/(cli|mcp)\.js|scripts\/test_package\.js|scripts\/build)/, pack: true },
];

function plan({ ref, event, message, files }) {
  const full = event === "pull_request" || ref === "main" || ref === "YUjinEDU/selkie" || /\[full\]/.test(message || "") || files === null;
  if (full) return { full: true, nodes: [20, 22, 24], browser: BROWSER, engines: true, appearance: true, package: true };
  const hits = RULES.filter((r) => files.some((f) => r.when.test(f))), wanted = new Set(hits.flatMap((r) => r.checks || []));
  return { full: false, nodes: [22], browser: BROWSER.filter((b) => wanted.has(b)), engines: hits.some((r) => r.engines), appearance: hits.some((r) => r.appearance), package: hits.some((r) => r.pack) };
}

if (require.main === module) {
  const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
  const changed = () => { // what the branch changed since it left the integration branch; null (everything) when git cannot say
    try { return execFileSync("git", ["diff", "--name-only", `${arg("base") || "origin/YUjinEDU/selkie"}...HEAD`], { encoding: "utf8" }).split("\n").filter(Boolean); } catch (e) { console.error(`no diff, so everything runs: ${e.message.split("\n")[0]}`); return null; }
  };
  const p = plan({ ref: arg("ref"), event: arg("event"), message: arg("message") ?? process.env.CI_MESSAGE, files: arg("files") !== null ? arg("files").split(",").filter(Boolean) : changed() });
  for (const [k, v] of Object.entries(p)) console.log(`${k}=${typeof v === "object" ? JSON.stringify(v) : v}`);
}
module.exports = { plan, BROWSER };
