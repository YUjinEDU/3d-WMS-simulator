#!/usr/bin/env node
"use strict";
// scripts/check_published.js against dist/ served the way GitHub Pages serves it, under a sub-path on a local port (no browser, no simulator, one process): the whole site
// must be found whole, and each fault a publication can have must be found, by its name. Run after `npm run build`; WMS_TEST_DIST=<folder> tests another build.
//   node scripts/test_check_published.js
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { checkPublished } = require("./check_published");

const root = path.join(__dirname, "..");
const dist = process.env.WMS_TEST_DIST ? path.resolve(process.env.WMS_TEST_DIST) : path.join(root, "dist");
if (!fs.existsSync(path.join(dist, "index.html"))) { console.error("dist/ is not built: run `npm run build` first."); process.exit(2); }
const PREFIX = "/3d-WMS-simulator/";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".csv": "text/csv; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8" };

// A host that serves the files of dist/ and nothing else, case-sensitive, 404.html with the status 404 for an address that is not a file. `fault(rel, file, page)` may change one answer (page() is the text of the page, as published):
// return null to serve as it is, or { status, type, body } to answer something else.
// publish: the pages as a build for Pages writes them (PAGES_BASE_URL: the picture, og:url and canonical, and the links of 404.html, in whole addresses under the site), made here from the
// plain build, so that the check of a published site is tried too without a second build.
function host(fault = () => null, publish = false) {
  let site = "";
  const published = (rel, html) => {
    if (rel === "index.html" || rel === "ask/index.html") { const dir = rel === "index.html" ? "" : "ask/"; return html.replace(/(og:image content=)(?:\.\.\/)?og\.jpg/, `$1${site}og.jpg`).replace("</head>", `<meta property=og:url content=${site}${dir}><link rel=canonical href=${site}${dir}></head>`); }
    if (rel === "404.html") return html.replace(/href=(["']?)\//g, (m, q) => `href=${q}${site}`);
    return html;
  };
  const exact = (rel) => { let dir = dist; for (const seg of rel.split("/")) { if (!seg || !fs.existsSync(dir) || !fs.readdirSync(dir).includes(seg)) return null; dir = path.join(dir, seg); } return fs.statSync(dir).isFile() ? dir : null; };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      let rel = url.pathname.startsWith(PREFIX) ? decodeURIComponent(url.pathname.slice(PREFIX.length)) : null;
      if (rel !== null && (rel === "" || rel.endsWith("/"))) rel += "index.html";
      const file = rel === null ? null : exact(rel), changed = rel === null ? null : fault(rel, file, () => { const html = fs.readFileSync(exact(rel) || exact("404.html"), "utf8"); return publish ? published(rel, html) : html; });
      if (changed) { res.writeHead(changed.status ?? 200, { "content-type": changed.type ?? "text/plain" }); res.end(changed.body ?? ""); return; }
      if (!file) { const nf = exact("404.html"); res.writeHead(404, { "content-type": "text/html; charset=utf-8" }); res.end(nf ? (publish ? published("404.html", fs.readFileSync(nf, "utf8")) : fs.readFileSync(nf)) : "not found"); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      if (publish && path.extname(file) === ".html") res.end(published(rel, fs.readFileSync(file, "utf8"))); else fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, published: () => site, address: (site = `http://127.0.0.1:${server.address().port}${PREFIX}`) }));
  });
}

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ": " + detail}`); if (!ok) failures++; };
const text = (r) => r.lines.filter((l) => !l.ok).map((l) => l.text + " " + l.items.join(" ")).join("\n");
const dist0 = (rel) => fs.readFileSync(path.join(dist, rel), "utf8");
const stampOf = /commit:"([0-9a-f]+)"/.exec(dist0("app.js"))[1];

(async () => {
  // 1. the whole site, found whole (and fast)
  {
    const { server, address } = await host(() => null, true);
    try {
      const r = await checkPublished(address, { dist, commit: stampOf });
      check("the whole site is found whole", r.problems === 0, text(r));
      check("a minute is enough", r.seconds < 60, `${r.seconds} s`);
      check("it asks for the files of the build, not a few", r.files >= fs.readdirSync(dist, { recursive: true }).filter((f) => fs.statSync(path.join(dist, f)).isFile()).length, `${r.files} addresses`);
      for (const word of ["the simulator", "the people page", "forwards", "a missing address", "?lang=ko", "scripts", "workers", "styles", "fonts", "images", "data", "link preview", "build stamp", "another origin"]) check(`a line for: ${word}`, r.lines.some((l) => l.text.includes(word)), "missing");
      const wrongCommit = await checkPublished(address, { dist, commit: "0123456789abcdef" });
      check("another commit is found", !wrongCommit.lines.find((l) => l.text.startsWith("build stamp")).ok, "not found");
      const short = await checkPublished(address, { dist, commit: stampOf.slice(0, 7) });
      check("a short sha is enough", short.lines.find((l) => l.text.startsWith("build stamp")).ok, text(short));
    } finally { server.close(); }
  }
  // 2. each fault, by its name
  const faults = [
    ["a missing worker", (rel) => (rel === "ask/trial.js" ? { status: 404 } : null), /ask\/trial\.js: 404/],
    ["a missing day (the 3D view of the answer)", (rel) => (rel === "ask/days/why.json" ? { status: 404 } : null), /ask\/days\/why\.json: 404/],
    ["a missing example csv", (rel) => (rel === "ask/examples/footwear-2023-01-12.csv" ? { status: 404 } : null), /footwear-2023-01-12\.csv: 404/],
    ["a missing chunk of the 3D page", (rel) => (/^\d+\.js$/.test(rel) ? { status: 404 } : null), /\d+\.js: 404/],
    ["a missing font", (rel) => (rel.endsWith(".woff2") && rel.includes("subset.0.") ? { status: 404 } : null), /woff2: 404/],
    ["a script that is a page (the host's fallback answers 200)", (rel) => (rel === "app.js" ? { status: 200, type: "text/html", body: "<html>" } : null), /app\.js: content type text\/html/],
    ["a json with the wrong content type", (rel) => (rel === "waves.json" ? { type: "text/html", body: fs.readFileSync(path.join(dist, rel), "utf8") } : null), /waves\.json: content type text\/html/],
    ["a json that is cut", (rel) => (rel === "ask/days/example.json" ? { type: "application/json", body: dist0(rel).slice(0, 200) } : null), /example\.json: (does not parse|\d+ bytes)/],
    ["an empty style", (rel) => (rel === "page.css" ? { type: "text/css", body: "" } : null), /page\.css: empty/],
    ["a missing address answered with 200", (rel, file) => (!file && /^no-such-page/.test(rel) ? { status: 200, type: "text/html", body: "<title>x</title>" } : null), /a missing address: status 200/],
    ["a simulator that is not there", (rel) => (rel === "index.html" ? { status: 404 } : null), /the simulator .*: 404/],
    ["a forwarding page that does not forward", (rel) => (rel === "3d/index.html" ? { type: "text/html", body: "<title>x</title><p>hi</p>" } : null), /does not forward/],
    ["the og:image gone", (rel) => (rel === "og.jpg" ? { status: 404 } : null), /og\.jpg/],
    ["a licence gone", (rel) => (rel === "licenses/three.txt" ? { status: 404 } : null), /licenses\/three\.txt: 404/],
    ["a page cut short", (rel) => (rel === "ask/index.html" ? { type: "text/html", body: dist0(rel).slice(0, 700) } : null), /people page \/ask\/: |ask\/index\.html/],
  ];
  for (const [name, fault, expect] of faults) {
    const { server, address } = await host(fault, true);
    try {
      const r = await checkPublished(address, { dist });
      const t = text(r);
      check(`found: ${name}`, r.problems > 0 && expect.test(t), t.slice(0, 300) || "nothing was found");
    } finally { server.close(); }
  }
  // 2b. the preview and the 404 page of a publication
  for (const [name, rel, change, expect] of [
    ["og:image of another site", "index.html", (h) => h.replace(/og:image content=[^ >]+/, "og:image content=https://other.example/og.jpg"), /og:image is https:\/\/other\.example\/og\.jpg, not under/],
    ["a canonical that is not the page", "ask/index.html", (h) => h.replace(/rel=canonical href=\S+?>/, "rel=canonical href=https://other.example/ask/>"), /canonical is https:\/\/other\.example/],
    ["og:url of another page", "index.html", (h) => h.replace(/og:url content=\S+?>/, (m) => m.replace(/\/>$/, "/ask/>").replace(/\/3d-WMS-simulator\/>$/, "/3d-WMS-simulator/ask/>")), /og:url is .*the page is/],
    ["a 404 page with relative links", "404.html", (h) => h.replace(/href=(["']?)https?:\/\/[^/]+\/3d-WMS-simulator\//g, "href=$1../"), /404\.html: \.\.\/ is relative/],
    ["a 404 page whose way back is another site", "404.html", (h) => h.replace(/href=(["']?)https?:\/\/[^/]+\/3d-WMS-simulator\/ask\//, "href=$1https://other.example/ask/"), /404\.html: https:\/\/other\.example\/ask\/ is not under/],
  ]) {
    const { server, address } = await host((r, file, page) => (r === rel || (rel === "404.html" && r.startsWith("no-such")) ? { type: "text/html", status: rel === "404.html" ? (r === rel ? 200 : 404) : 200, body: change(page()) } : null), true);
    try {
      const r = await checkPublished(address, { dist });
      const t = text(r);
      check(`found: ${name}`, r.problems > 0 && expect.test(t), t.slice(0, 300) || "nothing was found");
    } finally { server.close(); }
  }
  // a build made on Windows has other line ends than the site's: not a fault, whichever side has them (one byte a line is 6 % of ask/answers/partial.json)
  for (const [name, end] of [["the site's lines end in LF", "\n"], ["the site's lines end in CR LF", "\r\n"]]) {
    const { server, address } = await host((rel) => (rel === "ask/answers/partial.json" ? { type: "application/json", body: dist0(rel).replace(/\r?\n/g, end) } : null), true);
    try { const r = await checkPublished(address, { dist }); check(`no fault: ${name}`, r.problems === 0, text(r)); } finally { server.close(); }
  }
  // a plain local build (no address stamped) is tolerated on a local port, and only there: the check of the real site wants whole addresses
  {
    const { server, address } = await host(() => null, false);
    try { const r = await checkPublished(address, { dist }); check("a build made without an address passes on a local port", r.problems === 0, text(r)); } finally { server.close(); }
  }
  // 3. another origin: a page that asks for a script from elsewhere
  {
    const html = dist0("index.html").replace("</body>", "<script src=https://cdn.example.com/x.js></script></body>");
    const { server, address } = await host((rel) => (rel === "index.html" ? { type: "text/html", body: html } : null));
    try {
      const r = await checkPublished(address, { dist }), l = r.lines.find((x) => x.text.startsWith("nothing is asked"));
      check("found: a script from another origin", !l.ok && l.items.join(" ").includes("cdn.example.com"), JSON.stringify(l));
    } finally { server.close(); }
  }
  // 4. an address that is not a site
  {
    const r = await checkPublished("http://127.0.0.1:9/nothing/", { timeout: 2 });
    check("a host that does not answer is found, not a crash", r.problems > 0 && r.lines[0].text.includes("no answer"), text(r).slice(0, 200));
  }
  if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
  console.log("\ncheck_published: all passed");
})().catch((e) => { console.error(e); process.exit(1); });
