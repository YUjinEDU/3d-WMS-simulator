// The answer page (src/ask/) in headless Chrome: screenshots of its states at 360, 768 and 1440 px, light and dark,
// and checks a screenshot cannot make: no console error or CSP report, nothing from a hostile file runs or becomes an
// element, no sideways scrolling at 360 px, every field has a label, the keyboard reaches every control, a chosen file
// gives its answer, Stop stops. With the real engine (dist/ask/engine.js, built by npm run build): the late answer of the
// example is computed in the page, and a day of the dataset the page has never seen is answered while the time to the first
// finished trial and to the final answer, the workers and the memory are written to engine-timing.json in the out folder.
// The runner's time is not a visitor's: its cores, its load and headless Chrome are not a visitor's computer.
// Serves src/ask/ itself as dist/ will hold it (/ask/ and the font at /type/), the built engine and the data from dist/.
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
const DIST = path.join(ROOT, "dist"), BUILT = ["/ask/engine.js", "/ask/trial.js", "/ask/roomlab.js", "/footwear.json", "/cad_layout.json", "/waves.json"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".woff2": "font/woff2" };
function fileFor(url) {
  const p = decodeURIComponent(new URL(url, "http://x").pathname);
  if (p === "/ask/" || p === "/ask") return path.join(ROOT, "src/ask/index.html");
  if (BUILT.includes(p)) return path.join(DIST, p);
  if (p.startsWith("/ask/")) return path.join(ROOT, "src/ask", p.slice(5));
  if (p === "/type/pretendard.css") return path.join(FONT, "pretendardvariable-dynamic-subset.css");
  if (p.startsWith("/type/woff2-dynamic-subset/")) return path.join(FONT, p.slice(6));
  if (p === "/index.html") return path.join(ROOT, "src/static/index.html");
  if (BUILT.includes(p)) return path.join(DIST, p);
  return null;
}
const server = http.createServer((req, res) => {
  const f = fileFor(req.url) && path.resolve(fileFor(req.url)), ask = path.join(ROOT, "src/ask") + path.sep;
  const inside = f && ((f.startsWith(ask) && !f.startsWith(path.join(ask, "answers/cli") + path.sep)) || f.startsWith(FONT + path.sep) || f === path.join(ROOT, "src/static/index.html") || BUILT.some((b) => f === path.join(DIST, b)));
  if (!inside || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("not found"); }
  // Isolated (COOP and COEP), so that performance.measureUserAgentSpecificMemory() can count the workers' memory too; the page
  // asks nothing of another origin, so this changes nothing else.
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store",
    "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" });
  fs.createReadStream(f).pipe(res);
});

const WIDTHS = [360, 768, 1440], SCHEMES = ["light", "dark"];
const EVERYWHERE = ["example", "late", "partial", "refused", "columns", "days", "week", "ask", "atmost", "error", "climb"];
const NARROW_ONLY = ["twodays", "skipped", "deadline", "impossible", "unfinished", "untrusted", "stuck", "reading", "running", "unavailable", "cancelled"];

if (SERVE) server.listen(Number(process.env.PORT || 3042), "127.0.0.1", () => console.log(`http://localhost:${server.address().port}/ask/`));
else (async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const b of BUILT) if (!fs.existsSync(path.join(DIST, b))) throw Error(`dist${b} is missing: run npm run build first`);
  // Days of the dataset the page has never seen (src/ask/make/footwear_csv.js): one answered and timed, one stopped.
  const { rows, csv } = require("../../src/ask/make/footwear_csv"), unseen = {};
  for (const day of ["2023-01-16", "2023-01-13"]) fs.writeFileSync((unseen[day] = path.join(dir, `orders-${day}.csv`)), csv(rows([day]).list));
  // The first 30 orders of 2023-01-16 three ways: UTF-8, CP949 with Korean headers, an Excel workbook. Same rows, so the
  // same answer, read by Chrome's own decoders (File.arrayBuffer, TextDecoder("euc-kr"), DecompressionStream).
  const { encodeCp949, workbook } = require("../test_ask_engine"), list = rows(["2023-01-16"]).list, keep = new Set();
  const small = list.filter((r) => { if (keep.size < 30) keep.add(r[0]); return keep.has(r[0]); }), forms = {
    "small.csv": csv(small),
    "작은.csv": encodeCp949(["주문번호,상품코드,size,수량,주문일시", ...small.map((r) => r.join(","))].join("\r\n") + "\r\n"),
    "small.xlsx": workbook({ head: ["order_id", "sku", "size", "qty", "order_time"], rows: small }) };
  for (const [name, bytes] of Object.entries(forms)) fs.writeFileSync((unseen[name] = path.join(dir, name)), bytes);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`, errors = [];
  const cdp = await launch({ dir, windowSize: "1440,900", onEvent: (d) => {
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) errors.push("console." + d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && ["error", "warning"].includes(d.params.entry.level) && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("exception: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400));
  } });
  const { send, ev } = cdp;
  // a wait that runs out says where the page was: its headline and its address
  const waitFor = async (expr, ms) => {
    try { return await cdp.waitFor(expr, ms); } catch (e) {
      let where = "?";
      try { where = await ev("JSON.stringify([(document.getElementById('ask-head') || {}).textContent || null, location.href])"); } catch (_) { /* the page itself gone */ }
      e.message += ` (the page's headline and address: ${where})`;
      throw e;
    }
  };
  let shots = 0, asked = 0;
  try {
    // motion: false asks for reduced motion, so the day played through (race.js) shows its last picture and a picture is the same every time
    const open = async (query, width, scheme, motion = false) => {
      asked = width;
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: motion ? "no-preference" : "reduce" }] });
      await send("Page.navigate", { url: `${origin}/ask/${query}` });
      // page.js sets data-ready once start() has drawn the state the address asks for (before that a placeholder shows)
      await waitFor("document.readyState === 'complete' && !!document.getElementById('ask-app').getAttribute('data-ready')", 20000);
      // the example's day played through comes after the page (race.js and answers/race.json)
      if (await ev("document.getElementById('ask-app').getAttribute('data-ready') === 'example'")) await waitFor("!!document.querySelector('#ask-race .race[data-ready]')", 20000);
      await ev("document.fonts.ready.then(() => true)");
    };
    // The race's lanes: each crew's time stands the same way in every lane, under the crew on a phone, at its right from 600 px
    // (race.css), never alone on a line under a long name while the others stand beside theirs.
    const laneTimes = async (tag, width) => {
      const lanes = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#ask-race .room .crew')].map((p) => { const b = p.querySelector('b').getBoundingClientRect(), c = p.querySelector('.count').getBoundingClientRect(); return { label: p.querySelector('b').textContent, bTop: b.top, bBottom: b.bottom, bRight: b.right, cTop: c.top, cLeft: c.left, cH: c.height }; }))"));
      for (const l of lanes) {
        if (width < 600) assert.ok(l.cTop >= l.bBottom - 2, `${tag}: ${l.label}: its time is not on a line under the crew`);
        else assert.ok(l.cTop < l.bTop + l.cH && l.cLeft >= l.bRight - 1, `${tag}: ${l.label}: its time is not beside the crew, at its right (${JSON.stringify(l)})`);
      }
    };
    const shoot = async (name) => {
      const height = await ev("Math.ceil(document.documentElement.scrollHeight)");
      await send("Emulation.setDeviceMetricsOverride", { width: asked, height: Math.min(height, 6000), deviceScaleFactor: 1, mobile: asked < 600 });
      await sleep(100);
      const s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(s.data, "base64"));
      shots++;
    };
    // The answer to take along (take.js): the copied text holds the page's own sentences; printed (print media, the folds opened
    // as the Print button and beforeprint do), the answer and its chart show and the form, the buttons, the day played through
    // and the 3D section do not, on one or two A4 pages. The PDF is kept beside the pictures; whether its text can be searched
    // is looked at there first (Chrome's PDF text is compressed).
    const printed = async (name, { scheme = "light", room = false } = {}) => {
      await waitFor("!!document.querySelector('#ask-more .take') && !!window.AskTake", 30000);
      const copy = JSON.parse(await ev("JSON.stringify({ text: AskTake.copyText(), head: document.getElementById('ask-head').textContent, rest: (document.querySelector('#ask-answer .rest') || {}).textContent || '', label: (document.querySelector('#ask-answer .label') || {}).textContent || '' })"));
      const lines = copy.text.split("\n");
      assert.ok(lines.includes(copy.head) && (!copy.rest || lines.includes(copy.rest)) && (!copy.label || lines.includes(copy.label)), `${name}: the copied text lacks the page's sentences: ${JSON.stringify(copy).slice(0, 600)}`);
      await ev("AskTake.prepare(), true");
      await send("Emulation.setEmulatedMedia", { media: "print", features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] });
      const seen = JSON.parse(await ev(`JSON.stringify((() => { const shown = (q) => { const n = document.querySelector(q); return !!n && getComputedStyle(n).display !== "none" && n.getClientRects().length > 0; };
        return { head: shown("#ask-head"), chart: shown("#ask-answer figure.chart"), assumed: shown("#ask-more .assumed li"), room: shown("#ask-answer .take-room svg"), form: shown(".yours"), take: shown(".take"), race: shown("#ask-race"), watch: shown(".watch"),
          bg: getComputedStyle(document.body).backgroundColor }; })())`));
      console.log(`ask page, printed ${name}: ${JSON.stringify(seen)}`);
      assert.ok(seen.head && seen.chart && seen.assumed && !seen.form && !seen.take && !seen.race && !seen.watch && seen.room === room && /255, 255, 255/.test(seen.bg), `${name}: printed, the page shows ${JSON.stringify(seen)}`);
      await shoot(name);
      const pdf = Buffer.from((await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: false })).data, "base64");
      fs.writeFileSync(path.join(dir, name + ".pdf"), pdf);
      const raw = pdf.toString("latin1"), counts = [...raw.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => +(m[1] || m[2]));
      const pages = counts.length ? Math.max(...counts) : (raw.match(/\/Type\s*\/Page(?!s)\b/g) || []).length;
      console.log(`ask page, printed ${name}: ${pages} A4 page(s), ${pdf.length} bytes`);
      assert.ok(pages >= 1 && pages <= 2, `${name}: printed on ${pages} pages, not one or two`);
      await send("Emulation.setEmulatedMedia", { media: "", features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] });
      await ev("AskTake.restore(), true");
    };
    // What every state must hold, in the browser. Layout faults are collected, so that every picture is still taken.
    const wrong = [];
    const sound = async (label) => {
      assert.equal(await ev("document.title === '1'"), false, `${label}: a hostile file name ran as code`);
      // The room form draws the room itself (room.js, createElementNS): an svg is right inside it and nowhere else.
      assert.equal(await ev("![...document.querySelectorAll('[onerror],[onload],script:not([src]),img,svg')].some((n) => n.localName !== 'svg' || n.attributes.onload || n.attributes.onerror || !n.closest('#ask-room'))"), true, `${label}: a hostile file name became an element`);
      // Against the width we asked for: a phone zooms out when something is too wide, and innerWidth grows with it.
      const wide = await ev("Math.max(document.documentElement.scrollWidth, innerWidth)");
      if (wide > asked + 1) wrong.push(`${label}: ${wide} px wide on a screen of ${asked} px`);
      // The answer box ends where its text ends (padding aside); from 900 px it may end where the steps beside it end instead,
      // the two cards being as tall as each other.
      const [empty, besides] = await ev("(() => { const a = document.querySelector('.answer'), y = document.querySelector('#ask-main > .yours'), b = a.getBoundingClientRect().bottom; return [Math.round(b - Math.max(...[...a.querySelectorAll('*')].map((e) => e.getBoundingClientRect().bottom))), innerWidth >= 900 && Math.abs(b - y.getBoundingClientRect().bottom) <= 1]; })()");
      if (empty > 40 && !besides) wrong.push(`${label}: ${empty} px of nothing at the end of the answer box`);
      // A table of three columns or fewer (the why table) fits the screen; only the wide crew table may scroll sideways.
      const scrolls = await ev("[...document.querySelectorAll('.tablewrap')].filter((w) => w.offsetParent && w.querySelector('tr').children.length <= 3 && w.scrollWidth > w.clientWidth + 1).length");
      if (scrolls) wrong.push(`${label}: ${scrolls} narrow table(s) scroll sideways`);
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
    // The visitor's own file is on the first screen: at 1440x900 the answer, the chart and the drop zone are all in view; on a
    // phone the drop zone comes first, on the first screen, and the example's day played through right after its chart.
    const where = "JSON.stringify(Object.fromEntries([['head', '#ask-head'], ['chart', '#ask-answer figure.chart'], ['reason', '#ask-answer .said > .limit'], ['race', '#ask-race'], ['drop', '#ask-drop']].map(([k, s]) => { const n = document.querySelector(s); if (!n) return [k, null]; const r = n.getBoundingClientRect(); return [k, { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY) }]; })))";
    for (const lang of ["en", "ko"]) {
      await open(`?lang=${lang}`, 1440, "light");
      const at = JSON.parse(await ev(where));
      console.log(`ask page, 1440x900 ${lang}: headline ${at.head.top}-${at.head.bottom}, chart ${at.chart.top}-${at.chart.bottom}, drop zone ${at.drop.top}-${at.drop.bottom} px`);
      for (const k of ["head", "chart", "drop"]) assert.ok(at[k].top >= 0 && at[k].bottom <= 900, `1440x900 ${lang}: the ${k} is not on the first screen (${at[k].top} to ${at[k].bottom} px)`);
      await open(`?lang=${lang}`, 360, "light");
      const phone = JSON.parse(await ev(where));
      console.log(`ask page, 360 px ${lang}: drop zone ${phone.drop.top}-${phone.drop.bottom}, headline at ${phone.head.top}, chart ends at ${phone.chart.bottom}, the race ${phone.race.top}-${phone.race.bottom} px`);
      const said = Math.max(phone.chart.bottom, phone.reason ? phone.reason.bottom : 0); // the chart, then the reason under it
      assert.ok(phone.race.bottom - phone.race.top > 200 && phone.race.top > said && phone.race.top - said < 320, `360 px ${lang}: the day played through is not right after the chart and its reason (chart ends ${phone.chart.bottom}, reason ${phone.reason && phone.reason.bottom}, race ${phone.race.top}-${phone.race.bottom})`);
      assert.ok(phone.drop.bottom < phone.head.top && phone.drop.bottom <= 640, `360 px ${lang}: the drop zone is not first, on the first screen (drop ${phone.drop.top}-${phone.drop.bottom}, headline at ${phone.head.top})`);
    }
    // A file of several days (a real week of the dataset): the headline, the first day's chart and the drop zone on the first
    // screen at 1440x900; where the second day's chart ends is reported.
    const weekAt = "JSON.stringify(Object.fromEntries([['head', '#ask-head'], ['chart', '#ask-answer .part figure.chart'], ['drop', '#ask-drop']].map(([k, s]) => { const r = document.querySelector(s).getBoundingClientRect(); return [k, { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY) }]; })))";
    for (const lang of ["en", "ko"]) {
      await open(`?state=week&lang=${lang}`, 1440, "light");
      const at = JSON.parse(await ev(weekAt)), second = await ev("(() => { const c = document.querySelectorAll('#ask-answer .part figure.chart'); return c.length === 2 ? Math.round(c[1].getBoundingClientRect().bottom + scrollY) : -1; })()");
      console.log(`ask page, several days, 1440x900 ${lang}: headline ${at.head.top}-${at.head.bottom}, first chart ${at.chart.top}-${at.chart.bottom}, second chart ends ${second}, drop zone ${at.drop.top}-${at.drop.bottom} px`);
      assert.ok(second > 0, `several days ${lang}: not two charts`);
      for (const k of ["head", "chart", "drop"]) assert.ok(at[k].top >= 0 && at[k].bottom <= 900, `several days, 1440x900 ${lang}: the ${k} is not on the first screen (${at[k].top} to ${at[k].bottom} px)`);
    }
    // Printed: the example (from a dark screen: the paper is light), in Korean, and a late day.
    for (const [query, name, scheme] of [["?lang=en", "print-example-en", "dark"], ["?lang=ko", "print-example-ko", "light"], ["?state=late&lang=en", "print-late-en", "light"]]) {
      await open(query, 1440, scheme);
      await printed(name, { scheme });
    }
    // The day played through: three rooms under one clock, each ending at its own finish; one moment of the day by the
    // slider, the last picture with reduced motion, and without it the clock runs by itself once the rooms are in view.
    const RACE = require("../../src/ask/answers/race.json"), clockOf = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;
    const finishes = RACE.crews.map((c) => clockOf(RACE.origin + Math.round(c.packedAt))).join(",");
    for (const [lang, width, scheme] of [["en", 1440, "light"], ["en", 1440, "dark"], ["ko", 360, "light"], ["en", 360, "dark"]]) {
      await open(`?lang=${lang}`, width, scheme);
      assert.equal(await ev("document.querySelectorAll('#ask-race .room').length"), 3, `race ${lang} ${width}: not three rooms`);
      assert.equal(await ev("[...document.querySelectorAll('#ask-race .room .done')].every((d) => !d.hidden)"), true, `race ${lang} ${width}: with reduced motion the last picture shows every room done`);
      assert.equal(await ev("[...document.querySelectorAll('#ask-race .room .at')].map((e) => e.textContent).join(',')"), finishes, `race ${lang} ${width}: the finishes are not the trace's`);
      await laneTimes(`race ${lang} ${width}`, width);
      const box = await ev("(() => { const r = document.querySelector('#ask-race .race').getBoundingClientRect(), c = document.querySelector('#ask-race canvas').getBoundingClientRect(); return [Math.round(r.width), Math.round(c.width), Math.round(c.height)].join(' x '); })()");
      console.log(`race ${lang} ${width} ${scheme}: box, room ${box} px; finishes ${finishes}`);
      await ev("(() => { const r = document.querySelector('#ask-race input[type=range]'); r.value = String(r.min * 1 + (r.max - r.min) * 0.55); r.dispatchEvent(new Event('input')); return true; })()");
      const mid = await ev("document.querySelector('#ask-race .race').getAttribute('data-at')");
      const undone = await ev("[...document.querySelectorAll('#ask-race .room .done')].filter((d) => d.hidden).length");
      assert.equal(undone, 3, `race ${lang} ${width}: the slider at 55 % of the day (clock ${mid}) leaves ${undone} of 3 rooms still working`);
      await shoot(`race-${mid.replace(":", "")}-${lang}-${width}-${scheme}`);
    }
    // Step 2, the visitor's room: one line and a button; the form (room.js, mounted by page.js) opens under the answer and
    // the steps (on a phone under its button), a changed number is said in the line, and the form closes back to it. The
    // caution line links to the step.
    const STEP = { en: require("../../src/ask/words.en.js").roomStep, ko: require("../../src/ask/words.ko.js").roomStep };
    const RW = { en: require("../../src/ask/room.words.en.js"), ko: require("../../src/ask/room.words.ko.js") };
    // The buttons of the open form whose background is the page's accent (filled), by class.
    const filled = async () => JSON.parse(await ev(`(() => { const probe = document.createElement('i'); probe.style.background = 'var(--accent)'; document.getElementById('ask-room').appendChild(probe);
      const accent = getComputedStyle(probe).backgroundColor; probe.remove();
      return JSON.stringify([...document.querySelectorAll('#ask-room button, #ask-room .button')].filter((b) => b.offsetParent !== null && getComputedStyle(b).backgroundColor === accent).map((b) => b.className)); })()`));
    for (const [lang, width, scheme] of [["en", 1440, "light"], ["ko", 1440, "dark"], ["en", 360, "dark"], ["ko", 360, "light"]]) {
      const w = STEP[lang];
      await open(`?lang=${lang}`, width, scheme);
      // the headline the program gives the focus to is not a control: no ring round it
      assert.equal(await ev("(document.getElementById('ask-head').focus(), getComputedStyle(document.getElementById('ask-head')).outlineStyle)"), "none", `room ${lang} ${width}: the focused headline has a ring`);
      assert.equal(await ev("document.querySelector('.caution a').getAttribute('href')"), "#ask-step-room", `room ${lang} ${width}: the caution line is not the way in to step 2`);
      assert.equal(await ev("document.getElementById('ask-room-line').textContent"), w.example, `room ${lang} ${width}: step 2 does not say the example's room is played`);
      assert.equal(await ev("document.getElementById('ask-room').hidden"), true, `room ${lang} ${width}: the form is open before anybody asked`);
      await ev("document.getElementById('ask-step-room').scrollIntoView(), true");
      await shoot(`room-step-${lang}-${width}-${scheme}`);
      await ev("document.getElementById('ask-room-open').click(), true");
      await waitFor("!!document.querySelector('#ask-room svg.rm-plan') || document.getElementById('ask-room-form').getAttribute('data-room') === 'no-lab'", 30000);
      assert.ok(await ev("!!document.querySelector('#ask-room svg.rm-plan')"), `room ${lang} ${width}: the form did not draw the room on the answer page`);
      assert.equal(await ev("document.getElementById('ask-room-open').getAttribute('aria-expanded')"), "true", `room ${lang} ${width}: the button does not say the form is open`);
      // From 900 px: the form beside the steps, where the answer was, as wide, its top level with theirs, its drawing beside its
      // numbers, the answer under it. Narrower: directly under the steps (its button), as wide.
      const across = await ev(`(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(), r = b('#ask-room'), a = b('#ask-main > .answers'), y = b('#ask-main > .yours'), plan = b('#ask-room svg.rm-plan'), wide = ${width} >= 900;
        return { left: Math.round(r.left - (wide ? a.left : y.left)), right: Math.round(r.right - (wide ? a.right : y.right)), below: Math.round(wide ? r.top - y.top : r.top - y.bottom), answer: Math.round(a.top - r.bottom), plan: Math.round(plan.width) }; })()`);
      const at = width >= 900 ? Math.abs(across.below) <= 2 && across.answer >= 0 && across.plan >= 400 : across.below >= 0 && across.below < 40;
      if (!(Math.abs(across.left) <= 1 && Math.abs(across.right) <= 1 && at)) wrong.push(`room ${lang} ${width}: the form is not beside the steps above the answer (from 900 px) or under them (${JSON.stringify(across)})`);
      await ev("document.getElementById('ask-room').scrollIntoView(), true");
      await shoot(`room-open-${lang}-${width}-${scheme}`);
      // One filled button in the open form, "How many people does this room need?"; the steppers, the units, "What if" and its
      // ready changes are quiet, the chosen ones too (said by aria-pressed). The list's field is the page's file button.
      const quiet = (got, when) => { if (!(got.length === 1 && /\brm-people\b/.test(got[0]))) wrong.push(`room ${lang} ${width} ${when}: ${got.length} filled buttons in the open form (${got.join(" | ")}); one is meant, How many people`); };
      quiet(await filled(), "open");
      const list = JSON.parse(await ev("JSON.stringify((() => { const i = document.getElementById('rm-list-file'), l = document.querySelector('.rm-list label.button[for=rm-list-file]'); return i && { hidden: i.getBoundingClientRect().width <= 1, label: l && l.textContent, shown: !!l && l.offsetParent !== null }; })())"));
      if (list && !(list.hidden && list.shown && list.label === RW[lang].list.choose)) wrong.push(`room ${lang} ${width}: the list's field is not the page's file button (${JSON.stringify(list)})`);
      await ev("(() => { document.querySelector('#ask-room .rm-whatif').click(); const b = [...document.querySelectorAll('#ask-room .rm-ready')].find((x) => !x.disabled); if (b) b.click(); return true; })()");
      assert.ok(await ev("!!document.querySelector('#ask-room .rm-ready[aria-pressed=true]') && !!document.querySelector('#ask-room [data-unit][aria-pressed=true]')"), `room ${lang} ${width}: no ready change or unit pressed`);
      quiet(await filled(), "a ready change pressed");
      await ev("document.querySelector('#ask-room .rm-readies').scrollIntoView({ block: 'center' }), true");
      await shoot(`room-whatif-${lang}-${width}-${scheme}`);
      await ev("(() => { document.querySelector('#ask-room .rm-back').click(); document.querySelector('#ask-room .rm-whatif').click(); return true; })()");
      await ev("document.querySelector('#ask-room .rm-plus').click(), true"); // one aisle more: now the visitor's own room
      await waitFor(`document.getElementById('ask-room-line').textContent !== ${JSON.stringify(w.example)}`, 5000);
      const line = await ev("document.getElementById('ask-room-line').textContent");
      assert.ok(line.startsWith(w.yours(7, "", 1, "").slice(0, 6)) && /\d/.test(line), `room ${lang} ${width}: step 2 says "${line}" after a change`);
      await ev("document.querySelector('#ask-room .roomclose button').click(), true");
      assert.equal(await ev("document.getElementById('ask-room').hidden && document.activeElement === document.getElementById('ask-room-open')"), true, `room ${lang} ${width}: closing leaves the form open or the focus elsewhere`);
      await ev("document.getElementById('ask-step-room').scrollIntoView(), true");
      await shoot(`room-changed-${lang}-${width}-${scheme}`);
    }
    // A room in the address (a link, a reload): said in step 2 before the form opens.
    await open("?lang=en&room=6-9.6-1.5-4-6-m-u-c24", 1440, "light");
    await waitFor(`document.getElementById('ask-room-line').textContent === ${JSON.stringify(STEP.en.yours(6, "9.6 m", 4, STEP.en.carry[24]))}`, 30000);
    // The room behind the # (room.js addressWith): read the same; a link inside the page (to the file, to the answer) goes to its
    // place and leaves the room in the address; the language switch keeps it; a reload reads it again.
    const ROOM_AT = "#room=6-9.6-1.5-4-6-m-u-c24";
    await open(`?lang=en${ROOM_AT}`, 1440, "light");
    await waitFor(`document.getElementById('ask-room-line').textContent === ${JSON.stringify(STEP.en.yours(6, "9.6 m", 4, STEP.en.carry[24]))} && !!window.AskRoomStep`, 30000);
    for (const to of ["ask-answer"]) {
      await ev(`document.querySelector('a[href="#${to}"]').click(), true`);
      const after = JSON.parse(await ev("JSON.stringify({ hash: location.hash, search: location.search, focus: document.activeElement && document.activeElement.id })"));
      assert.ok(after.hash === ROOM_AT && after.focus === to, `the link to #${to} took the room out of the address or did not go there (${JSON.stringify(after)})`);
    }
    await ev("document.querySelector('a.lang').click(), true");
    await waitFor("document.documentElement.lang === 'ko'", 20000);
    assert.ok(await ev(`location.hash === ${JSON.stringify(ROOM_AT)} && /lang=ko/.test(location.search) && !/room=/.test(location.search)`), `the language switch: ${await ev("location.search + location.hash")}`);
    await send("Page.reload", {});
    await waitFor("document.readyState === 'complete' && !!document.getElementById('ask-app').getAttribute('data-ready')", 20000);
    await waitFor(`document.getElementById('ask-room-line').textContent === ${JSON.stringify(STEP.ko.yours(6, "9.6 m", 4, STEP.ko.carry[24]))}`, 30000);
    console.log(`ask page: the room behind the # kept by the links, the language switch and a reload (${await ev("location.search + location.hash")})`);
    assert.deepEqual(wrong.filter((x) => x.startsWith("room ")), [], "room layout"); // after every room picture is taken
    await open("?lang=en", 1440, "light", true);
    await ev("document.querySelector('#ask-race').scrollIntoView(), true");
    const t1 = await ev("document.querySelector('#ask-race .race').getAttribute('data-at')");
    await sleep(2500);
    const t2 = await ev("document.querySelector('#ask-race .race').getAttribute('data-at')"), label = await ev("document.querySelector('#ask-race .racecontrols button').textContent");
    console.log(`race in motion: ${t1} then ${t2} after 2.5 s, button "${label}"`);
    assert.ok(t2 > t1 && label === "Pause", `race: the clock does not run by itself once in view (${t1}, then ${t2}; ${label})`);
    await shoot("race-moving-en-1440-light");
    // What was read of a visitor's file, with the form to correct it opened on what was read (the example's own file is not read out).
    await open("?state=days&lang=en", 1440, "light");
    await ev("document.querySelector('#ask-answer .reading details').open = true");
    assert.equal(await ev("[...document.querySelectorAll('#ask-answer .reading select')].map((s) => s.selectedOptions[0].textContent).join(',')"), "order_id,sku,size,qty,order_time", "the column form does not open on what was read");
    await shoot("reading-fix-en-1440-light");
    // The example opens without a click, and its answer is the saved one.
    await open("?lang=en", 1440, "light");
    const saved = JSON.parse(fs.readFileSync(path.join(ROOT, "src/ask/answers/example.json"), "utf8")).words.en.answer, shown = await ev("document.getElementById('ask-head').textContent");
    assert.ok(shown.length > 40 && saved.startsWith(shown), `the page opens on "${shown}", the saved answer is "${saved}"`);
    // Keyboard alone: Tab reaches the way back to the 3D warehouse, the language link, the file chooser, the deadline, the room's button.
    const reached = new Set();
    for (let i = 0; i < 40; i++) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      reached.add(await ev("(document.activeElement.id || document.activeElement.className || document.activeElement.tagName) + ''"));
    }
    for (const want of ["home", "lang", "ask-file", "ask-deadline", "ask-room-open"]) assert.ok(reached.has(want), `keyboard: Tab never reaches ${want} (reached ${[...reached].join(", ")})`);
    // A chosen file: the example with a deadline of 12:00 runs crew by crew and ends on the late answer.
    await ev("document.getElementById('ask-deadline').value = '12:00'");
    const choose = async (file) => {
      const { root } = await send("DOM.getDocument", { depth: -1 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#ask-file" });
      await send("DOM.setFileInputFiles", { nodeId, files: [path.isAbsolute(file) ? file : path.join(ROOT, "src/ask/examples", file)] });
    };
    await waitFor("!!window.AskEngine", 30000); // loaded once the page is there (page.js), not with it
    assert.equal(await ev("!!window.AskEngine"), true, "the page has no engine (dist/ask/engine.js did not load)");
    // When the first trial ends and when the answer comes, as the page's engine sees them (its onProgress and its promise).
    await ev(`(() => { const e = window.AskEngine, ask = e.ask; e.ask = (f, o, p) => { const t = window.__timing = { start: performance.now(), first: null, final: null, trials: 0, estimate: null, firstRound: null };
      return ask(f, o, (d, x) => { if (d > 0 && t.first === null) t.first = performance.now(); t.trials = d;
        if (x && x.estimate && t.estimate === null) t.estimate = { ...x.estimate, at: performance.now() };
        if (x && x.rounds && x.rounds.length && t.firstRound === null) t.firstRound = performance.now(); if (p) p(d, x); }).then((a) => { t.final = performance.now(); window.__answer = a; return a; }); }; return true; })()`);
    // Each file starts with no timing, so a wait cannot be met by the run before it.
    const fresh = () => ev("(window.__timing = null, window.__answer = null, true)");
    const done = "window.__timing && window.__timing.final !== null || /^(Error|This file|Something)/.test(document.getElementById('ask-head').textContent)";
    const SAME = ["answer", "limit", "table", "problems", "assumptions", "decision", "orders"];
    const answerOf = async () => JSON.parse(await ev(`JSON.stringify(window.__answer && Object.fromEntries(${JSON.stringify(SAME)}.map((k) => [k, window.__answer[k]])))`));
    await fresh();
    await choose("footwear-2023-01-12.csv");
    await waitFor("document.querySelector('.answer.busy') !== null", 10000);
    await shoot("chosen-running-en-1440-light");
    await waitFor("/^No crew of up to 8 pickers/.test(document.getElementById('ask-head').textContent) || /^(Error|This file)/.test(document.getElementById('ask-head').textContent)", 360000);
    assert.match(await ev("document.getElementById('ask-head').textContent"), /^No crew of up to 8 pickers/, "the late answer computed in the page");
    // The whole answer, as the command line gave it (src/ask/answers/cli/late.json; scripts/test_ask_engine.js shows the
    // bundle equal to the command line in Node, this shows it in Chrome).
    const cliLate = JSON.parse(fs.readFileSync(path.join(ROOT, "src/ask/answers/cli/late.json"), "utf8")), pageLate = await answerOf();
    for (const k of SAME) assert.equal(JSON.stringify(pageLate[k]), JSON.stringify(cliLate[k]), `the late answer computed in Chrome differs from the command line's in ${k}`);
    assert.equal(await ev("document.activeElement.id"), "ask-head", "focus is not on the new answer");
    await shoot("chosen-final-en-1440-light");
    const late = await ev("JSON.stringify(window.__timing)");
    // A day the page has never seen, no deadline: the time to the first trial and to the answer, workers and memory.
    await ev("document.getElementById('ask-deadline').value = ''");
    await fresh();
    await choose(unseen["2023-01-16"]);
    // While it runs: the estimate is said, and the first round's crews are drawn before the answer.
    await waitFor("!!document.querySelector('.answer.busy .progress .hint') || " + done, 60000);
    await waitFor("!!document.querySelector('.answer.busy figure.chart') || " + done, 360000);
    if (await ev("!!document.querySelector('.answer.busy figure.chart')")) await shoot("unseen-running-en-1440-light");
    await waitFor(done, 360000);
    const head = await ev("document.getElementById('ask-head').textContent");
    assert.match(head, /^\d pickers? (and \d packers? )?(is|are) enough|^No crew/, `a day the page has never seen: ${head}`);
    await shoot("unseen-final-en-1440-light");
    // The visitor's own day played through: its place says it is being prepared, then the three plans of the answer's tries.
    if (/^\d pickers? /.test(head)) {
      assert.ok(await ev("!!document.querySelector('#ask-race .race.preparing, #ask-race .race[data-ready]')"), "the own file's race: nothing in its place once the answer is there");
      const began = Date.now();
      await waitFor("!!document.querySelector('#ask-race .race[data-ready]')", 240000);
      const rooms = await ev("[...document.querySelectorAll('#ask-race .room .crew b, #ask-race .room .crew strong')].map((e) => e.textContent).join(', ') || document.querySelectorAll('#ask-race .room').length");
      assert.ok(await ev("document.querySelectorAll('#ask-race .room').length >= 2 && document.querySelectorAll('#ask-race .room.chosen').length === 1"), `the own file's race: rooms ${rooms}`);
      console.log(`ask page engine: the own day's race (${rooms}) came ${((Date.now() - began) / 1000).toFixed(1)} s after the answer`);
      await shoot("unseen-race-en-1440-light");
    }
    assert.ok(await ev("window.__timing.estimate !== null && window.__timing.firstRound !== null && window.__timing.firstRound < window.__timing.final"), "while it ran: no estimate, or no crews before the answer");
    const timing = JSON.parse(await ev("JSON.stringify(window.__timing)")), about = JSON.parse(await ev("JSON.stringify(window.AskEngine.about())"));
    const memory = await ev(`(async () => {
      const main = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 2 ** 20) : null;
      if (!self.crossOriginIsolated || !performance.measureUserAgentSpecificMemory) return JSON.stringify({ mainHeapMB: main, allMB: null, why: "not isolated or no measureUserAgentSpecificMemory" });
      const all = await Promise.race([performance.measureUserAgentSpecificMemory(), new Promise((r) => setTimeout(() => r(null), 30000))]);
      return JSON.stringify({ mainHeapMB: main, allMB: all && Math.round(all.bytes / 2 ** 20), parts: all && all.breakdown.filter((b) => b.bytes).length });
    })()`);
    const report = { day: "2023-01-16", answer: head, firstTrialSec: +((timing.first - timing.start) / 1000).toFixed(1), firstRoundSec: timing.firstRound && +((timing.firstRound - timing.start) / 1000).toFixed(1),
      answerSec: +((timing.final - timing.start) / 1000).toFixed(1), estimate: timing.estimate && { rows: timing.estimate.rows, jobs: timing.estimate.jobs, lowSec: timing.estimate.lowSec, highSec: timing.estimate.highSec },
      trials: timing.trials, workers: about.workers, jobs: about.jobs, cores: await ev("navigator.hardwareConcurrency"), memory: JSON.parse(memory), lateRun: JSON.parse(late),
      note: "the runner's time, not a visitor's: CI cores, load and headless Chrome; memory read after the answer, not the peak" };
    fs.writeFileSync(path.join(dir, "engine-timing.json"), JSON.stringify(report, null, 1));
    console.log("ask page engine: " + JSON.stringify(report));
    // A web shop's export, times round the clock: the answer asks the day of work it assumed under its sentences; the times
    // written play the day again; emptied, people assumes them again (and later files are played without them).
    const TIMES = require("../../src/ask/times.words.en.js"), setTimes = (start, cutoff) => ev(`(() => { document.getElementById("ask-start").value = ${JSON.stringify(start)}; document.getElementById("ask-cutoff").value = ${JSON.stringify(cutoff)};
      [...document.querySelectorAll("#ask-times button")].find((b) => b.textContent === ${JSON.stringify(TIMES.timesRun)}).click(); return true; })()`);
    await fresh();
    await choose(path.join(ROOT, "lab/samples/people/webshop.csv"));
    await waitFor(done, 240000);
    await waitFor("!!document.getElementById('ask-start')", 20000);
    const shopDay = JSON.parse(await ev("JSON.stringify({ start: document.getElementById('ask-start').value, cutoff: document.getElementById('ask-cutoff').value, assumed: window.__answer.workday.assumed })"));
    assert.ok(shopDay.start === "08:00" && shopDay.cutoff === "08:00" && shopDay.assumed.start && shopDay.assumed.cutoff, `a web shop's file: the day of work not asked as assumed (${JSON.stringify(shopDay)})`);
    await ev("document.getElementById('ask-times').scrollIntoView(), true");
    await shoot("times-en-1440-light");
    await fresh();
    await setTimes("07:00", "14:00");
    await waitFor(done, 240000);
    const given = JSON.parse(await ev("JSON.stringify(window.__answer.workday)"));
    assert.ok(given.start === "07:00" && given.cutoff === "14:00" && !given.assumed.start && !given.assumed.cutoff, `a web shop's file: the times given were not played (${JSON.stringify(given)})`);
    console.log(`ask page engine: a web shop's day of work asked and played with 07:00 and 14:00: ${await ev("document.getElementById('ask-head').textContent")}`);
    await fresh();
    await setTimes("", "");
    await waitFor(done, 240000);
    assert.ok(await ev("window.__answer.workday.assumed.start === true"), "a web shop's file: emptied, the start is not assumed again");
    await printed("print-webshop-en"); // a day that climbs (no deadline): the crews named, copied and printed
    // its race: a lane per crew named, at their end (reduced motion), seen once at 1440 and 360 px
    await waitFor("!document.querySelector('#ask-race .race.preparing')", 240000);
    if (await ev("!!document.querySelector('#ask-race .race[data-ready]')")) {
      const lanes = JSON.parse(await ev("JSON.stringify([document.querySelectorAll('#ask-race .room').length, window.__answer.decision.mode, ((window.__answer.decision.climb || {}).named || []).length])"));
      assert.ok(lanes[1] !== "climb" || lanes[0] === lanes[2], `the race of a day that climbs: ${lanes[0]} lanes for ${lanes[2]} crews named`);
      for (const width of [1440, 360]) {
        asked = width;
        await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        await ev("document.getElementById('ask-race').scrollIntoView(), true");
        await laneTimes(`race of a climb day ${width}`, width);
        await shoot(`race-climb-en-${width}-light`);
      }
      asked = 1440;
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    } else console.log("ask page engine: the web shop's day has no race");
    // Three forms of the same rows give one answer in Chrome.
    const small = {};
    for (const name of ["small.csv", "작은.csv", "small.xlsx"]) {
      await fresh();
      await choose(unseen[name]);
      await waitFor(done, 180000);
      small[name] = await answerOf();
      assert.ok(small[name] && small[name].decision, `${name}: no answer in Chrome (${await ev("document.getElementById('ask-head').textContent")})`);
    }
    for (const name of ["작은.csv", "small.xlsx"]) assert.equal(JSON.stringify(small[name].decision), JSON.stringify(small["small.csv"].decision), `${name} read in Chrome gives another decision than the same rows in UTF-8`);
    console.log(`ask page engine: UTF-8, CP949 and xlsx of the same rows agree in Chrome: ${small["small.csv"].answer.split(". ")[0]}`);
    // The visitor's own room: step 2 opens the form, its people button asks the file shown above in that room; the answer says
    // it is the room (label, caution, the room's sentences), the 3D link says it shows the example's warehouse, and the race
    // plays the room's floor.
    const ROOM_WORDS = require("../../src/ask/words.en.js");
    await ev("document.getElementById('ask-room-open').click(), true");
    await waitFor("!!document.querySelector('#ask-room .rm-people')", 30000);
    await fresh();
    await ev("document.querySelector('#ask-room .rm-people').click(), true");
    await waitFor(done, 240000);
    await waitFor("!!(document.getElementById('ask-watch-what').textContent || document.getElementById('ask-watch-room').textContent)", 30000); // watch.words loads after the answer
    const inRoom = JSON.parse(await ev("JSON.stringify({ label: document.querySelector('.answer .label').textContent, caution: document.querySelector('.answer .caution').textContent, room: !!(window.__answer && window.__answer.ctx && window.__answer.ctx.room), head: document.getElementById('ask-head').textContent, watch: document.getElementById('ask-watch-day').hidden ? document.getElementById('ask-watch-room').textContent : document.getElementById('ask-watch-what').textContent, said: (window.__answer && window.__answer.words.en.assumptions || []).find((a) => a.startsWith('The room: ')) || null })"));
    assert.ok(inRoom.room && inRoom.label === ROOM_WORDS.roomLabel("small.xlsx") && inRoom.caution === ROOM_WORDS.cautionRoom && (inRoom.watch === require("../../src/ask/watch.words.en.js").room || Object.values(require("../../src/ask/watch.words.en.js").not).includes(inRoom.watch)) && inRoom.said, `the people button: not an answer in the room (${JSON.stringify(inRoom)})`);
    console.log(`ask page engine: in the visitor's room: ${inRoom.head} ${inRoom.said}`);
    // "the answer" stands only beside the sentence's own time (a chart of other packers marks no row)
    const marked = await ev("(() => { const v = document.querySelector('#ask-answer .crow.chosen .cval'); return v ? v.firstChild.textContent.trim() : null; })()");
    assert.ok(marked === null || inRoom.head.includes(marked), `the room's chart marks ${marked} as the answer, the sentence says: ${inRoom.head}`);
    await ev("document.getElementById('ask-answer').scrollIntoView(), true");
    await shoot("room-answer-en-1440-light");
    await printed("print-room-en", { room: true });
    // The race of the room's day: left out when only one crew could run (a file of few orders), so it is shot only if it came.
    if (/^\d pickers? /.test(inRoom.head)) {
      await waitFor("!document.querySelector('#ask-race .race.preparing')", 240000);
      if (await ev("!!document.querySelector('#ask-race .race[data-ready]')")) {
        await ev("document.getElementById('ask-race').scrollIntoView(), true");
        await shoot("room-race-en-1440-light");
      } else console.log("ask page engine: the room's day has no race (one crew only), and the page says nothing of it");
      assert.ok(await ev("!document.querySelector('#ask-race .race:not([data-ready])')"), "the room's race: something half-made in its place");
    }
    // The changed room: "What if" open, a ready change, its people button asks the same file in it; the label says so, and
    // the line under the button names both rooms' crews and finishes.
    await ev("(() => { const t = document.querySelector('#ask-room .rm-whatif'); if (t.getAttribute('aria-expanded') !== 'true') t.click(); return true; })()");
    await ev("(() => { const b = [...document.querySelectorAll('#ask-room .rm-ready')].find((x) => !x.disabled); if (b) b.click(); return !!b; })()");
    await waitFor("!document.querySelector('#ask-room .rm-people-then').disabled", 10000);
    await fresh();
    await ev("document.querySelector('#ask-room .rm-people-then').click(), true");
    await waitFor(done, 240000);
    await waitFor("document.querySelector('#ask-room .rm-both').textContent !== ''", 10000);
    const both = JSON.parse(await ev("JSON.stringify({ head: document.getElementById('ask-head').textContent, label: document.querySelector('.answer .label').textContent, both: document.querySelector('#ask-room .rm-both').textContent })"));
    assert.ok(both.label === ROOM_WORDS.roomLabel("small.xlsx") + ROOM_WORDS.changedRoom && /^Your room as it is: .+\. As you would change it: .+\.$/.test(both.both), `the changed room's answer: ${JSON.stringify(both)}`);
    // the changed room's crew is the one its headline names, with its finish (a chart row at other packers once said "no crew")
    const thenCrew = both.both.split("As you would change it: ")[1], named = /^(\d+ pickers?) and \d+ packers?, the last order packed at \d\d:\d\d\.$/.exec(thenCrew);
    assert.ok(/^No crew/.test(both.head) || (named && both.head.includes(named[1])), `the changed room's crew is not the headline's: ${JSON.stringify(both)}`);
    console.log(`ask page engine: both rooms: ${both.both}`);
    await ev("document.querySelector('#ask-room .rm-people-then').scrollIntoView({ block: 'center' }), true");
    await shoot("room-both-en-1440-light");
    // Stop while it runs: another unseen day, stopped after its first trial. The room above was the form's guess, pressed
    // but never changed: not the visitor's, so this file is asked in the example's warehouse and the form guesses again.
    await fresh();
    await choose(unseen["2023-01-13"]);
    await waitFor("window.__timing && window.__timing.first !== null && !!document.querySelector('[data-action=cancel]')", 120000);
    await ev("document.querySelector('[data-action=cancel]').click()");
    await waitFor("document.getElementById('ask-head').textContent.startsWith('Stopped')", 10000);
    // The visitor's own room, made too small for that file: the form counts it at once, keeps its people button from running
    // and offers the smallest change; the file asked in it says the room is short (not the file); the change frees the button.
    await waitFor("!!document.querySelector('#ask-room .rm-people') && !document.querySelector('#ask-room .rm-people').disabled", 30000);
    for (let i = 0; i < 12 && !(await ev("document.querySelector('#ask-room .rm-people').disabled")); i++)
      await ev(`(() => { for (const k of ["perShelf", "levels", "aisles"]) { const minus = document.getElementById("rm-now-" + k).parentNode.children[0]; if (!minus.disabled) { minus.click(); return true; } } return false; })()`);
    await waitFor("document.querySelector('#ask-room .rm-people').disabled && !!document.querySelector('#ask-room .rm-makeroom:not([hidden])')", 10000);
    await fresh();
    await choose(unseen["2023-01-13"]);
    await waitFor("window.__timing && window.__timing.final !== null", 60000);
    const short = JSON.parse(await ev("JSON.stringify({ head: document.getElementById('ask-head').textContent, fix: document.querySelector('#ask-room .rm-makeroom').textContent, why: (document.querySelector('#ask-room .rm-people-short') || {}).textContent || '', said: document.getElementById('ask-answer').textContent })"));
    assert.ok(short.head === ROOM_WORDS.roomShortHead && /has \d+ products and this room has \d+ places/.test(short.said) && !short.said.includes(ROOM_WORDS.refusedNext) && short.fix && short.why, `a file too big for the visitor's room: ${JSON.stringify(short)}`);
    console.log(`ask page engine: a file too big for the visitor's room: "${short.head}", the form offers "${short.fix}"`);
    await ev("document.getElementById('ask-answer').scrollIntoView(), true");
    await shoot("room-short-en-1440-light");
    await ev("document.querySelector('#ask-room .rm-makeroom').click(), true");
    await waitFor("!document.querySelector('#ask-room .rm-people').disabled && document.querySelector('#ask-room .rm-makeroom').hidden", 10000);
    // A hostile refused file chosen by hand.
    await choose("refused.csv");
    await waitFor(`document.getElementById('ask-head').textContent === ${JSON.stringify(ROOM_WORDS.refusedHead)}`, 10000);
    await sound("refused, chosen");
    console.log(`ask page: ${shots} screenshots in ${dir}; keyboard reached ${reached.size} controls; all checks passed`);
  } finally {
    await cdp.close();
    server.close();
  }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; server.close(); });
