// The front page as a stranger meets it: README.md and README.ko.md rendered by GitHub's own Markdown API (mode "markdown",
// as GitHub renders a README, with its sanitiser), laid out in a GitHub-like column, in headless Chrome. Pictures, into
// scripts/e2e/out/readme/ (CI keeps them as "readme-screenshots"):
//   first-<lang>-<scheme>-<width>.png   the first screen (1280 x 800 with the README column 838 px wide; 390 x 844 on a phone)
//   whole-<lang>-<scheme>-<width>.png   the whole page
//   ...-<lang>-published-...            the same with the blocks for the published page opened ("<!-- published" ... "published -->")
// and once a control (en, light, 1280, no screenshots): the README with eight films more, which must fail the weight;
// and weight.json: for each, the bytes of every picture the page downloaded and of those on its first screen.
// Checks: GitHub renders it, every picture and every film loads (no 404), the pictures together weigh under 12 MB, each
// film under 2 MB and those of the first screen under 2 MB (light and dark: a <picture> downloads one of its sources), no
// picture drawn out of its proportions, films (docs/img/film/) within one screen height anywhere on the page
// covering at most 3 times the largest film's area (two films side by side in a table count about half of one drawn the
// column's width), no
// console error, and each <picture> shows the source of the theme on screen. The weight counts only what the page on screen
// asked for (its loader), so pictures the page before it was still fetching are not counted twice. A README's
// <picture> may switch only by prefers-color-scheme: GitHub ignores other media, so a phone gets the same pictures.
//   node scripts/e2e/readme.js [outDir]     Env: CHROME_PATH, CDP_PORT (cdp.js), GITHUB_TOKEN (optional, for the rate limit).
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");

const ROOT = path.resolve(__dirname, "../.."), dir = path.resolve(process.argv[2] || path.join(__dirname, "out", "readme"));
const LIMIT_ALL = 12 * 1024 * 1024, LIMIT_FIRST = 2 * 1024 * 1024, LIMIT_FILM = 2 * 1024 * 1024, LIMIT_MOVING = 3;
const TYPES = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
const VIEWS = [[1280, 800], [390, 844]], SCHEMES = ["light", "dark"], LANGS = [["en", "README.md"], ["ko", "README.ko.md"]];

// A GitHub-like column: its font, sizes, colours (light and dark) and the README box. Close enough to judge a first screen.
const CSS = `
:root { color-scheme: light dark; --fg: #1f2328; --bg: #ffffff; --muted: #59636e; --line: #d1d9e0; --link: #0969da; --code: #f6f8fa; }
@media (prefers-color-scheme: dark) { :root { --fg: #f0f6fc; --bg: #0d1117; --muted: #9198a1; --line: #3d444d; --link: #4493f8; --code: #151b23; } }
html { background: var(--bg); }
/* Korean: GitHub names no Korean font, a reader's system has one; CI installs Noto Sans CJK for this check. */
body { margin: 0; color: var(--fg); background: var(--bg); font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, "Noto Sans CJK KR", sans-serif; }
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
    for (const [variant, text] of [["", md], ["-published", published(md)]]) {
      if (text === null) continue;
      // GitHub's sanitiser wraps the <img> of a <picture> in a link, so the browser's own choice of <source> no longer
      // applies; on github.com its themed-picture script chooses by the colour scheme (the only media GitHub documents for a
      // README). Unwrapped here, Chrome chooses as that script does, for light and dark.
      const body = unwrap(await render(text));
      pages[`/readme-${lang}${variant}.html`] = page(lang, file, body);
    }
  }
  // The control: the English README with eight films more (one file under eight addresses) must weigh too much.
  {
    const md = fs.readFileSync(path.join(ROOT, "README.md"), "utf8") + "\n" + [1, 2, 3, 4, 5, 6, 7, 8].map((k) => `<img src="docs/img/film/3d-picker.webp?control=${k}" alt="" width="100%">`).join("\n") + "\n";
    pages["/readme-en-control.html"] = page("en", "README.md", unwrap(await render(md)));
  }
  function unwrap(html) {
    return html.replace(/(<picture>(?:(?!<\/picture>)[\s\S])*?)<a [^>]*>(<img [^>]*>)<\/a>/g, "$1$2");
  }
  function page(lang, file, body) {
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${file}</title><style>${CSS}</style></head><body><article class="box">${body}</article></body></html>`;
  }
  const missing = [];
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (pages[p]) { res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" }); return res.end(pages[p]); }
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
    if (d.method === "Network.responseReceived") bytes.set(d.params.requestId, { url: d.params.response.url, type: d.params.type, loader: d.params.loaderId, size: 0 });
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
    for (const [lang] of LANGS) for (const variant of ["", "-published", "-control"]) for (const scheme of SCHEMES) for (const [w, h] of VIEWS) {
      if (!pages[`/readme-${lang}${variant}.html`]) continue;
      const control = variant === "-control";
      if (control && (scheme !== "light" || w !== 1280)) continue;
      const name = `${lang}${variant}-${scheme}-${w}`;
      await send("Page.navigate", { url: "about:blank" });
      await sleep(200);
      bytes.clear();
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "no-preference" }] });
      const { loaderId } = await send("Page.navigate", { url: `${origin}/readme-${lang}${variant}.html` });
      await waitFor("document.readyState === 'complete' && [...document.images].every((i) => i.complete)", 60000);
      await ev("document.fonts.ready.then(() => true)");
      await sleep(400);
      // What the page shows of each picture: the source it chose and where it stands.
      const shown = JSON.parse(await ev(`JSON.stringify([...document.images].map((i) => ({ src: i.currentSrc, top: i.getBoundingClientRect().top + scrollY, ok: i.naturalWidth > 0, tall: i.getBoundingClientRect().height, wide: i.getBoundingClientRect().width, nw: i.naturalWidth, nh: i.naturalHeight })))`));
      // Each <picture> shows the source of the theme on screen (the one whose media matches), else its <img>.
      const chosen = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll("picture")].map((p) => { const i = p.querySelector("img"), s = [...p.querySelectorAll("source")].find((x) => matchMedia(x.media).matches), a = document.createElement("a"); a.href = s ? s.srcset.trim().split(/\\s+/)[0] : i.getAttribute("src"); return [a.href, i.currentSrc]; }))`));
      for (const [want, got] of chosen) if (want !== got) wrong.push(`${name}: a <picture> shows ${got.replace(origin, "")} where the ${scheme} theme wants ${want.replace(origin, "")}`);
      for (const s of shown) if (!s.ok) wrong.push(`${name}: a picture does not load: ${s.src}`);
      // Drawn in its own proportions (a height given beside a width of 100 % would squash it on a narrow screen).
      for (const s of shown) if (s.ok && s.wide > 0 && Math.abs((s.tall / s.wide) / (s.nh / s.nw) - 1) > 0.03) wrong.push(`${name}: drawn out of proportion: ${s.src} ${Math.round(s.wide)} x ${Math.round(s.tall)} for ${s.nw} x ${s.nh}`);
      const sizeOf = (url) => [...bytes.values()].filter((b) => b.url === url && b.loader === loaderId).reduce((n, b) => Math.max(n, b.size), 0);
      const images = [...bytes.values()].filter((b) => b.type === "Image" && b.loader === loaderId), all = images.reduce((n, b) => n + b.size, 0);
      const first = [...new Set(shown.filter((s) => s.top < h).map((s) => s.src))].reduce((n, u) => n + sizeOf(u), 0);
      // Films within one screen height, by the area they are drawn at (the largest film = 1): for every window that starts
      // at a film's top or ends at its bottom.
      const films = shown.filter((x) => /\/docs\/img\/film\//.test(x.src)), unit = Math.max(1, ...films.map((x) => x.wide * x.tall));
      const within = (y) => films.filter((x) => x.top < y + h && x.top + x.tall > y).reduce((n, x) => n + x.wide * x.tall / unit, 0);
      const moving = Math.round(100 * Math.max(0, ...films.flatMap((x) => [within(x.top), within(x.top + x.tall - h)]))) / 100;
      if (moving > LIMIT_MOVING) wrong.push(`${name}: films of ${moving} times the largest film's area move within one screen height, more than ${LIMIT_MOVING}`);
      weight[name] = { all, first, moving, images: images.map((b) => [b.url.replace(origin, ""), b.size]) };
      for (const b of images) if (/\/docs\/img\/film\//.test(b.url) && b.size > LIMIT_FILM) wrong.push(`${name}: ${b.url.replace(origin, "")} weighs ${(b.size / 1048576).toFixed(2)} MB, more than 2`);
      if (all > LIMIT_ALL) wrong.push(`${name}: the pictures weigh ${(all / 1048576).toFixed(2)} MB, more than 12`);
      if (first > LIMIT_FIRST) wrong.push(`${name}: the first screen's pictures weigh ${(first / 1048576).toFixed(2)} MB, more than 2`);
      if (control) {
        const caught = wrong.filter((m) => m.startsWith(name + ":"));
        wrong.splice(0, wrong.length, ...wrong.filter((m) => !m.startsWith(name + ":")));
        if (!caught.some((m) => /pictures weigh .* more than 12/.test(m))) wrong.push(`control: a README of ${(all / 1048576).toFixed(2)} MB was not caught`);
        console.log(`readme control: ${(all / 1048576).toFixed(2)} MB caught: ${caught.length} messages`);
        continue;
      }
      let s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, `first-${name}.png`), Buffer.from(s.data, "base64"));
      const tall = await ev("Math.ceil(document.documentElement.scrollHeight)");
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: Math.min(tall, 16000), deviceScaleFactor: 1, mobile: w < 600 });
      await sleep(300);
      s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, `whole-${name}.png`), Buffer.from(s.data, "base64"));
      console.log(`readme ${name}: pictures ${(all / 1048576).toFixed(2)} MB, first screen ${(first / 1048576).toFixed(2)} MB, films of at most ${moving} times the largest in one screen`);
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
