// The answer page (src/ask/) in headless Chrome: screenshots of its states at 360, 768 and 1440 px, light and dark,
// and checks a screenshot cannot make: no console error or CSP report, nothing from a hostile file runs or becomes an
// element, no sideways scrolling at 360 px, every field has a label, the keyboard reaches every control, a chosen file
// gives its answer, Stop stops.
// Serves src/ask/ itself as dist/ will hold it (/ask/ and the font at /type/), so it needs no build and no other server.
//   node scripts/e2e/ask.js [outDir]       Env: CHROME_PATH, CDP_PORT (see cdp.js). Exit 1 on the first failed check.
//   node scripts/e2e/ask.js --serve        only serve the page, on PORT (3042): http://localhost:3042/ask/
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");

const ROOT = path.resolve(__dirname, "../.."), SERVE = process.argv.includes("--serve");
const dir = path.resolve((!SERVE && process.argv[2]) || path.join(__dirname, "out", "ask"));
const FONT = path.join(ROOT, "node_modules/pretendard/dist/web/variable");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".woff2": "font/woff2" };
function fileFor(url) {
  const p = decodeURIComponent(new URL(url, "http://x").pathname);
  if (p === "/ask/" || p === "/ask") return path.join(ROOT, "src/ask/index.html");
  if (p.startsWith("/ask/")) return path.join(ROOT, "src/ask", p.slice(5));
  if (p === "/type/pretendard.css") return path.join(FONT, "pretendardvariable-dynamic-subset.css");
  if (p.startsWith("/type/woff2-dynamic-subset/")) return path.join(FONT, p.slice(6));
  if (p === "/index.html") return path.join(ROOT, "src/static/index.html");
  return null;
}
const server = http.createServer((req, res) => {
  const f = fileFor(req.url) && path.resolve(fileFor(req.url)), ask = path.join(ROOT, "src/ask") + path.sep;
  const inside = f && ((f.startsWith(ask) && !f.startsWith(path.join(ask, "answers/cli"))) || f.startsWith(FONT + path.sep) || f === path.join(ROOT, "src/static/index.html"));
  if (!inside || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
});

const WIDTHS = [360, 768, 1440], SCHEMES = ["light", "dark"];
const EVERYWHERE = ["example", "late", "partial", "refused", "columns", "days", "atmost", "error"];
const NARROW_ONLY = ["deadline", "impossible", "unfinished", "untrusted", "stuck", "reading", "running", "unavailable", "cancelled"];

if (SERVE) server.listen(Number(process.env.PORT || 3042), "127.0.0.1", () => console.log(`http://localhost:${server.address().port}/ask/`));
else (async () => {
  fs.mkdirSync(dir, { recursive: true });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`, errors = [];
  const cdp = await launch({ dir, windowSize: "1440,900", onEvent: (d) => {
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) errors.push("console." + d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && ["error", "warning"].includes(d.params.entry.level) && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("exception: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400));
  } });
  const { send, ev, waitFor } = cdp;
  let shots = 0, asked = 0;
  try {
    const open = async (query, width, scheme) => {
      asked = width;
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      await send("Page.navigate", { url: `${origin}/ask/${query}` });
      // page.js sets data-ready once start() has drawn the state the address asks for (before that a placeholder shows)
      await waitFor("document.readyState === 'complete' && !!document.getElementById('ask-app').getAttribute('data-ready')", 20000);
      await ev("document.fonts.ready.then(() => true)");
    };
    const shoot = async (name) => {
      const height = await ev("Math.ceil(document.documentElement.scrollHeight)");
      await send("Emulation.setDeviceMetricsOverride", { width: asked, height: Math.min(height, 6000), deviceScaleFactor: 1, mobile: asked < 600 });
      await sleep(100);
      const s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(s.data, "base64"));
      shots++;
    };
    // What every state must hold, in the browser. Layout faults are collected, so that every picture is still taken.
    const wrong = [];
    const sound = async (label) => {
      assert.equal(await ev("document.title === '1'"), false, `${label}: a hostile file name ran as code`);
      assert.equal(await ev("document.querySelector('[onerror],[onload],script:not([src]),img,svg') === null"), true, `${label}: a hostile file name became an element`);
      // Against the width we asked for: a phone zooms out when something is too wide, and innerWidth grows with it.
      const wide = await ev("Math.max(document.documentElement.scrollWidth, innerWidth)");
      if (wide > asked + 1) wrong.push(`${label}: ${wide} px wide on a screen of ${asked} px`);
      // The answer box ends where its text ends (padding aside).
      const empty = await ev("(() => { const a = document.querySelector('.answer'); return Math.round(a.getBoundingClientRect().bottom - Math.max(...[...a.querySelectorAll('*')].map((e) => e.getBoundingClientRect().bottom))); })()");
      if (empty > 40) wrong.push(`${label}: ${empty} px of nothing at the end of the answer box`);
      const unlabelled = await ev("[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((e) => !e.labels || !e.labels.length).map((e) => e.id).join(',')");
      assert.equal(unlabelled, "", `${label}: fields without a label: ${unlabelled}`);
      assert.deepEqual(errors, [], `${label}: console or CSP errors`);
    };
    for (const scheme of SCHEMES) for (const width of WIDTHS) for (const state of [...EVERYWHERE, ...(width === 360 && scheme === "light" ? NARROW_ONLY : [])]) {
      for (const lang of state === "example" || state === "columns" || (width === 360 && scheme === "light") ? ["en", "ko"] : ["en"]) {
        const label = `${state}-${lang}-${width}-${scheme}`;
        await open(`?state=${state}&hostile&lang=${lang}`, width, scheme);
        await sound(label);
        await shoot(label);
      }
    }
    assert.deepEqual(wrong, [], "layout");
    // The example opens without a click, and its answer is the saved one.
    await open("?lang=en", 1440, "light");
    assert.match(await ev("document.getElementById('ask-head').textContent"), /^3 pickers are enough: the last order is packed at 12:25/);
    // Keyboard alone: Tab reaches the language link, the file chooser, the deadline, the paste box and its button, the 3D link.
    const reached = new Set();
    for (let i = 0; i < 40; i++) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      reached.add(await ev("(document.activeElement.id || document.activeElement.className || document.activeElement.tagName) + ''"));
    }
    for (const want of ["lang", "ask-file", "ask-deadline", "ask-paste"]) assert.ok(reached.has(want), `keyboard: Tab never reaches ${want} (reached ${[...reached].join(", ")})`);
    // A chosen file: the example with a deadline of 12:00 runs crew by crew and ends on the late answer.
    await ev("document.getElementById('ask-deadline').value = '12:00'");
    const choose = async (file) => {
      const { root } = await send("DOM.getDocument", { depth: -1 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#ask-file" });
      await send("DOM.setFileInputFiles", { nodeId, files: [path.join(ROOT, "src/ask/examples", file)] });
    };
    await choose("footwear-2023-01-12.csv");
    await waitFor("document.querySelector('.answer.busy') !== null", 10000);
    await shoot("chosen-running-en-1440-light");
    await waitFor("/^No crew of up to 8 pickers/.test(document.getElementById('ask-head').textContent)", 20000);
    assert.equal(await ev("document.activeElement.id"), "ask-head", "focus is not on the new answer");
    await shoot("chosen-final-en-1440-light");
    // Stop while it runs.
    await choose("footwear-2023-01-12.csv");
    await waitFor("!!document.querySelector('[data-action=cancel]')", 10000);
    await ev("document.querySelector('[data-action=cancel]').click()");
    await waitFor("document.getElementById('ask-head').textContent.startsWith('Stopped')", 5000);
    // A hostile refused file chosen by hand (no deadline: the stand-in knows it without one).
    await ev("document.getElementById('ask-deadline').value = ''");
    await choose("refused.csv");
    await waitFor("document.getElementById('ask-head').textContent === 'This file cannot be used yet'", 10000);
    await sound("refused, chosen");
    console.log(`ask page: ${shots} screenshots in ${dir}; keyboard reached ${reached.size} controls; all checks passed`);
  } finally {
    await cdp.close();
    server.close();
  }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; server.close(); });
