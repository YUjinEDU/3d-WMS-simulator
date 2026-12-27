// The first visit to the simulator (the page at /) and to the people page (ask/, "My orders"), measured (docs/design/static-site.md, "The first visit"): what a stranger's browser
// asks for, in bytes and requests, until the simulator's first moving picture; and at ask/ until the page shows its example answer, and from the moment a file is dropped in until the engine has computed its first trial.
//
// dist/ is served the way GitHub Pages serves it: from the root, text gzipped (html, js, css, json, svg), fonts and pictures as they are, no cache (a first visit).
// The server logs every request, the workers' too, with the bytes it sent (body only, headers come on top, about 300 bytes a request). Chrome says when the page
// shows its example and when a dropped file starts to compute. The network is the server's: "none" (as fast as this computer), "4G" (9 Mbit/s, 170 ms before each
// answer) and "slow" (1.6 Mbit/s, 300 ms), the bandwidth shared by all requests, as a phone's is. The runner's time is not a visitor's: the bytes and the requests are exact, the times are
// what this machine did with that network.
//   node scripts/e2e/first_visit.js [outDir]     Env: CHROME_PATH, CDP_PORT (see cdp.js), APPEARANCE_OUT (the folder CI keeps). Writes first-visit.json and first-visit.md.
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const { launch, sleep } = require("./cdp");
const { PATHS } = require("./addresses");

const ROOT = path.resolve(__dirname, "../.."), DIST = path.join(ROOT, "dist");
const OUT = path.resolve(process.argv[2] || process.env.APPEARANCE_OUT || path.join(__dirname, "out", "first-visit"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8" };
const GZIPPED = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".csv"]);
const NETWORKS = { none: { name: "none", rate: Infinity, rtt: 0 }, "4G": { name: "4G (9 Mbit/s, 170 ms)", rate: 9e6 / 8, rtt: 170 }, slow: { name: "slow (1.6 Mbit/s, 300 ms)", rate: 1.6e6 / 8, rtt: 300 } };

let net = NETWORKS.none, log = [];
const gz = new Map();
let busyUntil = 0; // the shared link: when it is free again, in ms of Date.now()
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname), file = path.resolve(DIST, "." + (rel.endsWith("/") ? rel + "index.html" : rel));
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end("not found"); }
  const ext = path.extname(file);
  let body = fs.readFileSync(file), headers = { "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": "no-store" };
  if (GZIPPED.has(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    if (!gz.has(file)) gz.set(file, zlib.gzipSync(body, { level: 6 }));
    body = gz.get(file); headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = body.length;
  const entry = { url: rel, bytes: body.length, raw: fs.statSync(file).size, at: Date.now(), type: ext };
  log.push(entry);
  const send = () => {
    res.writeHead(200, headers);
    if (net.rate === Infinity) return res.end(body);
    // one 16 kB piece at a time, each after the link is free: all requests share the rate
    let at = 0;
    const next = () => {
      if (at >= body.length) return res.end();
      const piece = body.subarray(at, at + 16384); at += piece.length;
      busyUntil = Math.max(busyUntil, Date.now()) + (piece.length / net.rate) * 1000;
      setTimeout(() => { res.write(piece); next(); }, Math.max(0, busyUntil - Date.now()));
    };
    next();
  };
  setTimeout(send, net.rtt);
});

const kb = (n) => (n / 1024).toFixed(1);
const sum = (list) => ({ requests: list.length, bytes: list.reduce((a, e) => a + e.bytes, 0) });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of ["index.html", "app.js", "ask/index.html", "ask/engine.js", "ask/page.js", "ask/examples/footwear-2023-01-12.csv"]) if (!fs.existsSync(path.join(DIST, f))) throw Error(`dist/${f} is missing: run npm run build first`);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const cdp = await launch({ dir: OUT, windowSize: "1440,900" });
  const { send, ev, waitFor } = cdp, results = [], sight = [];
  try {
    await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const lang of ["en", "ko"]) for (const key of ["none", "4G", "slow"]) {
      net = NETWORKS[key]; log = []; busyUntil = 0;
      await send("Page.navigate", { url: "about:blank" }); await send("Network.clearBrowserCache");
      const t0 = Date.now();
      await send("Page.navigate", { url: `${origin}${PATHS.people}?lang=${lang}` });
      await waitFor("document.readyState !== 'loading' && !!document.getElementById('ask-app') && !!document.getElementById('ask-app').getAttribute('data-ready')", 120000);
      const shown = Date.now() - t0, head = await ev("document.getElementById('ask-head') ? document.getElementById('ask-head').textContent : ''");
      const shownLog = log.filter((e) => e.at <= t0 + shown);
      // the fonts and what the page still asks for: quiet for a second
      let quiet = Date.now(); let seen = log.length;
      while (Date.now() - quiet < 1000) { await sleep(100); if (log.length !== seen) { seen = log.length; quiet = Date.now(); } }
      await ev("document.fonts.ready.then(() => true)");
      const idleLog = log.slice(), idle = sum(idleLog);
      // a dropped file: the page reacts, the engine computes its first trial. The engine loads after the example shows
      // (page.js), so it may still be on its way on a slow network: wait for it before reading its first trial.
      await waitFor("!!window.AskEngine", 120000);
      await ev(`(() => { const e = window.AskEngine, ask = e && e.ask; window.__first = null; if (!ask) return false; e.ask = (f, o, p) => ask(f, o, (d, x) => { if (d > 0 && window.__first === null) window.__first = performance.now(); if (p) p(d, x); }); return true; })()`);
      const { root } = await send("DOM.getDocument", { depth: -1 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#ask-file" });
      const before = log.length, tDrop = Date.now();
      await send("DOM.setFileInputFiles", { nodeId, files: [path.join(DIST, "ask/examples/footwear-2023-01-12.csv")] });
      await waitFor("document.querySelector('.answer.busy') !== null", 120000);
      const busy = Date.now() - tDrop;
      await waitFor("window.__first !== null || /^(Error|This file|Something)/.test(document.getElementById('ask-head').textContent)", 360000);
      const first = Date.now() - tDrop, dropLog = log.slice(before);
      await send("Page.navigate", { url: "about:blank" });
      results.push({ lang, network: net.name, head: head.slice(0, 80),
        shown: { ms: shown, ...sum(shownLog) }, idle: { ms: shown, ...idle }, drop: { busyMs: busy, firstTrialMs: first, ...sum(dropLog) },
        files: log.map((e) => ({ url: e.url, gzip: e.bytes, raw: e.raw })) });
      console.log(`${lang} ${key}: example in ${shown} ms (${shownLog.length} requests, ${kb(sum(shownLog).bytes)} kB), file: first trial ${first} ms (+${dropLog.length} requests, ${kb(sum(dropLog).bytes)} kB)`);
    }
    // the simulator, the page at /: what a stranger's browser asks for until the first moving picture (the page marks it, wms:moving; words/Page.js), and what is the largest thing
    for (const lang of ["en", "ko"]) for (const key of ["none", "4G", "slow"]) {
      if (key === "slow" && lang === "ko") continue; // the Korean file is 0.1 MB larger; the slow line is for one language
      net = NETWORKS[key]; log = []; busyUntil = 0;
      await send("Page.navigate", { url: "about:blank" }); await send("Network.clearBrowserCache");
      const t0 = Date.now();
      await send("Page.navigate", { url: `${origin}${PATHS.simulator}?lang=${lang}` });
      await waitFor("performance.getEntriesByName('wms:moving').length > 0", 240000);
      const moving = Date.now() - t0, movingLog = log.filter((e) => e.at <= t0 + moving);
      const marks = JSON.parse(await ev("JSON.stringify(performance.getEntriesByType('mark').filter((m) => m.name.indexOf('wms:') === 0).map((m) => [m.name.slice(4), Math.round(m.startTime)]).concat(performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)])))"));
      let quiet = Date.now(), seen = log.length;
      while (Date.now() - quiet < 1000) { await sleep(100); if (log.length !== seen) { seen = log.length; quiet = Date.now(); } }
      await send("Page.navigate", { url: "about:blank" });
      sight.push({ lang, network: net.name, moving: { ms: moving, ...sum(movingLog) }, quiet: sum(log), marks,
        files: movingLog.map((e) => ({ url: e.url, gzip: e.bytes, raw: e.raw })) });
      console.log(`3D ${lang} ${key}: first moving picture in ${moving} ms (${movingLog.length} requests, ${kb(sum(movingLog).bytes)} kB), marks ${marks.map(([n, t]) => n + " " + t).join(", ")}`);
    }
  } finally { await cdp.close(); server.close(); }
  fs.writeFileSync(path.join(OUT, "first-sight-3d.json"), JSON.stringify(sight, null, 1));
  fs.writeFileSync(path.join(OUT, "first-visit.json"), JSON.stringify(results, null, 1));
  const row = (r) => `| ${r.lang} | ${r.network} | ${r.shown.requests} | ${kb(r.shown.bytes)} | ${r.shown.ms} | ${r.idle.requests} | ${kb(r.idle.bytes)} | ${r.drop.requests} | ${kb(r.drop.bytes)} | ${r.drop.busyMs} | ${r.drop.firstTrialMs} |`;
  const first = results.find((r) => r.lang === "en" && r.network === "none"), by = (key) => (e) => e[key];
  const md = ["| language | network | requests until the example shows | kB (gzip) | ms | requests until the page is quiet | kB | requests for a dropped file | kB | ms until the page reacts | ms until the first trial |", "|---|---|---|---|---|---|---|---|---|---|---|", ...results.map(row), "",
    "The largest files of the English visit, as sent (gzip for text):", "", "| file | sent kB | raw kB |", "|---|---|---|",
    ...first.files.slice().sort((a, b) => by("gzip")(b) - by("gzip")(a)).slice(0, 12).map((e) => `| ${e.url} | ${kb(e.gzip)} | ${kb(e.raw)} |`)].join("\n");
  const srow = (r) => `| ${r.lang} | ${r.network} | ${r.moving.requests} | ${kb(r.moving.bytes)} | ${r.moving.ms} | ${r.marks.map(([n, t]) => n + " " + t).join(", ")} |`;
  const s1 = sight.find((r) => r.lang === "en" && r.network === "none");
  const md3 = ["", "The simulator (/), until the first moving picture:", "", "| language | network | requests | kB (gzip) | ms | marks (ms since the visit began) |", "|---|---|---|---|---|---|", ...sight.map(srow), "",
    "The largest files of the English visit, as sent:", "", "| file | sent kB | raw kB |", "|---|---|---|",
    ...s1.files.slice().sort((a, b) => b.gzip - a.gzip).slice(0, 10).map((e) => `| ${e.url} | ${kb(e.gzip)} | ${kb(e.raw)} |`)].join("\n");
  fs.writeFileSync(path.join(OUT, "first-visit.md"), md + "\n" + md3 + "\n");
  console.log("\n" + md + "\n" + md3);
})().catch((e) => { console.error(e); process.exit(1); });
