#!/usr/bin/env node
"use strict";
// Is the published site whole? Run by hand after a publication (docs/design/static-site.md, "After a publication"):
//
//   node scripts/check_published.js https://yujinedu.github.io/3d-WMS-simulator/ --commit=<sha>
//
// No browser, no dependency (Node 20), one process, a minute at most; one line per thing, exit 1 when something is wrong.
//   --commit=<sha>   the commit the publication was made from: the build stamp of the 3D page must be it (a short or a long sha)
//   --dist=<folder>  the build to compare sizes with and to take the list of files from (default: dist/ of this checkout, when there is one)
//   --timeout=<s>    seconds for one request (default 20)
//   --quiet          only the lines that are wrong, and the last
//
// What it asks, from reading the pages and the built files themselves (the way test_static_site.js does for dist/): the simulator (/), /ask/ (the people page), /3d/ (it forwards), a missing
// address (the 404 page, with the status 404) and ?lang=ko; every script, style, font, image, json and worker the pages ask for, then what the engine and the 3D page load
// later and a visitor would not see fail (ask/engine.js and its worker, the days, the example's csv, the answers, the warehouse data, the language files); the addresses of
// the link preview; the build stamp; and that nothing is asked of another origin. Every file must answer 200 with a content type that fits its name and a size like the one
// in dist/ (so an empty, cut or replaced file is found, and an HTML page that stands where a script should be).
const fs = require("fs");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What a file name says about its content type: any of these is right (GitHub Pages sends the first).
const TYPES = {
  ".html": ["text/html"], ".js": ["text/javascript", "application/javascript", "application/x-javascript"], ".css": ["text/css"], ".json": ["application/json"],
  ".jpg": ["image/jpeg"], ".png": ["image/png"], ".svg": ["image/svg+xml"], ".woff2": ["font/woff2", "application/font-woff2"], ".csv": ["text/csv", "text/plain"],
  ".txt": ["text/plain"], ".md": ["text/markdown", "text/plain"],
};
// The workers (they fail in silence: a page that waits for an answer that never comes).
const WORKERS = new Set(["ask/trial.js", "comparison.js"]);
// What the code asks for later, by names it puts together itself (no scan of a page finds them): a visitor sees nothing when one is missing.
const LATER = [
  "ask/engine.js", "ask/trial.js", "ask/days/example.json", "ask/days/why.json", "ask/examples/footwear-2023-01-12.csv", "ask/answers/index.json", "ask/answers/example.json", "ask/answers/why.json",
  "ask/words.en.js", "ask/words.ko.js", "words-en.js", "words-ko.js", "footwear.json", "cad_layout.json", "waves.json", "waves-first.json", "footwear-base.json", "comparison.js",
  ...["CLASS-BASED", "DEDICATED", "HYBRID", "RANDOM"].map((s) => `footwear-${s}.json`),
];
const LICENCES = ["LICENSE.txt", "NOTICE.md", "licenses/three.txt", "type/LICENSE.txt"];

const TEXT = new Set([".html", ".js", ".css", ".json", ".svg", ".csv", ".txt", ".md"]);
// The size of a built file as the site has it: a build made on Windows may hold a carriage return at every line end of a text file, the site's build has none
const sizeOf = (file) => { const size = fs.statSync(file).size; return TEXT.has(path.extname(file).toLowerCase()) ? size - (fs.readFileSync(file, "latin1").match(/\r\n/g) || []).length : size; };
const extOf = (p) => path.posix.extname(p.split("?")[0]).toLowerCase();
const human = (n) => (n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " kB" : n + " B");

// The tags of a page's <head>: every <meta> and <link> with its attributes, quoted or not (the build minifies the page and may drop the quotes)
function headTags(html) {
  const head = (/<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html) || [, ""])[1];
  return [...head.matchAll(/<(meta|link)\b([^>]*)>/gi)].map((m) => Object.fromEntries([["tag", m[1].toLowerCase()], ...[...m[2].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map((a) => [a[1].toLowerCase(), a[2] ?? a[3] ?? a[4]])]));
}
const quoted = (m) => m[1] ?? m[2] ?? m[3];

/**
 * Checks the site at `address`. Returns { lines: [{ ok, text, items? }], problems, files, bytes, seconds }.
 * options: commit, dist (folder or null), timeout (seconds)
 */
async function checkPublished(address, options = {}) {
  const started = Date.now();
  let site;
  try { site = new URL(address); } catch (e) { throw Error(`not an address: ${address}`); }
  if (!/^https?:$/.test(site.protocol)) throw Error(`not an http(s) address: ${address}`);
  site.search = ""; site.hash = "";
  if (!site.pathname.endsWith("/")) site.pathname += "/";
  const base = site.href, origin = site.origin;
  const local = /^(127\.|localhost$|\[::1\]$)/.test(site.hostname);
  const timeout = (options.timeout || 20) * 1000;
  const dist = options.dist && fs.existsSync(path.join(options.dist, "index.html")) ? path.resolve(options.dist) : null;
  const lines = [];
  const line = (ok, text, items = []) => lines.push({ ok, text, items });
  const finish = () => ({ lines, problems: lines.filter((l) => !l.ok).length, files: cache.size, bytes, seconds: (Date.now() - started) / 1000 });

  // ---------- asking ----------
  const cache = new Map(); // url -> { status, type, buf, location, error, ms }
  let bytes = 0;
  const get = (url) => {
    if (!cache.has(url)) cache.set(url, (async () => {
      const at = Date.now();
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeout), headers: { "user-agent": "check_published" } });
          const buf = Buffer.from(await res.arrayBuffer());
          bytes += buf.length;
          return { status: res.status, type: (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), buf, location: res.headers.get("location"), ms: Date.now() - at };
        } catch (e) {
          if (attempt < 1) { await sleep(300); continue; } // one more try: a host may drop one connection
          return { status: 0, type: "", buf: Buffer.alloc(0), error: e.name === "TimeoutError" ? `no answer in ${timeout / 1000} s` : String(e.cause?.code || e.message), ms: Date.now() - at };
        }
      }
    })());
    return cache.get(url);
  };
  const many = async (urls, width = 12) => { // at most `width` requests at once
    const queue = [...urls]; const out = new Map();
    await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => { while (queue.length) { const u = queue.shift(); out.set(u, await get(u)); } }));
    return out;
  };
  const rel = (url) => (url.startsWith(base) ? url.slice(base.length) : url);
  const distFile = (url) => {
    if (!dist || !url.startsWith(base)) return null;
    let r = decodeURIComponent(rel(url).split(/[?#]/)[0]);
    if (r === "" || r.endsWith("/")) r += "index.html";
    const file = path.join(dist, r);
    return file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
  };
  // Is this file right? Answers 200 (not a redirect), a content type that fits its name, not empty, a size like dist/'s. Returns a sentence about what is wrong, or "".
  const wrongWith = (url, res, expectType = extOf(url)) => {
    if (res.status === 0) return `no answer (${res.error})`;
    if (res.status >= 300 && res.status < 400) return `${res.status}: redirected to ${res.location}`;
    if (res.status !== 200) return `${res.status}`;
    const want = TYPES[expectType];
    if (want && !want.includes(res.type)) return `content type ${res.type || "missing"}, expected ${want[0]}`;
    if (!res.buf.length) return "empty";
    const file = distFile(url);
    if (file) {
      const have = sizeOf(file), page = [".html", ".js", ".css"].includes(extOf(url)); // a page or a script differs a little from build to build (stamp, addresses)
      const got = TEXT.has(extOf(url)) ? res.buf.length - (res.buf.toString("latin1").match(/\r\n/g) || []).length : res.buf.length;
      if (Math.abs(got - have) > Math.max(page ? 600 : 64, have * (page ? 0.1 : 0.05))) return `${res.buf.length} bytes, dist/ has ${have}: a cut or another build`;
    }
    return "";
  };
  // Every address of a group: one line, or one line and the ones that are wrong.
  const group = async (label, urls, extra = () => "") => {
    const list = [...new Set(urls)];
    const answers = await many(list);
    const bad = [];
    let total = 0;
    for (const [url, res] of answers) {
      const why = wrongWith(url, res) || extra(url, res);
      if (why) bad.push(`${rel(url)}: ${why}`); else total += res.buf.length;
    }
    if (bad.length) line(false, `${label}: ${bad.length} of ${list.length} wrong`, bad);
    else line(true, `${label}: ${list.length} file${list.length === 1 ? "" : "s"}, ${human(total)}`);
    return answers;
  };

  // ---------- the pages ----------
  const external = []; // what is asked of another origin
  const refs = new Map(); // url -> asked for by
  const addRef = (ref, from, at) => {
    if (/^(data:|#|mailto:|javascript:|blob:)/i.test(ref) || ref === "") return;
    let u;
    try { u = new URL(ref, at); } catch (e) { return; }
    if (u.origin !== origin) { external.push(`${u.href} (asked for by ${from})`); return; }
    if (!u.href.startsWith(base)) { external.push(`${u.href} is outside ${base}, root-absolute (asked for by ${from})`); return; }
    u.hash = "";
    if (!refs.has(u.href)) refs.set(u.href, from);
  };
  const pages = {};
  const PAGE_LIST = [["the simulator /", ""], ["the people page /ask/", "ask/"], ["/3d/, which forwards", "3d/"]];
  const fetched = await many(PAGE_LIST.map(([, p]) => base + p));
  for (const [label, p] of PAGE_LIST) {
    const url = base + p, res = fetched.get(url), problems = [];
    if (res.status !== 200) problems.push(res.status ? `${res.status}${res.location ? " to " + res.location : ""}` : `no answer (${res.error})`);
    else {
      if (res.type !== "text/html") problems.push(`content type ${res.type}`);
      const html = res.buf.toString("utf8");
      pages[p] = { html, url, res };
      if (!/<title\b[^>]*>[^<]+<\/title>/i.test(html)) problems.push("no <title>");
      const baseTag = /<base\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i.exec(html);
      const at = baseTag ? new URL(quoted(baseTag), url).href : url;
      pages[p].at = at;
      const tags = [...html.replace(/<link\b[^>]*\brel=["']?canonical["']?[^>]*>/gi, "").matchAll(/<(?:link|script|img|source|video|audio|iframe)\b[^>]*?\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)].map(quoted);
      pages[p].tags = tags;
      for (const t of tags) addRef(t, p || "/", at);
      if (p === "3d/") {
        if (!/location\.replace\(\s*[`"']\.\.\//.test(html) || !/refresh[^>]*url=\.\.\//i.test(html)) problems.push("does not forward to ../ (script and noscript)");
      } else if (tags.length < 4) problems.push(`only ${tags.length} files referenced`);
      else if (p === "" && !tags.some((t) => /(^|\/)app\.js$/.test(t))) problems.push("is not the simulator (it does not load app.js)");
      else if (p === "ask/" && !tags.some((t) => /(^|\/)page\.js$/.test(t))) problems.push("is not the people page (it does not load page.js)");
      const csp = headTags(html).find((m) => /content-security-policy/i.test(m["http-equiv"] || ""))?.content;
      if (csp && /https?:\/\/|\/\//.test(csp)) external.push(`the content security policy of ${p || "/"} names another origin: ${csp}`);
    }
    line(!problems.length, `${label}: ${problems.length ? problems.join("; ") : `200 text/html, ${human(res.buf.length)}`}`);
  }

  if (!pages[""]) { line(false, `nothing more can be found out: the site is not there (is it published, and is the address ${base} the one Pages shows?)`); return finish(); }

  // a missing address: the host's 404 page and the status 404 (a 200 would hide every broken link)
  {
    const url = `${base}no-such-page-${Date.now().toString(36)}/`, res = await get(url);
    const problems = [];
    if (res.status !== 404) problems.push(`status ${res.status || "none (" + res.error + ")"}, not 404`);
    else {
      if (res.type !== "text/html") problems.push(`content type ${res.type}`);
      if (!/does not exist|not found/i.test(res.buf.toString("utf8"))) problems.push("the page does not say that it does not exist");
    }
    line(!problems.length, `a missing address: ${problems.length ? problems.join("; ") : "404 with the page that says so"}`);
  }
  // ?lang=ko: the host ignores the query, the page chooses the language itself, and the Korean words must be there
  {
    const problems = [];
    for (const p of ["", "ask/"]) {
      const res = await get(`${base}${p}?lang=ko`);
      if (res.status !== 200) problems.push(`${p || "/"}?lang=ko: ${res.status || res.error}`);
      else if (pages[p] && !res.buf.equals(pages[p].res.buf)) problems.push(`${p || "/"}?lang=ko is not the same page as ${p || "/"}`);
    }
    for (const f of ["words-ko.js", "ask/words.ko.js"]) { const res = await get(base + f); const why = wrongWith(base + f, res); if (why) problems.push(`${f}: ${why}`); else if (!/[가-힣]/.test(res.buf.toString("utf8"))) problems.push(`${f} holds no Korean`); }
    line(!problems.length, `?lang=ko: ${problems.length ? problems.join("; ") : "both pages answer, and the Korean words are there"}`, []);
  }

  // ---------- what the pages ask for, followed to the end ----------
  const done = new Set(), found = new Set();
  const queue = [...refs.keys()];
  const scripts = new Set(), styles = new Set(), fonts = new Set(), images = new Set(), data = new Set(), workers = new Set(), other = new Set();
  const sort = (url) => {
    const r = rel(url), e = extOf(url);
    if (WORKERS.has(r)) workers.add(url);
    else if (e === ".js") scripts.add(url);
    else if (e === ".css") styles.add(url);
    else if (e === ".woff2") fonts.add(url);
    else if ([".jpg", ".png", ".svg"].includes(e)) images.add(url);
    else if ([".json", ".csv"].includes(e)) data.add(url);
    else other.add(url);
  };
  const chunkRefs = [];
  while (queue.length) {
    const batch = queue.splice(0).filter((u) => !done.has(u));
    batch.forEach((u) => { done.add(u); found.add(u); sort(u); });
    const answers = await many(batch);
    for (const [url, res] of answers) {
      if (res.status !== 200) continue;
      const name = rel(url), text = [".css", ".js"].includes(extOf(url)) ? res.buf.toString("utf8") : "";
      const add = (ref, from) => { addRef(ref, from, url); for (const u of refs.keys()) if (!done.has(u) && !queue.includes(u)) queue.push(u); };
      if (extOf(url) === ".css") {
        for (const m of text.matchAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/g)) add(m[2], name);
        for (const m of text.matchAll(/@import\s+(["'])([^"']+)\1/g)) add(m[2], name);
      } else if (extOf(url) === ".js") {
        // chunks: webpack asks o.e(<id>) and names the file with o.u
        const nameOf = /\.u=\(?(\w+)\)?=>([^,;}]+)/.exec(text), ids = [...new Set([...text.matchAll(/\.e\((\d+)\)/g)].map((m) => m[1]))];
        if (ids.length && !nameOf) chunkRefs.push(`${name}: loads chunks, but its chunk name function was not found`);
        else for (const id of ids) { try { add(new Function(nameOf[1], "return " + nameOf[2])(id), `${name} (chunk ${id})`); } catch (e) { chunkRefs.push(`${name}: chunk ${id}: ${e.message}`); } }
        // literal addresses of a request: fetch("x.json"), new Worker("x.js"), importScripts("x.js")
        for (const m of text.matchAll(/(?:fetch|new Worker|importScripts)\(\s*["'`]([^"'`$]+)["'`]/g)) add(m[1], `${name} (${m[0].slice(0, 28)}…)`);
      }
    }
  }
  // what is named in code and found by no scan, and everything the build has (when there is a dist/ to read)
  const later = new Set(LATER.map((f) => base + f));
  const license = new Set(LICENCES.map((f) => base + f));
  const rest = new Set();
  if (dist) {
    const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else rest.add(base + path.relative(dist, p).split(path.sep).join("/")); } };
    walk(dist);
  }
  // the answers the page names itself: answers/index.json lists the files it knows, each with the answer it opens
  {
    const res = await get(base + "ask/answers/index.json");
    if (res.status === 200) try { for (const f of JSON.parse(res.buf.toString("utf8")).files || []) if (f.answer) later.add(`${base}ask/answers/${f.answer}.json`); } catch (e) { /* said below */ }
  }
  for (const u of [...later, ...license, ...rest]) if (!done.has(u) && !found.has(u)) { found.add(u); sort(u); }

  // the lines
  const answers = new Map();
  const merge = (m) => { for (const [k, v] of m) answers.set(k, v); };
  merge(await group("scripts", scripts));
  merge(await group("workers (the answer engine's and the comparison's)", workers, (url, res) => (/<html|<!doctype/i.test(res.buf.subarray(0, 200).toString("utf8")) ? "a page, not a worker" : "")));
  merge(await group("styles", styles));
  merge(await group("fonts", fonts));
  merge(await group("images", images, (url, res) => {
    const b = res.buf, e = extOf(url);
    if (e === ".jpg" && !(b[0] === 0xff && b[1] === 0xd8)) return "not a JPEG";
    if (e === ".png" && b.toString("latin1", 1, 4) !== "PNG") return "not a PNG";
    if (e === ".svg" && !/<svg\b/.test(b.toString("utf8"))) return "not an SVG";
    return "";
  }));
  merge(await group("data (json and the example's csv)", data, (url, res) => {
    if (extOf(url) === ".json") { try { JSON.parse(res.buf.toString("utf8")); } catch (e) { return "does not parse: " + e.message.slice(0, 60); } }
    else if (extOf(url) === ".csv" && (res.buf.toString("utf8").match(/\n/g) || []).length < 2) return "no rows";
    return "";
  }));
  if (other.size || license.size) merge(await group("licences and the rest", [...other, ...license]));
  if (chunkRefs.length) line(false, "chunks of the bundles", chunkRefs);
  // what the engine loads later must be among the above; say so for the ones that fail in silence
  {
    const names = ["ask/engine.js", "ask/trial.js", "ask/days/example.json", "ask/days/why.json", "ask/examples/footwear-2023-01-12.csv", "waves.json", "footwear.json", "cad_layout.json", "comparison.js"];
    const bad = names.filter((n) => { const r = answers.get(base + n); return !r || wrongWith(base + n, r); });
    line(!bad.length, `what is loaded later and fails in silence (the engine and its worker, the days, the example's csv, the 3D page's data): ${bad.length ? "wrong: " + bad.join(", ") : names.length + " files answer"}`);
  }
  // the build has nothing the site lacks
  if (dist) {
    const lacking = [...rest].filter((u) => { const r = answers.get(u); return !r || r.status !== 200; });
    line(!lacking.length, `every file of the build (${rest.size} in ${path.relative(process.cwd(), dist) || "."}) is on the site`, lacking.map(rel));
  } else line(true, "no dist/ to compare with: sizes and the list of files not checked (build one, or give --dist=<folder>)");

  // ---------- the link preview ----------
  {
    const problems = [], seen = [];
    for (const p of ["", "ask/"]) {
      const info = pages[p];
      if (!info) continue;
      const tags = headTags(info.html), og = (k) => tags.find((m) => m.property === "og:" + k)?.content, own = base + p;
      const addresses = [["og:image", og("image")], ["og:url", og("url")], ["canonical", tags.find((m) => m.rel === "canonical")?.href], ["twitter:image", tags.find((m) => m.name === "twitter:image")?.content]];
      if (!og("image")) problems.push(`${p || "/"}: no og:image`);
      for (const [k, v] of addresses) {
        if (!v) continue;
        if (!/^https?:\/\//i.test(v)) { if (!local) problems.push(`${p || "/"}: ${k} is the relative address ${v}: a link preview needs the site's own, whole address`); continue; }
        if (!v.startsWith(base)) problems.push(`${p || "/"}: ${k} is ${v}, not under ${base}`);
        else if ((k === "og:url" || k === "canonical") && v !== own) problems.push(`${p || "/"}: ${k} is ${v}, the page is ${own}`);
      }
      const image = og("image");
      if (image) {
        const url = new URL(image, info.url).href, res = await get(url);
        const why = wrongWith(url, res);
        if (why) problems.push(`${p || "/"}: og:image ${rel(url)}: ${why}`);
        else {
          if (res.buf.length >= 300 * 1024) problems.push(`og:image is ${res.buf.length} bytes, over 300 kB`);
          if (og("image:type") && og("image:type") !== res.type) problems.push(`og:image:type says ${og("image:type")}, the file is ${res.type}`);
          seen.push(rel(url));
        }
      }
    }
    // 404.html says the same in whole addresses (the host shows it at any depth)
    const nf = await get(base + "404.html");
    if (nf.status !== 200) problems.push(`404.html: ${nf.status || nf.error}`);
    else {
      const html = nf.buf.toString("utf8"), tags = headTags(html);
      const hrefs = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)].map(quoted).concat(tags.filter((m) => /icon/.test(m.rel || "")).map((m) => m.href));
      if (!hrefs.length) problems.push("404.html: no links");
      for (const h of hrefs) {
        const u = /^https?:\/\//i.test(h) ? h : h.startsWith("/") ? origin + h : null;
        if (!u) { problems.push(`404.html: ${h} is relative, so it breaks at any other depth`); continue; }
        if (!u.startsWith(base)) { if (!(local && h.startsWith("/"))) problems.push(`404.html: ${h} is not under ${base}`); continue; } // a build made for a local port names the root of the host
        const res = await get(u);
        if (res.status !== 200) problems.push(`404.html: ${h} -> ${res.status || res.error}`);
      }
    }
    line(!problems.length, `link preview: ${problems.length ? problems.length + " wrong" : `og:image, og:url and canonical are this site's whole addresses and answer 200 (${[...new Set(seen)].join(", ")}); 404.html's links too`}`, problems);
  }

  // ---------- the build stamp ----------
  {
    const stamps = [], problems = [];
    for (const f of ["app.js", "comparison.js"]) {
      const res = await get(base + f), m = res.status === 200 && /commit:"([0-9a-f]+|unknown)",model:"[0-9a-f]+",data:"[0-9a-f]+",branch:"([^"]*)",dirty:(!0|!1|true|false),builtAt:"([^"]*)"/.exec(res.buf.toString("utf8"));
      if (!m) { problems.push(`${f}: no build stamp`); continue; }
      stamps.push({ f, commit: m[1], dirty: m[3] === "!0" || m[3] === "true", at: m[4], branch: m[2] });
    }
    for (const s of stamps) {
      if (s.commit === "unknown") problems.push(`${s.f}: the build did not know its commit`);
      if (s.dirty) problems.push(`${s.f}: built from files that were not committed (the stamp says dirty)`);
      if (stamps[0] && s.commit !== stamps[0].commit) problems.push(`${s.f} is commit ${s.commit}, app.js is ${stamps[0].commit}: two builds on one site`);
    }
    const want = String(options.commit || "").trim().toLowerCase();
    if (want && stamps[0] && !(want.startsWith(stamps[0].commit) || stamps[0].commit.startsWith(want))) problems.push(`the page is build ${stamps[0].commit}, not ${want}`);
    if (want && want.length < 7) problems.push(`--commit=${want} is too short to say anything`);
    const s0 = stamps[0];
    line(!problems.length, `build stamp: ${s0 ? `${s0.commit} (${s0.branch}, built ${s0.at.slice(0, 16).replace("T", " ")} UTC)` : "none"}${want ? (problems.length ? "" : ` equals --commit=${want}`) : ", no --commit given: only that it is one build"}${problems.length ? "; " + problems.join("; ") : ""}`);
  }

  // ---------- nothing from another origin ----------
  {
    const all = [...external];
    for (const [url, res] of await Promise.all([...cache.entries()].map(async ([u, p]) => [u, await p]))) if (res.status >= 300 && res.status < 400 && res.location) { const to = new URL(res.location, url); if (to.origin !== origin) all.push(`${rel(url)} redirects to ${to.href}`); }
    line(!all.length, `nothing is asked of another origin: ${all.length ? all.length + " addresses" : `${cache.size} addresses, all on ${origin}`}`, all);
  }

  return finish();
}

function print(result, quiet = false) {
  for (const l of result.lines) {
    if (quiet && l.ok) continue;
    console.log(`${l.ok ? "ok  " : "FAIL"} ${l.text}`);
    for (const item of l.items.slice(0, 12)) console.log(`       ${item}`);
    if (l.items.length > 12) console.log(`       … and ${l.items.length - 12} more`);
  }
  console.log(`${result.problems ? "NOT WHOLE" : "WHOLE"}: ${result.problems ? result.problems + " thing(s) wrong, " : ""}${result.files} addresses asked, ${human(result.bytes)}, ${result.seconds.toFixed(1)} s`);
}

module.exports = { checkPublished, print };

if (require.main === module) {
  const argv = process.argv.slice(2), flag = (n) => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const address = argv.find((a) => !a.startsWith("--"));
  if (!address || argv.includes("--help")) {
    console.error("usage: node scripts/check_published.js <address> [--commit=<sha>] [--dist=<folder>] [--timeout=<seconds>] [--quiet]\n  e.g. node scripts/check_published.js https://yujinedu.github.io/3d-WMS-simulator/ --commit=$(git rev-parse HEAD)");
    process.exit(2);
  }
  const defaultDist = path.join(__dirname, "..", "dist");
  checkPublished(address, { commit: flag("commit"), dist: flag("dist") || (fs.existsSync(defaultDist) ? defaultDist : null), timeout: Number(flag("timeout")) || 20 })
    .then((r) => { print(r, argv.includes("--quiet")); process.exit(r.problems ? 1 : 0); })
    .catch((e) => { console.error("FAIL " + e.message); process.exit(1); });
}
