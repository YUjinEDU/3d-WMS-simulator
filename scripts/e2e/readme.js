// The front page as a stranger meets it: README.md and README.ko.md rendered by GitHub's own Markdown API (mode "markdown",
// as GitHub renders a README, with its sanitiser), laid out in a GitHub-like column, in headless Chrome. Pictures, into
// scripts/e2e/out/readme/ (CI keeps them as "readme-screenshots"):
//   first-<lang>-<scheme>-<width>.png   the first screen (1280 x 800 with the README column 838 px wide; 390 x 844 on a phone)
//   whole-<lang>-<scheme>-<width>.png   the whole page
//   ...-<lang>-swapped-...              the same with the race film and the section after it in the other order, to choose by
//   ...-<lang>-published-...            the same with the blocks for the published page opened ("<!-- published" ... "published -->")
// and weight.json: for each, the bytes of every picture the page downloaded and of those on its first screen.
// Checks: GitHub renders it, every picture and every film loads (no 404), the pictures together weigh under 6 MB and those
// of the first screen under 2 MB (light and dark: a <picture> downloads one of its sources), no console error. A README's
// <picture> may switch only by prefers-color-scheme: GitHub ignores other media, so a phone gets the same pictures.
//   node scripts/e2e/readme.js [outDir]     Env: CHROME_PATH, CDP_PORT (cdp.js), GITHUB_TOKEN (optional, for the rate limit).
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");

const ROOT = path.resolve(__dirname, "../.."), dir = path.resolve(process.argv[2] || path.join(__dirname, "out", "readme"));
const LIMIT_ALL = 6 * 1024 * 1024, LIMIT_FIRST = 2 * 1024 * 1024;
const TYPES = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
const VIEWS = [[1280, 800], [390, 844]], SCHEMES = ["light", "dark"], LANGS = [["en", "README.md"], ["ko", "README.ko.md"]];

// A GitHub-like column: its font, sizes, colours (light and dark) and the README box. Close enough to judge a first screen.
const CSS = `
:root { color-scheme: light dark; --fg: #1f2328; --bg: #ffffff; --muted: #59636e; --line: #d1d9e0; --link: #0969da; --code: #f6f8fa; }
@media (prefers-color-scheme: dark) { :root { --fg: #f0f6fc; --bg: #0d1117; --muted: #9198a1; --line: #3d444d; --link: #4493f8; --code: #151b23; } }
html { background: var(--bg); }
/* GitHub names no Korean font: a reader's system has one. The runner has none, so Pretendard (the page's own, from
   node_modules) stands in for it, for Hangul only (unicode-range). */
/* Static faces: with the variable one, headless Chrome drew the Hangul of the 24 px h2 headings as boxes. */
@font-face { font-family: "Korean stand-in"; src: url("/font/Pretendard-Regular.woff2") format("woff2"); font-weight: 400; unicode-range: U+1100-11FF, U+3130-318F, U+AC00-D7AF; }
@font-face { font-family: "Korean stand-in"; src: url("/font/Pretendard-Bold.woff2") format("woff2"); font-weight: 700; unicode-range: U+1100-11FF, U+3130-318F, U+AC00-D7AF; }
body { margin: 0; color: var(--fg); background: var(--bg); font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, "Korean stand-in", sans-serif; }
.box { box-sizing: border-box; max-width: 838px; margin: 24px auto; border: 1px solid var(--line); border-radius: 6px; padding: 32px; }
@media (max-width: 600px) { .box { margin: 0; border: 0; border-radius: 0; padding: 16px; } }
a { color: var(--link); text-decoration: none; } a:hover { text-decoration: underline; }
h1, h2 { padding-bottom: .3em; border-bottom: 1px solid var(--line); } h1 { font-size: 2em; margin: .67em 0; } h2 { font-size: 1.5em; margin: 24px 0 16px; }
h3 { font-size: 1.25em; margin: 24px 0 16px; } p, ul, ol, table, pre, details { margin: 0 0 16px; }
img { max-width: 100%; box-sizing: content-box; } sub { font-size: 75%; color: var(--fg); }
code { font: 85% ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--code); padding: .2em .4em; border-radius: 6px; }
pre { background: var(--code); padding: 16px; border-radius: 6px; overflow: auto; font-size: 85%; line-height: 1.45; } pre code { background: none; padding: 0; font-size: 100%; }
table { border-collapse: collapse; display: block; overflow: auto; } td, th { border: 1px solid var(--line); padding: 6px 13px; } tr:nth-child(2n) { background: var(--code); }
`;

/** The README as it will be once the page is published: the blocks between "<!-- published" and "published -->" opened. */
const published = (md) => (/<!-- published/.test(md) ? md.replace(/<!-- published[^\n]*\r?\n([\s\S]*?)\r?\npublished -->/g, "$1") : null);

/** The README with the race film's block and the next section in the other order (null when the blocks are not found). */
function swapped(md) {
  const a = md.indexOf("<!-- Film: npm run film:race"), b = md.indexOf("\n## ", a) + 1, c = md.indexOf("\n## ", b) + 1;
  return a < 0 || b <= 0 || c <= 0 ? null : md.slice(0, a) + md.slice(b, c) + md.slice(a, b) + md.slice(c);
}

async function render(markdown) {
  const headers = { Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "readme-check", "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch("https://api.github.com/markdown", { method: "POST", headers, body: JSON.stringify({ text: markdown, mode: "markdown" }) });
  if (!r.ok) throw Error(`GitHub's Markdown API answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.text();
}

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const pages = {};
  for (const [lang, file] of LANGS) {
    const md = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const [variant, text] of [["", md], ["-swapped", swapped(md)], ["-published", published(md)]]) {
      if (text === null) continue;
      // GitHub's sanitiser wraps the <img> of a <picture> in a link, so the browser's own choice of <source> no longer
      // applies; on github.com its themed-picture script chooses by the colour scheme (the only media GitHub documents for a
      // README). Unwrapped here, Chrome chooses as that script does, for light and dark.
      const body = (await render(text)).replace(/(<picture>(?:(?!<\/picture>)[\s\S])*?)<a [^>]*>(<img [^>]*>)<\/a>/g, "$1$2");
      pages[`/readme-${lang}${variant}.html`] = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${file}</title><style>${CSS}</style></head><body><article class="box">${body}</article></body></html>`;
    }
  }
  const missing = [];
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (pages[p]) { res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" }); return res.end(pages[p]); }
    if (/^\/font\/Pretendard-(Regular|Bold)\.woff2$/.test(p)) { res.writeHead(200, { "Content-Type": "font/woff2" }); return fs.createReadStream(path.join(ROOT, "node_modules/pretendard/dist/web/static/woff2", path.basename(p))).pipe(res); }
    const real = path.resolve(ROOT, "." + p);
    if (!real.startsWith(path.join(ROOT, "docs") + path.sep) && !real.startsWith(path.join(ROOT, "src") + path.sep) || !fs.existsSync(real) || !fs.statSync(real).isFile()) {
      if (!/favicon/.test(p)) missing.push(p);
      res.writeHead(404); return res.end();
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(real)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(real).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`, errors = [], bytes = new Map();
  // Chrome sometimes does not start on a runner (no CDP endpoint in 20 s): once more, then fail at once (below, exit).
  let cdp;
  for (let attempt = 1; !cdp; attempt++) try { cdp = await launch({ dir, windowSize: "1280,800", onEvent: (d) => {
    if (d.method === "Network.responseReceived") bytes.set(d.params.requestId, { url: d.params.response.url, type: d.params.type, size: 0 });
    if (d.method === "Network.loadingFinished" && bytes.has(d.params.requestId)) bytes.get(d.params.requestId).size = d.params.encodedDataLength;
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.text);
  } }); } catch (e) {
    if (attempt === 2) { server.close(); throw e; }
    console.log(`readme: ${e.message}; trying once more`);
  }
  const { send, ev, waitFor } = cdp, weight = {}, wrong = [];
  try {
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    for (const [lang] of LANGS) for (const variant of ["", "-swapped", "-published"]) for (const scheme of SCHEMES) for (const [w, h] of VIEWS) {
      if (!pages[`/readme-${lang}${variant}.html`]) continue;
      const name = `${lang}${variant}-${scheme}-${w}`;
      bytes.clear();
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "no-preference" }] });
      await send("Page.navigate", { url: `${origin}/readme-${lang}${variant}.html` });
      await waitFor("document.readyState === 'complete' && [...document.images].every((i) => i.complete)", 60000);
      await ev("document.fonts.ready.then(() => true)");
      await sleep(400);
      // What the page shows of each picture: the source it chose and where it stands.
      const shown = JSON.parse(await ev(`JSON.stringify([...document.images].map((i) => ({ src: i.currentSrc, top: i.getBoundingClientRect().top + scrollY, ok: i.naturalWidth > 0 })))`));
      for (const s of shown) if (!s.ok) wrong.push(`${name}: a picture does not load: ${s.src}`);
      const sizeOf = (url) => [...bytes.values()].filter((b) => b.url === url).reduce((n, b) => Math.max(n, b.size), 0);
      const images = [...bytes.values()].filter((b) => b.type === "Image"), all = images.reduce((n, b) => n + b.size, 0);
      const first = [...new Set(shown.filter((s) => s.top < h).map((s) => s.src))].reduce((n, u) => n + sizeOf(u), 0);
      weight[name] = { all, first, images: images.map((b) => [b.url.replace(origin, ""), b.size]) };
      if (all > LIMIT_ALL) wrong.push(`${name}: the pictures weigh ${(all / 1048576).toFixed(2)} MB, more than 6`);
      if (first > LIMIT_FIRST) wrong.push(`${name}: the first screen's pictures weigh ${(first / 1048576).toFixed(2)} MB, more than 2`);
      let s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, `first-${name}.png`), Buffer.from(s.data, "base64"));
      const tall = await ev("Math.ceil(document.documentElement.scrollHeight)");
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: Math.min(tall, 16000), deviceScaleFactor: 1, mobile: w < 600 });
      await sleep(300);
      s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, `whole-${name}.png`), Buffer.from(s.data, "base64"));
      console.log(`readme ${name}: pictures ${(all / 1048576).toFixed(2)} MB, first screen ${(first / 1048576).toFixed(2)} MB`);
    }
    fs.writeFileSync(path.join(dir, "weight.json"), JSON.stringify(weight, null, 1));
    for (const m of new Set(missing)) wrong.push(`not found: ${m}`);
    if (wrong.length) console.log("readme:\n" + wrong.join("\n"));
    assert.deepEqual(wrong, [], "readme");
    assert.deepEqual(errors, [], "console errors");
    console.log(`readme: ${fs.readdirSync(dir).filter((f) => f.endsWith(".png")).length} pictures in ${dir}; all checks passed`);
  } finally {
    await cdp.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); }); // exit: a Chrome that never answered would keep Node waiting
