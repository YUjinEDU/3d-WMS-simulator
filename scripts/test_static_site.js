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
//   node scripts/test_static_site.js --no-public  without the second build below (a minute less)
// Then the dry run of .github/workflows/pages.yml: dist/ built as the workflow builds it (PAGES_BASE_URL set to an address with a sub-path), into a folder of its own, served
// under that sub-path, and the same checks run on it, with every absolute address of the pages required to be the site's. With PAGES_BASE_URL set in the environment (what
// pages.yml does for its own test step) the dist/ that was built is that build, and only the sub-path of the address is served.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const L = require("../src/core/footwearLayout");
const { startStaticServer } = require("./lib/staticServer");

const root = path.join(__dirname, "..");
const dist = process.env.WMS_TEST_DIST ? path.resolve(process.env.WMS_TEST_DIST) : path.join(root, "dist");
// the public address of the site this build was made for (a build with PAGES_BASE_URL), or null: a build whose addresses are all relative
const PUBLIC = process.env.PAGES_BASE_URL ? require("./lib/pagesMeta").siteFrom(process.env.PAGES_BASE_URL) : null;
const showSizes = process.argv.includes("--sizes");
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, "golden", "footwear_layout_api.json"), "utf8")).depots;
if (!fs.existsSync(path.join(dist, "index.html"))) { console.error("dist/ is not built: run `npm run build` first."); process.exit(2); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };

// The tags of a page's <head>: every <meta> and <link> with its attributes, quoted or not (the build minifies the page and may drop the quotes)
function headTags(html) {
  const head = (/<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html) || [, ""])[1];
  return [...head.matchAll(/<(meta|link)\b([^>]*)>/gi)].map((m) => Object.fromEntries([["tag", m[1].toLowerCase()], ...[...m[2].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map((a) => [a[1].toLowerCase(), a[2] ?? a[3] ?? a[4]])]));
}
// width and height of a JPEG or PNG, read from its header
function imageSize(buf) {
  if (buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG") return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf[0] === 0xff && buf[1] === 0xd8) for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
const PREVIEW_LIMIT = 300 * 1024; // the picture of a link preview: under 300 kB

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

// What a link to the page shows: a title, a description, and a picture that is there, under 300 kB, of the size it says, found from the address of the page
// (relative in this build; the address that is stamped in the build for Pages is tested below, stampTests)
async function previewOf(page, html, pageAddress, base, get, prefix) {
  const where = `${prefix} ${page || "/"}`;
  const meta = headTags(html), og = (k) => meta.find((m) => m.property === "og:" + k)?.content;
  const named = (n) => meta.find((m) => m.name === n)?.content;
  const title = /<title\b[^>]*>([^<]+)<\/title>/i.exec(html)?.[1].trim();
  if (!title) fail(`${where}: no <title>`);
  const description = named("description");
  if (!description || description.length < 60 || description.length > 200) fail(`${where}: the description must be 60 to 200 characters (it is ${description ? description.length : "missing"})`);
  if (og("title") !== title) fail(`${where}: og:title is not the title of the page`);
  if (og("description") !== description) fail(`${where}: og:description is not the description`);
  if (og("type") !== "website") fail(`${where}: og:type`);
  if (!og("site_name")) fail(`${where}: og:site_name`);
  if (named("twitter:card") !== "summary_large_image") fail(`${where}: twitter:card`);
  const image = og("image");
  if (!image) { fail(`${where}: no og:image`); return; }
  // relative: from the page's own address, never from its <base>; a program that reads the preview does not know the base either
  // absolute: the build was given PAGES_BASE_URL (pages.yml); the picture is then the file of this build under that address
  const stamped = PUBLIC;
  if (stamped) {
    for (const m of meta) for (const [k, v] of Object.entries(m)) if (/^https?:\/\//i.test(v) && !v.startsWith(stamped)) fail(`${where}: ${k}="${v}" is an address outside the site ${stamped}`);
    const canonical = meta.find((m) => m.rel === "canonical")?.href;
    if (canonical !== stamped + page) fail(`${where}: canonical is ${canonical}, expected ${stamped + page}`);
  } else if (meta.some((m) => m.rel === "canonical" || m.property === "og:url")) fail(`${where}: a canonical or og:url address in a build that was given no PAGES_BASE_URL`);
  let url;
  if (/^https?:/i.test(image)) {
    if (!stamped || !image.startsWith(stamped)) { fail(`${where}: the picture ${image} is absolute but not under PAGES_BASE_URL${stamped ? " " + stamped : " (not set)"}`); return; }
    if (og("url") !== stamped + page) fail(`${where}: og:url is ${og("url")}, expected ${stamped + page}`);
    url = base + image.slice(stamped.length);
  } else url = new URL(image, pageAddress).href;
  const buf = await get(url, `og:image of ${where}`);
  if (!buf) return;
  if (buf.length >= PREVIEW_LIMIT) fail(`${where}: the preview picture is ${buf.length} bytes, the limit is ${PREVIEW_LIMIT}`);
  const size = imageSize(buf);
  if (!size || size.join("x") !== `${og("image:width")}x${og("image:height")}` || size.join("x") !== "1200x630") fail(`${where}: the picture is ${size ? size.join("x") : "not a JPEG or PNG"}, og:image:width/height say ${og("image:width")}x${og("image:height")}, 1200x630 is what link previews want`);
  if (og("image:type") !== (buf[0] === 0xff ? "image/jpeg" : "image/png")) fail(`${where}: og:image:type does not match the file`);
  if (!og("image:alt")) fail(`${where}: og:image:alt`);
  if (!url.startsWith(base)) fail(`${where}: the picture is outside the site (${url})`);
}

// The sign of the site: an SVG for the tab, a 180 px PNG for the home screen of a phone (not on the page that only forwards), both files of this build
async function iconsOf(page, html, pageUrl, get, prefix) {
  const where = `${prefix} ${page || "/"}`, links = headTags(html).filter((m) => m.tag === "link" && /icon/.test(m.rel || ""));
  const svg = links.find((m) => m.rel === "icon" && m.type === "image/svg+xml"), touch = links.find((m) => m.rel === "apple-touch-icon");
  if (!svg) fail(`${where}: no <link rel="icon" type="image/svg+xml">`);
  else { const b = await get(new URL(svg.href, pageUrl).href, `the sign of ${where}`); if (b && !/<svg\b/.test(b.toString("utf8"))) fail(`${where}: the sign is not an SVG`); }
  if (FORWARD.has(page)) return;
  if (!touch) { fail(`${where}: no apple-touch-icon`); return; }
  const b = await get(new URL(touch.href, pageUrl).href, `the home screen icon of ${where}`);
  const size = b && imageSize(b);
  if (b && (!size || size.join("x") !== "180x180" || b[0] !== 0x89)) fail(`${where}: apple-touch-icon is ${size ? size.join("x") : "not a PNG"}, not a 180x180 PNG`);
}

// 404.html: for any address that is not a file, at that address, so it has to be self-contained and its links cannot be relative
async function notFoundPage(base, get, prefix) {
  const buf = await get(base + "404.html", "the host's page for a missing address");
  if (!buf) return;
  const html = buf.toString("utf8");
  if (!/<title\b[^>]*>[^<]+<\/title>/i.test(html)) fail(`${prefix} 404.html: no title`);
  if (/\b(?:src)=/i.test(html) || headTags(html).some((m) => m.tag === "link" && m.rel !== "canonical" && !/icon/.test(m.rel || ""))) fail(`${prefix} 404.html: a script, picture or stylesheet to load; it must be self-contained`);
  // its sign is the site's own, by an address that does not depend on where the page is shown
  const icons = headTags(html).filter((m) => m.tag === "link" && /icon/.test(m.rel || ""));
  if (icons.length < 2) fail(`${prefix} 404.html: no sign (icon and apple-touch-icon)`);
  for (const m of icons) if (!/^(\/|https?:\/\/)/.test(m.href)) fail(`${prefix} 404.html: the sign ${m.href} is relative, so it breaks at any other depth`);
  const links = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
  if (!links.length) fail(`${prefix} 404.html: no way back`);
  for (const l of links) if (!/^(\/|https?:\/\/)/.test(l)) fail(`${prefix} 404.html: the link ${l} is relative, so it breaks at any other depth`);
  // the host shows this page at any address, so its links and its sign are the site's own: the public address, or the root of a host that was told none
  const own = PUBLIC || "/";
  for (const a of [...links, ...icons.map((m) => m.href)]) if (!a.startsWith(own)) fail(`${prefix} 404.html: ${a} is not under ${own}`);
}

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
      // <base href>: the addresses of the page are the base's (no page has one now; a page that has one must say a relative address)
      const baseTag = /<base\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i.exec(html);
      const pageUrl = baseTag ? new URL(baseTag[1] ?? baseTag[2] ?? baseTag[3], pageAddress).href : pageAddress;
      if (baseTag && /^([a-z]+:)?\/|^\//i.test(baseTag[1] ?? baseTag[2] ?? baseTag[3])) fail(`${file}: a base that is not relative`);
      // quoted or not: the build may minify the page and drop the quotes of an attribute
      // the canonical address is the public one, stamped by the build for Pages: it is not a file the page loads
      const tags = [...html.replace(/<link\b[^>]*\brel=["']?canonical["']?[^>]*>/gi, "").matchAll(/<(?:link|script|img|source|video|audio|iframe)\b[^>]*?\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
      assert.ok(tags.length >= (FORWARD.has(page) ? 0 : 4), `found too few references in ${file}`);
      if (FORWARD.has(page)) { assert.ok(/location\.replace\(\s*["'`]\.\.\//.test(html), `${file}: no forward to the root`); assert.ok(!tags.length || tags.every((r) => r.startsWith("../")), `${file}: a forwarding page holds only a link to the root`); }
      for (const ref of tags) { const u = resolve(ref, file, pageUrl); if (u) pending.push([u, file, pageUrl]); }
      if (!FORWARD.has(page)) await previewOf(page, html, pageAddress, base, get, prefix);
      await iconsOf(page, html, pageUrl, get, prefix);
    }
    await notFoundPage(base, get, prefix);
    // the answers and the example the answer page can ask for by name
    for (const f of ASK_FILES()) pending.push([base + f, "ask/page.js", base + "ask/"]);
    // the engine's worker and the warehouse data, at the addresses src/ask/engine/index.js makes from its own
    for (const f of ["ask/trial.js", "footwear.json", "cad_layout.json", "waves.json"]) pending.push([base + f, "ask/engine.js", base + "ask/"]);
    // the language files words.js writes into the simulator (src/core/words/loader.js)
    for (const f of ["words-en.js", "words-ko.js"]) pending.push([base + f, "words.js", base]);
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
    const data = [L.FILES.base, L.FILES.cad, L.FILES.waves, L.FILES.wavesFirst, ...L.STRATEGIES.map(L.FILES.strategy), ...L.FILES.worker.map((n) => n + ".json")];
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
    // the welcome's file: the first day of waves.json, the rest of it whole (src/core/footwearLayout.js firstDay)
    const first = JSON.parse(seen.get(base + L.FILES.wavesFirst).toString("utf8"));
    if (!first.waves.length || first.waves.length >= waves.waves.length) fail(`${L.FILES.wavesFirst} holds ${first.waves.length} of the ${waves.waves.length} waves: it must be the first day only`);
    if (JSON.stringify(first.waves) !== JSON.stringify(waves.waves.slice(0, first.waves.length))) fail(`${L.FILES.wavesFirst}: its waves are not the first of waves.json`);
    if (first.waves.some((w) => String(w[1]).slice(0, 10) !== String(first.waves[0][1]).slice(0, 10)) || String(waves.waves[first.waves.length][1]).slice(0, 10) === String(first.waves[0][1]).slice(0, 10)) fail(`${L.FILES.wavesFirst}: not exactly one day`);
    for (const key of Object.keys(waves)) if (key !== "waves" && JSON.stringify(first[key]) !== JSON.stringify(waves[key])) fail(`${L.FILES.wavesFirst}: "${key}" differs from waves.json`);
    for (const p of requests) {
      if (!p.startsWith(prefix)) fail(`${prefix}: request outside the sub-path ${p}`);
      if (/\/api(\/|$)/i.test(p)) fail(`${prefix}: request to an API ${p}`);
    }
    const sizes = [...seen.entries()].filter(([, b]) => b).map(([u, b]) => [u.slice(base.length) || "(page)", b]);
    return { sizes, files: seen.size };
  } finally { server.close(); }
}

// The pages a visitor can open, as folders of dist/: the simulator at the root, the people page ("My orders") in ask/ (its files are there too), and 3d/, which forwards to the root.
const PAGES = ["", "ask/", "3d/"];
const FORWARD = new Set(["3d/"]);
// answers/<name>.json for every answer, the examples, and the words of each language (page.js loads words.<lang>.js itself):
// page.js puts these names together, so no scan finds them.
const ASK_FILES = () => fs.readdirSync(path.join(root, "src/ask/answers")).filter((f) => f.endsWith(".json")).map((f) => "ask/answers/" + f)
  .concat(fs.readdirSync(path.join(root, "src/ask/examples")).map((f) => "ask/examples/" + f), ["ask/words.en.js", "ask/words.ko.js", "ask/race.js", "ask/race.css", "ask/race.words.en.js", "ask/race.words.ko.js", "ask/engine.js", "ask/room.js", "ask/room.css", "ask/roomlab.js", "ask/roomlist.js", "ask/room.words.en.js", "ask/room.words.ko.js", "ask/roomstep.js", "ask/times.js", "ask/times.words.en.js", "ask/times.words.ko.js", "ask/take.js", "ask/take.css", "ask/take.words.en.js", "ask/take.words.ko.js", "ask/watch.words.en.js", "ask/watch.words.ko.js"]);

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
    if (!front.includes("<title") || !/<script src="?app\.js/.test(front)) fail("serve.js: / is not the simulator");
    if (!(await (await fetch(origin + "/ask/")).text()).includes("page.js")) fail("serve.js: /ask/ is not the people page");
    if (!(await (await fetch(origin + "/3d/")).text()).includes("location.replace")) fail("serve.js: /3d/ does not forward");
    // old addresses: a link with a room of the time when My orders was the root goes on to ask/; every other address of the simulator stays where it is
    const inline = /<script>([^<]*location\.replace[^<]*)<\/script>/.exec(front)?.[1] ?? "";
    const sentTo = (search, hash) => { let to = null; require("node:vm").runInNewContext(inline, { location: { search, hash, replace: (x) => { to = x; } } }); return to; };
    for (const [search, hash, to] of [["?room=6-9.6-1.5-4-6-m-u&lang=ko", "", "ask/?room=6-9.6-1.5-4-6-m-u&lang=ko"], ["?lang=en", "#room=6-9.6-1.5-4-6-m-u&then=7-9.6-1.5-4-6-u", "ask/?lang=en#room=6-9.6-1.5-4-6-m-u&then=7-9.6-1.5-4-6-u"],
      ["", "", null], ["?depot=RANDOM&lang=ko", "", null], ["?list", "", null], ["?debug=1", "#x", null]]) {
      if (!inline || sentTo(search, hash) !== to) fail(`/ with "${search}${hash}" is sent to ${inline ? sentTo(search, hash) : "(no script)"}, not ${to}`);
    }
    for (const folder of ["3d", "ask"]) {
      const bare = await fetch(`${origin}/${folder}?lang=ko`, { redirect: "manual" });
      if (bare.status !== 301 || bare.headers.get("location") !== `/${folder}/?lang=ko`) fail(`serve.js: /${folder}?lang=ko is answered with ${bare.status} ${bare.headers.get("location")}, not a redirect to /${folder}/?lang=ko`);
    }
    // a missing address gets the page a static host shows (404.html), with the status 404
    const gone = await fetch(origin + "/nope/");
    if (gone.status !== 404 || !(await gone.text()).includes("This page does not exist")) fail(`serve.js: a missing address is not answered with the 404 page (${gone.status})`);
    for (const [f, type] of [["favicon.svg", "image/svg+xml"], ["apple-touch-icon.png", "image/png"]]) {
      const r = await fetch(origin + "/" + f);
      if (!r.ok || r.headers.get("content-type") !== type) fail(`serve.js: /${f} is sent as ${r.headers.get("content-type")}, not ${type}`);
    }
    for (const bad of ["/api/GetDepots", "/package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/nope.json"]) {
      const res = await fetch(origin + bad);
      if (res.status !== 404) fail(`serve.js answers ${bad} with ${res.status}, not 404`);
    }
  } finally { stop(); }
}

// The two pages lead to each other with a link that is relative: the simulator (the list's header in index.html, the header and the card made by app.js from src/core/people.js) to ask/, the people page
// (page.js) to the simulator from its script's address. The link of an older build, new URL("../3d/", ...), still arrives (3d/ forwards) and is not a failure.
function pageLinks() {
  const sim = fs.readFileSync(path.join(dist, "index.html"), "utf8"), app = fs.readFileSync(path.join(dist, "app.js"), "utf8");
  if (!/<a\b[^>]*\bhref=["']?ask\/["']?[ >]/.test(sim)) fail("index.html has no link to the people page (href=\"ask/\")");
  if (!app.includes("ask/?lang=")) fail("app.js does not make the address ask/?lang=<language> (src/core/people.js)");
  const page = fs.readFileSync(path.join(dist, "ask/page.js"), "utf8");
  // the link is made from the script's own address: new URL("../", <script address>), directly or through a helper that does so
  const fromScript = /new URL\(\s*["']\.\.\/(?:3d\/)?["']\s*,/.test(page)
    || (/=\s*\(?\w+\)?\s*=>\s*new URL\(\s*\w+\s*,\s*\w+\s*\)\.href/.test(page) && /threeD:\s*\w+\(\s*["']\.\.\/(?:3d\/)?["']\s*\)/.test(page));
  if (!fromScript) fail("ask/page.js: the link to the simulator is not new URL(\"../\", <script address>)");
}

// The name people see (the owner, 2026-12-27): 3D WMS Simulator / 3D WMS 시뮬레이터 in the title of the simulator, the link preview, 404.html, the sign and the page's words;
// the package's own name (package.json) is another thing and stays.
function theName() {
  const NAME = "3D WMS Simulator", { tables } = require("../src/core/words"), titleOf = (html) => /<title\b[^>]*>([^<]*)<\/title>/i.exec(html)?.[1].trim();
  const sim = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  if (titleOf(sim) !== NAME) fail(`index.html: the title is "${titleOf(sim)}", not "${NAME}"`);
  for (const page of ["index.html", "ask/index.html"]) if (headTags(fs.readFileSync(path.join(dist, page), "utf8")).find((m) => m.property === "og:site_name")?.content !== NAME) fail(`${page}: og:site_name is not "${NAME}"`);
  if (!(titleOf(fs.readFileSync(path.join(dist, "404.html"), "utf8")) || "").includes(NAME)) fail(`404.html: the title does not say "${NAME}"`);
  if (titleOf(fs.readFileSync(path.join(dist, "favicon.svg"), "utf8")) !== NAME) fail(`favicon.svg: the <title> is not "${NAME}"`);
  for (const [lang, name] of [["en", NAME], ["ko", "3D WMS 시뮬레이터"]]) for (const key of ["page.title", "brand.full"]) if (tables[lang][key] !== name) fail(`words ${lang} ${key} is "${tables[lang][key]}", not "${name}"`);
}

// One language per visit (docs/design/languages.md): words.js writes the tag of the file of the visit before app.js, the file holds that language's table
// (English also the Korean stored.* sentences), and neither bundle holds a table.
function languageFiles() {
  const vm = require("vm");
  const { tables, resolveLang } = require("../src/core/words");
  const page = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const at = (n) => page.search(new RegExp(`<script[^>]*\\bsrc=["']?${n}\\.js`));
  if (at("words") < 0 || at("words") > at("app")) fail("index.html: words.js must be a script before app.js");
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
  // the modules that make words when they are loaded (congestion.js asks for the Korean names of the kinds of workers), with only the tables of one language file in place of the
  // two: a stored sentence the English file lacks is an error at load, which is a page that never draws (the browser checks found this once, words:screen)
  for (const [file, lang] of [["words-en.js", "en"], ["words-ko.js", "ko"]]) {
    const script = `const vm = require("vm"), fs = require("fs"), path = require("path"), root = ${JSON.stringify(root)};
      const self = {}; self.self = self; vm.runInNewContext(fs.readFileSync(path.join(root, "dist", ${JSON.stringify(file)}), "utf8"), self);
      const tables = require.resolve(path.join(root, "src/core/words/tables.js"));
      require.cache[tables] = { id: tables, filename: tables, loaded: true, exports: self.__wmsWords };
      const dir = path.join(root, "src/core/session");
      let n = 0;
      for (const f of fs.readdirSync(dir)) if (f.endsWith(".js") && !/worker/.test(f)) { require(path.join(dir, f)); n++; }
      const words = require(path.join(root, "src/core/words"));
      if (words.getLang() !== ${JSON.stringify(lang)}) throw Error("language " + words.getLang());
      for (const k of Object.keys(self.__wmsWords.ko).filter((x) => x.startsWith("stored."))) words.stored(k);
      console.log(n);`;
    const r = require("child_process").spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env: { ...process.env, WMS_LANG: lang } });
    if (r.status !== 0) fail(`${file}: the session modules do not load with only this file's tables: ${(r.stderr || "").split("\n").find((l) => /Error/.test(l)) || r.stderr}`);
  }
  for (const bundle of ["app.js", "comparison.js"]) {
    const js = fs.readFileSync(path.join(dist, bundle), "utf8");
    // the longest few texts of each table are in a bundle only if the table is (the Korean the engine stores is in the code anyway, so stored.* is left out)
    const longest = (table, skip) => Object.entries(table).filter(([k, v]) => typeof v === "string" && !skip(k)).sort((a, b) => b[1].length - a[1].length).slice(0, 5).map(([, v]) => JSON.stringify(v).slice(1, -1));
    const inside = [...longest(tables.en, () => false), ...longest(tables.ko, (k) => k.startsWith("stored."))].filter((s) => js.includes(s));
    if (inside.length) fail(`${bundle} still holds words: ${inside[0].slice(0, 50)}`);
  }
}

// What the build writes when PAGES_BASE_URL is set (pages.yml sets it from configure-pages): absolute addresses for the picture, the page and the way back from 404.html
function stampTests() {
  const meta = require("./lib/pagesMeta");
  const site = "https://owner.github.io/some-repo/";
  assert.equal(meta.siteFrom("https://owner.github.io/some-repo"), site);
  assert.equal(meta.siteFrom(site), site);
  assert.equal(meta.siteFrom(undefined), null);
  assert.equal(meta.siteFrom(""), null);
  for (const bad of ["owner.github.io/x", "ftp://x/", "https://x/?a=1", "https://x/#a"]) assert.throws(() => meta.siteFrom(bad), /PAGES_BASE_URL/, bad);
  const page = "<!doctype html><html><head><meta charset=utf-8><title>A page</title></head><body></body></html>";
  for (const [dir, relative] of [["", "og.jpg"], ["ask/", "../og.jpg"]]) {
    const tags = headTags(meta.stamp(page, dir, site)), og = (k) => tags.find((m) => m.property === "og:" + k)?.content;
    if (og("image") !== site + "og.jpg" || og("url") !== site + dir || tags.find((m) => m.rel === "canonical")?.href !== site + dir) fail(`stamp ${dir || "/"}: the picture, og:url and canonical must be absolute under ${site}`);
    const local = headTags(meta.stamp(page, dir, null)), pic = local.find((m) => m.property === "og:image")?.content;
    if (pic !== relative || local.some((m) => m.property === "og:url" || m.rel === "canonical")) fail(`stamp ${dir || "/"}: with no address the picture is "${relative}" and there is no og:url (got ${pic})`);
  }
  assert.throws(() => meta.stamp("<html><head></head></html>", "", null), /<title>/);
  assert.throws(() => meta.stamp(meta.stamp(page, "", null), "", null), /already/);
  const out = meta.notFound(fs.readFileSync(path.join(root, "src/static/404.html"), "utf8"), site);
  if (/__SITE__/.test(out) || !out.includes(`href="${site}"`) || !out.includes(`href="${site}ask/"`)) fail("404.html: the links are not the site's address");
  if (!meta.notFound("<a href=__SITE__>", null).includes('href=/')) fail("404.html: with no address the links go to /");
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
  if (!/actions\/configure-pages@/.test(text) || !/PAGES_BASE_URL:\s*\$\{\{\s*steps\.\w+\.outputs\.base_url\s*\}\}/.test(text)) fail("pages.yml must give the build PAGES_BASE_URL from the base_url of configure-pages (the picture of a link preview needs an absolute address)");
}

// The dry run of pages.yml: the build it makes (PAGES_BASE_URL with a sub-path), into a folder of its own, and these checks on it, served under that sub-path.
// It is what was once tried by hand: the real build with the variable set, the test with the variable set, the sub-path, the absolute addresses and the 404 page.
// What it cannot show is the host: GitHub's own headers and compression, the redirect of /3d to /3d/, and what configure-pages really answers (its base_url is taken
// to be the address of the site, with or without a closing slash).
function publicBuild() {
  const { spawnSync } = require("child_process"), os = require("os");
  const site = "https://owner.github.io/some-repo/", out = fs.mkdtempSync(path.join(os.tmpdir(), "wms-pages-"));
  try {
    const env = { ...process.env, PAGES_BASE_URL: site.slice(0, -1), WMS_OUT_DIR: out }; // without the closing slash, as a user's own page may be given
    const built = spawnSync(process.execPath, [require.resolve("webpack-cli/bin/cli.js")], { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 28 });
    if (built.status !== 0) { fail(`the build for Pages (PAGES_BASE_URL=${site}) failed: ${(built.stderr || built.stdout || "").split("\n").filter((l) => /error/i.test(l)).slice(0, 3).join(" | ")}`); return; }
    const run = spawnSync(process.execPath, [__filename], { cwd: root, env: { ...env, WMS_TEST_DIST: out }, encoding: "utf8", maxBuffer: 1 << 26 });
    for (const line of (run.stdout || "").split("\n").filter((l) => /^(PASS|FAIL) /.test(l))) { console.log(`  Pages build: ${line}`); if (line.startsWith("FAIL ")) fail(`Pages build: ${line.slice(5)}`); }
    if (run.status !== 0 && !problems.some((p) => p.startsWith("Pages build"))) fail(`the test of the Pages build exited with ${run.status}: ${(run.stderr || "").slice(0, 300)}`);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
}

(async () => {
  let last;
  for (const prefix of PUBLIC ? [new URL(PUBLIC).pathname] : ["/", "/some-repo/", "/a-user/Some_Repo.v2/"]) {
    const before = problems.length;
    try { last = await checkSite(prefix); console.log(`${problems.length === before ? "PASS" : "FAIL"} ${prefix}: ${last.files} files asked for, ${problems.length - before} problem(s)`); }
    catch (e) { fail(`${prefix}: ${e.message}`); }
  }
  if (!PUBLIC) { // what is about the source and the relative build is checked once; the Pages build is only served and asked for its files
    workflowChecks();
    try { stampTests(); } catch (e) { fail("previews: " + e.message); }
    pageLinks();
    theName();
    try { languageFiles(); } catch (e) { fail("language files: " + e.message); }
    try { await localServer(); } catch (e) { fail("serve.js: " + e.message); }
    if (!process.argv.includes("--no-public")) publicBuild();
  }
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
