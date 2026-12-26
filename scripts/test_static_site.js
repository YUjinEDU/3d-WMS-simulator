#!/usr/bin/env node
"use strict";
// dist/ is a complete site for any static host, at the root of a host and under a sub-path such as /some-repo/.
//
// Serves dist/ with a plain static file server (no API, no fallback page, case-sensitive names, 404 for everything
// outside the sub-path, so a root-absolute address fails like it does on GitHub Pages) and asks for every file the
// page can ask for, found from the references themselves: the tags of index.html, the url() of the stylesheets, the
// worker and chunk names in the bundles, and the data files named in src/core/footwearLayout.js. Then it opens the four
// footwear depots through the loader of the browser against that server. No browser. Run after `npm run build`.
//   node scripts/test_static_site.js            check
//   node scripts/test_static_site.js --sizes    also print what a visitor downloads (raw, gzip)
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const L = require("../src/core/footwearLayout");
const { startStaticServer } = require("./lib/staticServer");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const showSizes = process.argv.includes("--sizes");
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, "golden", "footwear_layout_api.json"), "utf8")).depots;
if (!fs.existsSync(path.join(dist, "index.html"))) { console.error("dist/ is not built: run `npm run build` first."); process.exit(2); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };

// A host that serves files and nothing else.
function serve(prefix, requests) {
  const exact = (rel) => { // every segment must match a name in its directory with the same letters (Pages is case-sensitive)
    let dir = dist;
    for (const seg of rel.split("/")) {
      if (!seg || seg === "." || seg === ".." || !fs.existsSync(dir) || !fs.readdirSync(dir).includes(seg)) return null;
      dir = path.join(dir, seg);
    }
    return fs.statSync(dir).isFile() ? dir : null;
  };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      requests.push(url.pathname);
      let rel = url.pathname.startsWith(prefix) ? decodeURIComponent(url.pathname.slice(prefix.length)) : null;
      if (rel !== null && (rel === "" || rel.endsWith("/"))) rel += "index.html";
      const file = rel === null ? null : exact(rel);
      if (!file) { res.writeHead(404, { "content-type": "text/plain" }); res.end("not found"); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

const problems = [];
const fail = (msg) => problems.push(msg);

async function checkSite(prefix) {
  const requests = [];
  const { server, origin } = await serve(prefix, requests);
  const base = origin + prefix;
  const seen = new Map(); // url -> Buffer
  const get = async (url, from) => {
    if (seen.has(url)) return seen.get(url);
    const res = await fetch(url);
    if (!res.ok) { fail(`${prefix}: ${url.slice(origin.length)} -> ${res.status} (asked for by ${from})`); seen.set(url, null); return null; }
    const buf = Buffer.from(await res.arrayBuffer());
    seen.set(url, buf);
    return buf;
  };
  // a reference must stay relative to the page: no root-absolute address, no other host
  const resolve = (ref, from, fromUrl) => {
    if (/^(data:|#|mailto:|javascript:)/.test(ref)) return null;
    if (/^([a-z]+:)?\/\//i.test(ref)) { fail(`${from}: external address ${ref}`); return null; }
    if (ref.startsWith("/")) { fail(`${from}: root-absolute address ${ref}`); return null; }
    return new URL(ref, fromUrl).href;
  };
  try {
    // 1. the page
    const pending = []; // [address, asked for by, the page it belongs to]
    for (const page of PAGES) {
      const pageAddress = base + page, file = page + "index.html";
      const html = (await get(pageAddress, "the address of the page"))?.toString("utf8") ?? "";
      assert.ok(html.length, `${prefix}: no page ${file}`);
      // <base href>: the addresses of the page are the base's (3d/ says "../" and so uses the root's files)
      const baseTag = /<base\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i.exec(html);
      const pageUrl = baseTag ? new URL(baseTag[1] ?? baseTag[2] ?? baseTag[3], pageAddress).href : pageAddress;
      if (baseTag && /^([a-z]+:)?\/|^\//i.test(baseTag[1] ?? baseTag[2] ?? baseTag[3])) fail(`${file}: a base that is not relative`);
      // quoted or not: the build may minify the page and drop the quotes of an attribute
      const tags = [...html.matchAll(/<(?:link|script|img|source|video|audio|iframe)\b[^>]*?\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
      assert.ok(tags.length >= (FORWARD.has(page) ? 0 : 4), `found too few references in ${file}`);
      if (FORWARD.has(page)) { assert.ok(/location\.replace\(\s*["'`]\.\.\//.test(html), `${file}: no forward to the root`); assert.ok(!tags.length || tags.every((r) => r.startsWith("../")), `${file}: a forwarding page holds only a link to the root`); }
      for (const ref of tags) { const u = resolve(ref, file, pageUrl); if (u) pending.push([u, file, pageUrl]); }
    }
    // the answers and the example the answer page can ask for by name
    for (const f of ASK_FILES()) pending.push([base + f, "ask/page.js", base + "ask/"]);
    // the engine's worker and the warehouse data, at the addresses src/ask/engine/index.js makes from its own
    for (const f of ["ask/trial.js", "footwear.json", "cad_layout.json", "waves.json"]) pending.push([base + f, "ask/engine.js", base + "ask/"]);
    // the language files words.js writes into the 3D page (src/core/words/loader.js)
    for (const f of ["words-en.js", "words-ko.js"]) pending.push([base + f, "words.js", base + "3d/"]);
    // 2. what the page references, followed to the end
    for (let i = 0; i < pending.length; i++) {
      const [url, from, pageUrl] = pending[i];
      const buf = await get(url, from);
      if (!buf) continue;
      const name = url.slice(base.length);
      if (url.endsWith(".css")) {
        const css = buf.toString("utf8");
        const refs = [...css.matchAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/g)].map((m) => m[2]).concat([...css.matchAll(/@import\s+(["'])([^"']+)\1/g)].map((m) => m[2]));
        for (const ref of refs) { const u = resolve(ref, name, url); if (u) pending.push([u, name, pageUrl]); }
      }
      if (url.endsWith(".js")) {
        const js = buf.toString("utf8");
        // chunks: webpack asks o.e(<id>) and names the file with o.u
        const nameOf = /\.u=\(?(\w+)\)?=>([^,;}]+)/.exec(js);
        const ids = [...js.matchAll(/\.e\((\d+)\)/g)].map((m) => m[1]);
        if (ids.length && !nameOf) fail(`${name}: loads chunks but its chunk name function was not found`);
        for (const id of new Set(ids)) pending.push([new URL(new Function(nameOf[1], "return " + nameOf[2])(id), url).href, `${name} (chunk ${id})`, pageUrl]);
        if (/\.p="\/[^"]*"/.test(js) || /publicPath\s*[:=]\s*["']\//.test(js)) fail(`${name}: a fixed root-absolute public path`);
        // literal addresses: fetch("x.json"), new Worker("x.js")
        for (const m of js.matchAll(/(?:fetch|new Worker|importScripts)\(\s*"([^"]+)"/g)) { const u = resolve(m[1], name, pageUrl); if (u) pending.push([u, `${name} (${m[0].slice(0, 30)}...)`, pageUrl]); }
        // anything else that is spelled like a file of the site and is not there (a font, a texture, a model)
        for (const m of js.matchAll(/["']([\w-]+(?:\/[\w.-]+)*\.(?:json|js|css|jpg|jpeg|png|webp|svg|gif|woff2?|ttf|obj|mtl|glb|gltf|mp3|wav|ogg|ico))["']/g)) {
          const file = m[1];
          if (/^(three|\.\/|\.\.)/.test(file) || file.includes("node_modules") || (ENGINE_BUNDLES.includes(name) && ENGINE_NAMES.has(file))) continue;
          if (!fs.existsSync(path.join(dist, file)) && !fs.existsSync(path.join(dist, path.dirname(name), file))) fail(`${name}: spells a file "${file}" that dist/ does not have (add it, or if it is not a request of an engine bundle add it to ENGINE_NAMES with the reason)`);
        }
      }
    }
    // 3a. the licence texts that must travel with the files
    for (const f of ["LICENSE.txt", "NOTICE.md", "licenses/three.txt", "type/LICENSE.txt"]) await get(base + f, "the licences");
    // 3. the data the code names (constants of the one module the page and the worker read)
    const data = [L.FILES.base, L.FILES.cad, L.FILES.waves, ...L.STRATEGIES.map(L.FILES.strategy), ...L.FILES.worker.map((n) => n + ".json")];
    for (const f of data) await get(base + f, "src/core/footwearLayout.js");
    // 4. the four depots, opened the way the browser opens them, from this server
    for (const id of L.depotIds()) {
      const layout = await L.loadFootwearLayout(id, async (name) => JSON.parse((await get(base + name, "loader")).toString("utf8")));
      // what the engine receives is what JSON text would have given it (no "-0", no undefined), as it was through /api
      try { assert.deepStrictEqual(layout, JSON.parse(JSON.stringify(layout))); } catch (e) { fail(`${prefix}: ${id} from dist/ holds something JSON text would change`); }
      const body = Buffer.from(JSON.stringify(layout), "utf8");
      if (crypto.createHash("sha256").update(body).digest("hex") !== recorded[id].sha256) fail(`${prefix}: ${id} from dist/ differs from the recorded /api answer`);
    }
    const waves = JSON.parse(seen.get(base + L.FILES.waves).toString("utf8"));
    for (const key of ["waves", "skus", "demand", "pickLines"]) if (!(key in waves)) fail(`waves.json has no "${key}"`);
    for (const p of requests) {
      if (!p.startsWith(prefix)) fail(`${prefix}: request outside the sub-path ${p}`);
      if (/\/api(\/|$)/i.test(p)) fail(`${prefix}: request to an API ${p}`);
    }
    const sizes = [...seen.entries()].filter(([, b]) => b).map(([u, b]) => [u.slice(base.length) || "(page)", b]);
    return { sizes, files: seen.size };
  } finally { server.close(); }
}

// The pages a visitor can open, as folders of dist/: the answer page at the root (the front door; its files are in ask/), the 3D page in 3d/, and ask/, which forwards to the root.
const PAGES = ["", "3d/", "ask/"];
const FORWARD = new Set(["ask/"]);
// answers/<name>.json for every answer, and the examples: page.js puts these names together, so no scan finds them.
const ASK_FILES = () => fs.readdirSync(path.join(root, "src/ask/answers")).filter((f) => f.endsWith(".json")).map((f) => "ask/answers/" + f)
  .concat(fs.readdirSync(path.join(root, "src/ask/examples")).map((f) => "ask/examples/" + f));

// Names the scan of the bundles may meet that are not requests of the page. Each with its reason.
const ENGINE_BUNDLES = ["ask/engine.js", "ask/trial.js"];
// the answer page's engine (ask/engine.js, ask/trial.js) is the lab's own code: lab/lib/engine.js lists the files that shape
// a run (SHAPING, hashed at build time, never read by the page; read here from engine.js so the list cannot go stale), and the
// rest are names in its messages, not addresses
const SHAPING = JSON.parse(/const SHAPING = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(root, "lab/lib/engine.js"), "utf8"))[1].replace(/\s+/g, " "));
const ENGINE_NAMES = new Set([...SHAPING,
  "policy.js", "my-policy.js", // lab/lib/policy.js and spec.js: the name of a researcher's own policy file in a message
  "index.js", // scripts/model_version.js: how a folder's file is found on disk (not run on the page)
]);

// `npm start` (serve.js) serves the files of dist/ and nothing else: no API, nothing outside dist/.
async function localServer() {
  const { origin, stop } = await startStaticServer();
  try {
    for (const f of ["index.html", "footwear-base.json", "type/pretendard.css"]) {
      const res = await fetch(`${origin}/${f}`);
      if (!res.ok || !Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(path.join(dist, f)))) fail(`serve.js does not serve ${f} as it is in dist/`);
    }
    const front = await (await fetch(origin + "/")).text();
    if (!front.includes("<title") || !front.includes("ask/page.js")) fail("serve.js: / is not the answer page");
    if (!(await (await fetch(origin + "/3d/")).text()).includes("<title")) fail("serve.js: /3d/ is not the 3D page");
    const bare = await fetch(origin + "/3d?lang=ko", { redirect: "manual" });
    if (bare.status !== 301 || bare.headers.get("location") !== "/3d/?lang=ko") fail(`serve.js: /3d?lang=ko is answered with ${bare.status} ${bare.headers.get("location")}, not a redirect to /3d/?lang=ko`);
    for (const bad of ["/api/GetDepots", "/package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/nope.json"]) {
      const res = await fetch(origin + bad);
      if (res.status !== 404) fail(`serve.js answers ${bad} with ${res.status}, not 404`);
    }
  } finally { stop(); }
}

// The two pages lead to each other with a link that is relative: the 3D page (3d/, base "../") to "./", the answer page (page.js) to 3d/ from its script's address.
function pageLinks() {
  const threeD = fs.readFileSync(path.join(dist, "3d/index.html"), "utf8");
  if (!/<a\b[^>]*\bhref=["']?\.\/["']?[ >]/.test(threeD)) fail("3d/index.html has no link to the answer page (href=\"./\")");
  const page = fs.readFileSync(path.join(dist, "ask/page.js"), "utf8");
  if (/new URL\(\s*["']\.\.\/3d\/["']\s*,/.test(page)) return;
  // product-screen writes this link; until its change is merged page.js still has the old address, which at the root leads to the page itself
  if (/threeD:\s*["']\.\.\/index\.html["']/.test(page)) console.log("NOTE ask/page.js still links to ../index.html: expected new URL(\"../3d/\", <script address>) (the answer page's change, not merged yet)");
  else fail("ask/page.js: the link to the 3D page is not new URL(\"../3d/\", <script address>)");
}

// One language per visit (docs/design/languages.md): words.js writes the tag of the file of the visit before app.js, the file holds that language's table
// (English also the Korean stored.* sentences), and neither bundle holds a table.
function languageFiles() {
  const vm = require("vm");
  const { tables, resolveLang } = require("../src/core/words");
  const page = fs.readFileSync(path.join(dist, "3d/index.html"), "utf8");
  const at = (n) => page.search(new RegExp(`<script[^>]*\\bsrc=["']?${n}\\.js`));
  if (at("words") < 0 || at("words") > at("app")) fail("3d/index.html: words.js must be a script before app.js");
  const loader = fs.readFileSync(path.join(dist, "words.js"), "utf8");
  for (const [search, stored, browser, want] of [["?lang=ko", null, ["en"], "ko"], ["?lang=en", "ko", ["ko"], "en"], ["", "ko", ["en"], "ko"], ["", null, ["ko-KR"], "ko"], ["", null, ["fr", "en"], "en"], ["", null, [], "en"]]) {
    const written = [];
    const ctx = { document: { currentScript: { src: "https://host.example/some-repo/words.js" }, write: (s) => written.push(s) }, location: { search }, navigator: { languages: browser, language: browser[0] }, localStorage: { getItem: () => stored }, URL };
    vm.runInNewContext(loader, ctx);
    const wanted = resolveLang({ search, stored, browser });
    if (wanted !== want) fail(`test: resolveLang ${search} is ${wanted}, not ${want}`);
    if (written.join("") !== `<script src="https://host.example/some-repo/words-${want}.js"></script>`) fail(`words.js with ${JSON.stringify({ search, stored, browser })} wrote ${written.join("")}, expected the ${want} file next to it`);
  }
  const run = (file) => { const self = {}; self.self = self; vm.runInNewContext(fs.readFileSync(path.join(dist, file), "utf8"), self); return self.__wmsWords; };
  const en = run("words-en.js"), ko = run("words-ko.js");
  const storedKeys = Object.keys(tables.ko).filter((k) => k.startsWith("stored."));
  if (JSON.stringify(en.en) !== JSON.stringify(tables.en)) fail("words-en.js: the English table differs from en.js");
  if (JSON.stringify(Object.keys(en.ko)) !== JSON.stringify(storedKeys) || storedKeys.some((k) => en.ko[k] !== tables.ko[k])) fail("words-en.js: the Korean part must be the stored.* sentences of ko.js, and only them");
  if (JSON.stringify(ko.ko) !== JSON.stringify(tables.ko) || ko.en !== undefined) fail("words-ko.js: must hold the whole Korean table and no English");
  for (const bundle of ["app.js", "comparison.js"]) {
    const js = fs.readFileSync(path.join(dist, bundle), "utf8");
    // the longest few texts of each table are in a bundle only if the table is (the Korean the engine stores is in the code anyway, so stored.* is left out)
    const longest = (table, skip) => Object.entries(table).filter(([k, v]) => typeof v === "string" && !skip(k)).sort((a, b) => b[1].length - a[1].length).slice(0, 5).map(([, v]) => JSON.stringify(v).slice(1, -1));
    const inside = [...longest(tables.en, () => false), ...longest(tables.ko, (k) => k.startsWith("stored."))].filter((s) => js.includes(s));
    if (inside.length) fail(`${bundle} still holds words: ${inside[0].slice(0, 50)}`);
  }
}

function workflowChecks() {
  const dir = path.join(root, ".github", "workflows");
  const pages = path.join(dir, "pages.yml");
  if (!fs.existsSync(pages)) { fail(".github/workflows/pages.yml is missing"); return; }
  const text = fs.readFileSync(pages, "utf8").replace(/\r\n/g, "\n"); // a Windows checkout has CRLF
  const on = /^on:\s*\n((?:[ \t]+.*\n|\s*\n)+)/m.exec(text);
  if (!on) { fail("pages.yml: no `on:` block"); return; }
  const triggers = [...on[1].matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1]);
  if (triggers.join() !== "workflow_dispatch") fail(`pages.yml starts from ${triggers.join(", ") || "nothing"}; it must start by hand only (workflow_dispatch)`);
  for (const f of fs.readdirSync(dir)) {
    if (f !== "pages.yml" && /deploy-pages|upload-pages-artifact|configure-pages/.test(fs.readFileSync(path.join(dir, f), "utf8"))) fail(`${f} publishes to Pages; only pages.yml may, and only by hand`);
  }
  if (!/actions\/deploy-pages/.test(text) || !/actions\/upload-pages-artifact/.test(text) || !/npm run build/.test(text)) fail("pages.yml must build, upload and deploy");
}

(async () => {
  let last;
  for (const prefix of ["/", "/some-repo/", "/a-user/Some_Repo.v2/"]) {
    const before = problems.length;
    try { last = await checkSite(prefix); console.log(`${problems.length === before ? "PASS" : "FAIL"} ${prefix}: ${last.files} files asked for, ${problems.length - before} problem(s)`); }
    catch (e) { fail(`${prefix}: ${e.message}`); }
  }
  workflowChecks();
  pageLinks();
  try { languageFiles(); } catch (e) { fail("language files: " + e.message); }
  try { await localServer(); } catch (e) { fail("serve.js: " + e.message); }
  if (showSizes && last) {
    const gz = (b) => zlib.gzipSync(b, { level: 9 }).length;
    const rows = last.sizes.filter(([n]) => !n.startsWith("type/woff2")).map(([n, b]) => [n, b.length, gz(b)]);
    const fonts = last.sizes.filter(([n]) => n.startsWith("type/woff2"));
    console.log("\nfile".padEnd(34) + "raw".padStart(12) + "gzip".padStart(12));
    for (const [n, r, g] of rows.sort((a, b) => b[1] - a[1])) console.log(n.padEnd(33) + String(r).padStart(12) + String(g).padStart(12));
    console.log(`(${fonts.length} font subsets, ${fonts.reduce((s, [, b]) => s + b.length, 0)} bytes in all; a page loads only those its text needs)`);
  }
  for (const p of problems) console.log("FAIL", p);
  console.log(problems.length ? `${problems.length} problem(s)` : "static site: all passed");
  process.exit(problems.length ? 1 : 0);
})();
