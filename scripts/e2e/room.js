// The room form (src/ask/room.js) on its page of its own (src/ask/make/room.html) in headless Chrome: pictures of its states
// at 360, 768 and 1440 px, light and dark, into scripts/e2e/out/ask/room/ (the CI keeps them with the answer page's), and what a
// picture cannot show: no console error or CSP report, no sideways scrolling at 360 px, every field has a label, nothing of a
// hostile file or address becomes an element, + and - move the drawing and the address, a length typed in feet is said back
// in whole shelf bays, the line of the rooms tool comes after a change, and the ready changes fill the second room in; no label
// or hint touches a control at nine widths (in Korean, in feet, with "What if" open); the drawing's words are 8 px or more and
// do not touch; on a phone the drawing stays at the top while the numbers go by (a picture of the screen as it is, scrolled).
// The browser's language is pinned to en-GB (metres) unless a state says otherwise; en-US gives feet.
// Serves src/ask/ as the site holds it, ask/roomlab.js from dist/ (npm run build), and the order files below as files/<name>.csv.
//   node scripts/e2e/room.js [outDir]      Env: CHROME_PATH, CDP_PORT (see cdp.js). Exit 1 on the first failed check.
//   node scripts/e2e/room.js --serve       only serve the page, on PORT (3043): http://localhost:3043/ask/make/room.html
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");

const ROOT = path.resolve(__dirname, "../.."), SERVE = process.argv.includes("--serve");
const dir = path.resolve((!SERVE && process.argv[2]) || path.join(__dirname, "out", "ask", "room"));
const FONT = path.join(ROOT, "node_modules/pretendard/dist/web/variable"), LAB = path.join(ROOT, "dist/ask/roomlab.js");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".woff2": "font/woff2" };

// The order files: the page's example (one day), five days of the same dataset (best sellers can be told), and one whose
// order numbers and products are hostile text.
const { rows, csv } = require("../../src/ask/make/footwear_csv");
const HOSTILE = ['<img src=x onerror="document.title=1">', "<script>document.title=2</script>", '<svg onload="document.title=3">'];
const FILES = {
  example: fs.readFileSync(path.join(ROOT, "src/ask/examples/footwear-2023-01-12.csv"), "utf8"),
  // a web shop of two days and its list of where products stand (the list goes in the form's list field: list:places)
  webshop: fs.readFileSync(path.join(ROOT, "lab/samples/people/webshop.csv"), "utf8"), places: fs.readFileSync(path.join(ROOT, "lab/samples/people/webshop_places.csv"), "utf8"),
  week: csv(rows(["2023-01-09", "2023-01-10", "2023-01-11", "2023-01-12", "2023-01-13"]).list),
  // A candle shop in a garage (src/ask/make/candles_csv.js): a made-up web shop before Christmas, 65 products, 5 days of 158 to 236 orders.
  candles: require("../../src/ask/make/candles_csv").csv(),
  hostile: ["order,product,qty,time", ...Array.from({ length: 60 }, (_, i) => `"${HOSTILE[i % 3]}${i % 7}",${JSON.stringify(HOSTILE[(i + 1) % 3] + (i % 11))},1,2026-12-2${1 + (i % 3)} 09:${String(10 + (i % 40)).padStart(2, "0")}`)].join("\n") + "\n",
};

function fileFor(url) {
  const p = decodeURIComponent(new URL(url, "http://x").pathname);
  if (p === "/ask/roomlab.js") return LAB;
  const f = /^\/ask\/make\/files\/([a-z]+)\.csv$/.exec(p);
  if (f) return FILES[f[1]] === undefined ? null : { text: FILES[f[1]] };
  if (p.startsWith("/ask/")) return path.join(ROOT, "src/ask", p.slice(5));
  if (p === "/type/pretendard.css") return path.join(FONT, "pretendardvariable-dynamic-subset.css");
  if (p.startsWith("/type/woff2-dynamic-subset/")) return path.join(FONT, p.slice(6));
  return null;
}
const server = http.createServer((req, res) => {
  const f = fileFor(req.url), head = (type) => res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
  if (f && f.text !== undefined) { head(TYPES[".csv"]); return res.end(f.text); }
  const real = f && path.resolve(f), ask = path.join(ROOT, "src/ask") + path.sep;
  const inside = real && ((real.startsWith(ask) && !real.startsWith(path.join(ask, "answers"))) || real.startsWith(FONT + path.sep) || real === LAB);
  if (!inside || !fs.existsSync(real) || !fs.statSync(real).isFile()) { res.writeHead(404); return res.end("not found"); }
  head(TYPES[path.extname(real)] || "application/octet-stream");
  fs.createReadStream(real).pipe(res);
});

const WIDTHS = [360, 768, 1440], SCHEMES = ["light", "dark"];
// name -> [address, what to do once it is drawn, where it is shot: "all" (3 widths x 2 schemes) or "some" (360 both, 1440 light)]
const STATES = [
  ["nofile", "?", null, "all"],
  ["example", "?file=example", null, "all"],
  ["example-aisle", "?file=example", "ready:0", "all"],
  ["example-closed", "?file=example", "ready:2", "some"],
  ["week", "?file=week", null, "some"],
  ["week-sellers", "?file=week", "where:beside-packing", "all"],
  ["week-sellers-aisle", "?file=week", "where:beside-packing ready:0", "some"],
  ["toosmall", "?file=example&room=4-3.6-1.5-1-6-m-u", null, "all"],
  ["feet", "?file=example", "unit:ft", "some"],
  ["widest", "?file=week&room=LIMITS-MAX", null, "some"],
  ["smallest", "?room=LIMITS-MIN", null, "some"],
  ["narrowest-ft", "?file=example&room=1-12-1.5-4-6-ft-u", null, "some"],
  ["ko-example", "?file=example&lang=ko", "ready:0", "some"],
  ["ko-week", "?file=week&lang=ko", "where:beside-packing ready:1", "some"],
  ["candles", "?file=candles&room=4-3.6-1.2-3-6-m-u", null, "all"],
  ["candles-whatif", "?file=candles&room=4-3.6-1.2-3-6-m-u", "ready:1", "some"],
  ["candles-sellers", "?file=candles&room=4-3.6-1.2-3-6-m-u", "ready:2", "all"], // the README's third question (its film: docs/img/film/page-whatif-*)
  ["candles-ko", "?file=candles&room=4-3.6-1.2-3-6-m-u&lang=ko", null, "all"], // the Korean README's room picture
  ["candles-sellers-ko", "?file=candles&room=4-3.6-1.2-3-6-m-u&lang=ko", "ready:2", "all"], // and its changed room
  ["candles-guess", "?file=candles", "carry:basket", "some"],
  ["example-pace", "?file=example", "carry:cart pace:400", "some"],
  ["example-table", "?file=example", "table:left", "some"],
  ["example-table-moved", "?file=example", "ready:3", "some"],
  ["webshop-list", "?file=webshop", "list:places", "some"],
  ["ko-webshop-list", "?file=webshop&lang=ko", "list:places", "some"],
  ["us", "?file=example&locale=en-US", null, "narrow"],
  ["hostile", `?file=hostile&room=${encodeURIComponent(HOSTILE[0])}&then=${encodeURIComponent(HOSTILE[1])}`, null, "narrow"],
];

if (SERVE) server.listen(Number(process.env.PORT || 3043), "127.0.0.1", () => console.log(`http://localhost:${server.address().port}/ask/make/room.html`));
else (async () => {
  if (!fs.existsSync(LAB)) throw Error("dist/ask/roomlab.js is missing: run npm run build first");
  fs.mkdirSync(dir, { recursive: true });
  const rc = require("../../lab/lib/roomCount"), L = rc.LIMITS, bay = rc.PILOT.bayLen;
  const LIMITS_MAX = [L.aisles[1], +(L.bays[1] * bay).toFixed(1), L.aisleWidthM[1], L.levels[1], L.productsPerShelf[1], "m", "u"].join("-");
  const LIMITS_MIN = [L.aisles[0], +(L.bays[0] * bay).toFixed(1), L.aisleWidthM[0], L.levels[0], L.productsPerShelf[0], "m", "u"].join("-");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`, errors = [];
  const cdp = await launch({ dir, windowSize: "1440,900", onEvent: (d) => {
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) errors.push("console." + d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    if (d.method === "Log.entryAdded" && ["error", "warning"].includes(d.params.entry.level) && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("exception: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400));
  } });
  const { send, ev, waitFor } = cdp;
  let shots = 0, width = 1440;
  const settled = "document.body.getAttribute('data-ready') && !document.querySelector('.rm-line.rm-busy')";
  try {
    const open = async (query, w, scheme) => {
      width = w;
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      const q = /locale=/.test(query) ? query : query + (query === "?" ? "" : "&") + "locale=en-GB";
      await send("Page.navigate", { url: `${origin}/ask/make/room.html${q.replace("LIMITS-MAX", LIMITS_MAX).replace("LIMITS-MIN", LIMITS_MIN)}` });
      await waitFor("document.readyState === 'complete' && " + settled, 20000);
      await ev("document.fonts.ready.then(() => true)");
    };
    const click = (selector) => ev(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
    // typed without focus: a focused field is scrolled under the sticky drawing on a phone, and the state is shot from the top
    // a list file chosen in the list's field, as a visitor chooses one (fetched from this server, given to the input)
    const listIn = async (name) => (await ev(`(async () => { const i = document.getElementById('rm-list-file'); if (!i) return false; const t = await (await fetch('files/${name}.csv')).text();
      const d = new DataTransfer(); d.items.add(new File([t], '${name}.csv', { type: 'text/csv' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`)) && waitFor("!!document.querySelector('.rm-list-remove')", 20000).then(() => true);
    const typeIn = (id, v) => ev(`(() => { const i = document.getElementById(${JSON.stringify(id)}); if (!i) return false; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const act = async (todo) => {
      for (const a of (todo || "").split(" ").filter(Boolean)) {
        const [k, v] = a.split(":");
        if ((k === "ready" || k === "whatif") && await ev("document.querySelector('.rm-whatif').getAttribute('aria-expanded') !== 'true'")) await click(".rm-whatif");
        const done = k === "ready" ? await click(`.rm-readies .rm-ready:nth-of-type(${+v + 1})`) : k === "where" ? await click(`#rm-where-${v}`) : k === "unit" ? await click(`.rm-unit-choice[data-unit="${v}"]`)
          : k === "carry" ? await click(`#rm-carry-${v}`) : k === "pace" ? await typeIn("rm-pace", v) : k === "table" ? await click(`#rm-table-${v}`) : k === "list" ? await listIn(v) : k === "whatif";
        assert.ok(done, `${a}: nothing to press`);
        await waitFor(settled, 20000);
      }
    };
    const shoot = async (name) => {
      const height = await ev("Math.ceil(document.documentElement.scrollHeight)");
      await send("Emulation.setDeviceMetricsOverride", { width, height: Math.min(height, 6000), deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(100);
      const s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, name + ".png"), Buffer.from(s.data, "base64"));
      shots++;
    };
    const wrong = [];
    // Labels, legends, headings and hints against every control they do not hold; the drawing's words against each other and their size.
    const touching = `(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.offsetParent !== null ? r : null; };
      const meet = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      const name = (e) => e.id || (e.getAttribute('class') || e.tagName).split(' ')[0];
      const words = [...document.querySelectorAll('.rm label, .rm legend, .rm h3, .rm .rm-cols span, .rm .rm-hint, .rm .rm-fit, .rm .rm-line, .rm svg.rm-plan text')].map((e) => [e, box(e)]).filter((x) => x[1]);
      const controls = [...document.querySelectorAll('.rm input, .rm button')].map((e) => [e, box(e)]).filter((x) => x[1]);
      const bad = [];
      for (const [l, a] of words) for (const [c, b] of controls) if (!l.contains(c) && !c.contains(l) && !(c.labels && [...c.labels].includes(l) && l.contains(c)) && meet(a, b)) bad.push(name(l) + ' touches ' + name(c));
      // Shown words only (a hidden group gives an empty box), sized by their font on the screen, not by the width of a digit.
      const texts = [...document.querySelectorAll('svg.rm-plan text')].map((t) => [t, t.getBoundingClientRect()]).filter(([t, r]) => r.width > 0 && r.height > 0 && t.closest('figure').offsetParent !== null);
      for (const [t] of texts) { const px = parseFloat(t.getAttribute('font-size')) * t.ownerSVGElement.getScreenCTM().a; if (px < 8) bad.push('drawing word ' + JSON.stringify(t.textContent) + ' ' + px.toFixed(1) + ' px'); }
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) if (texts[i][0].closest('svg') === texts[j][0].closest('svg') && meet(texts[i][1], texts[j][1])) bad.push('drawing words ' + JSON.stringify(texts[i][0].textContent) + ' and ' + JSON.stringify(texts[j][0].textContent) + ' touch');
      return bad.slice(0, 6).join('; ');
    })()`;
    const sound = async (label) => {
      assert.equal(await ev("document.title"), "Your warehouse", `${label}: hostile text ran as code`);
      assert.equal(await ev("document.querySelector('[onerror],[onload],script:not([src]),img,#rm-slot svg:not(.rm-plan):not(.rm-icon):not(.rm-swatch)') === null"), true, `${label}: hostile text became an element`);
      const wide = await ev("Math.max(document.documentElement.scrollWidth, innerWidth)");
      if (wide > width + 1) wrong.push(`${label}: ${wide} px wide on a screen of ${width} px`);
      const unlabelled = await ev("[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((e) => !e.labels || !e.labels.length).map((e) => e.id).join(',')");
      assert.equal(unlabelled, "", `${label}: fields without a label: ${unlabelled}`);
      const small = await ev("[...document.querySelectorAll('.rm-step button, .rm-ready, .rm-unit-choice')].filter((b) => b.offsetParent && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).length");
      if (small) wrong.push(`${label}: ${small} buttons smaller than 44 px`);
      const touch = await ev(touching);
      if (touch) wrong.push(`${label}: ${touch}`);
      // "Packing" inside the walls, the scale bar's words inside the drawing.
      const outside = await ev(`[...document.querySelectorAll('svg.rm-plan')].filter((s) => s.closest('figure').offsetParent !== null).map((s) => {
        const p = s.querySelector('.rm-pack'), f = s.querySelector('.rm-floor').getBoundingClientRect(), b = s.querySelector('.rm-bar text').getBoundingClientRect(), r = p && p.getBoundingClientRect(), e = s.getBoundingClientRect();
        return (r && r.width > 0 && (r.left < f.left - 0.5 || r.right > f.right + 0.5) ? 'Packing beyond the walls ' : '') + (b.width > 0 && b.left < e.left - 0.5 ? 'the bar words beyond the drawing' : '');
      }).filter(Boolean).join('; ')`);
      if (outside) wrong.push(`${label}: ${outside}`);
      const plans = await ev("document.querySelectorAll('svg.rm-plan').length");
      assert.equal(plans, 2, `${label}: ${plans} drawings`);
      assert.deepEqual(errors, [], `${label}: console or CSP errors`);
    };
    for (const scheme of SCHEMES) for (const w of WIDTHS) for (const [name, query, todo, where] of STATES) {
      if (where === "some" && !(w === 360 || (w === 1440 && scheme === "light"))) continue;
      if (where === "narrow" && w !== 360) continue;
      const label = `${name}-${w}-${scheme}`;
      await open(query, w, scheme);
      await act(todo);
      await sound(label);
      await shoot(label);
    }
    // At any width: resized only, no pictures (in Korean, in feet, and with "What if" open, two steppers to a row).
    for (const [name, query, todo] of [["en", "?file=example", null], ["ko-open", "?file=week&lang=ko", "where:beside-packing ready:0"], ["ft-open", "?file=example", "unit:ft ready:1"], ["candles-open", "?file=candles&room=4-3.6-1.2-3-6-m-u", "whatif"]]) {
      await open(query, 1440, "light");
      await act(todo);
      for (const w of [320, 414, 600, 768, 899, 900, 1024, 1280, 1920]) {
        width = w;
        await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
        await sleep(150);
        const wide = await ev("Math.max(document.documentElement.scrollWidth, innerWidth)");
        if (wide > w + 1) wrong.push(`sweep ${name}-${w}: ${wide} px wide`);
        const touch = await ev(touching);
        if (touch) wrong.push(`sweep ${name}-${w}: ${touch}`);
      }
    }
    // The drawing stays: on a phone at the top of the screen while the numbers go by under it, and beside them on a desktop.
    for (const [w, h, scheme] of [[360, 740, "light"], [360, 740, "dark"], [1440, 900, "light"]]) {
      await open("?file=example", w, scheme);
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
      await sleep(150);
      await ev("(() => { const st = document.querySelector('.rm-stage').getBoundingClientRect(); const f = document.getElementById('rm-now-levels').getBoundingClientRect(); scrollBy(0, f.top - (innerWidth < 840 ? st.height : 0) - 40); return true; })()");
      await sleep(150);
      const before = await ev("document.querySelectorAll('svg.rm-plan')[0].querySelectorAll('.rm-face').length");
      await click("#rm-now-aisles + button"); await waitFor(settled, 20000);
      await sleep(100);
      const view = await ev("(() => { const r = document.querySelector('.rm-stage').getBoundingClientRect(), d = document.querySelector('svg.rm-plan').getBoundingClientRect(); return [scrollY, r.top, r.bottom, d.height, innerHeight].map(Math.round).join(' '); })()");
      const [y, top, bottom, high, inner] = view.split(" ").map(Number);
      if (!(y > 100 && top >= -1 && top <= 16 && bottom <= inner && high >= 120)) wrong.push(`sticky ${w}-${scheme}: scrolled ${y}, the drawing from ${top} to ${bottom} of ${inner} px, ${high} px high`);
      const after = await ev("document.querySelectorAll('svg.rm-plan')[0].querySelectorAll('.rm-face').length");
      if (after === before) wrong.push(`sticky ${w}-${scheme}: + did not change the drawing`);
      const s = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(dir, `sticky-${w}-${scheme}.png`), Buffer.from(s.data, "base64"));
      shots++;
    }
    // The notes of the drawing (the floor, the shades, what cannot be drawn): under it from 840 px of the part, after the steps on a phone.
    for (const w of [360, 1440]) {
      await open("?file=example", w, "light");
      const at = await ev("(() => { const r = (c) => document.querySelector(c).getBoundingClientRect(), s = r('.rm-stage'), n = r('.rm-small'), t = r('.rm-steps'); return [n.top - s.bottom, Math.abs(n.left - s.left), n.top - t.bottom].map(Math.round).join(' '); })()");
      const [below, across, afterSteps] = at.split(" ").map(Number);
      if (w === 1440 ? !(below >= 0 && across <= 2) : !(afterSteps >= 0)) wrong.push(`notes ${w}: ${below} px under the drawing, ${across} px across, ${afterSteps} px after the steps`);
    }
    // en-US: feet; the address in metres decides over it.
    await open("?file=example&locale=en-US", 360, "light");
    assert.equal(await ev("document.querySelector('.rm-unit-choice[aria-pressed=true]').getAttribute('data-unit')"), "ft", "en-US: not in feet");
    await open("?file=example", 360, "light");
    assert.equal(await ev("document.querySelector('.rm-unit-choice[aria-pressed=true]').getAttribute('data-unit')"), "m", "en-GB: not in metres");
    if (wrong.length) console.log("layout:\n" + wrong.join("\n"));
    assert.deepEqual(wrong, [], "layout");

    // Hostile address: ignored, said, and the guess shown; nothing of it in the page.
    await open(STATES.find((s) => s[0] === "hostile")[1], 360, "light");
    assert.ok(await ev("!document.body.textContent.includes('<img') && !document.body.textContent.includes('<script') && /could not be read/.test(document.body.textContent)"), "hostile address: shown or not said");
    assert.ok(await ev("/[#&]room=\\d/.test(location.hash) && !/room=/.test(location.search) && !/%3C|</.test(location.search + location.hash)"), `hostile address: the address was not replaced by the room (${await ev("location.search")})`);

    // + and - move the drawing and the address; the second room follows the first while it is unchanged.
    await open("?file=example", 1440, "light");
    await click(".rm-whatif"); await waitFor(settled, 20000);
    const faces = () => ev("[...document.querySelectorAll('svg.rm-plan')].map((s) => s.querySelectorAll('.rm-face').length).join(' ')");
    const before = await faces(), bays = await ev("+document.getElementById('rm-now-length').value / 1.2");
    assert.ok(await click("#rm-now-aisles + button"), "aisles +");
    await waitFor(settled, 20000);
    const after = await faces(), [a0, a1] = [before, after].map((x) => +x.split(" ")[0]);
    assert.equal(a1 - a0, 2 * bays, `aisles +: ${before} -> ${after} shelf faces`);
    assert.equal(after.split(" ")[0], after.split(" ")[1], "aisles +: the second room did not follow the first");
    assert.ok(await ev("new URLSearchParams(location.hash.slice(1)).get('room').startsWith(document.getElementById('rm-now-aisles').value + '-')"), "aisles +: the address does not hold the room");
    // A length typed in feet is counted in whole shelf bays and said back so.
    await click('.rm-unit-choice[data-unit="ft"]'); await waitFor(settled, 20000);
    await ev("(() => { const i = document.getElementById('rm-now-length'); i.focus(); i.value = '40'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
    await waitFor(settled, 20000);
    assert.equal(await ev("document.getElementById('rm-now-length').value"), "39.4", "40 ft is 10 shelf bays, said back as 39.4 ft");
    // A ready change fills the second room in and the line of the rooms tool comes; the first room is left as it is.
    await click(".rm-readies .rm-ready:nth-of-type(2)"); await waitFor(settled, 20000);
    assert.ok(await ev("/wide instead of/.test(document.querySelector('.rm-line').textContent) && document.querySelector('.rm-readies .rm-ready:nth-of-type(2)').getAttribute('aria-pressed') === 'true'"), "wider aisles: no line, or not pressed");
    assert.ok(await ev("document.getElementById('rm-then-width').value !== document.getElementById('rm-now-width').value && new URLSearchParams(location.hash.slice(1)).has('then')"), "wider aisles: the second room or the address did not change");
    // How fast people pick: the room's own as the placeholder; typed, in the address, and the drawing does not move with it.
    const plan = () => ev("[...document.querySelectorAll('svg.rm-plan')].map((s) => s.outerHTML).join('')"), drawnBefore = await plan();
    assert.ok(await ev("/^about \\d+ here$/.test(document.getElementById('rm-pace').placeholder)"), `pace: the placeholder is "${await ev("document.getElementById('rm-pace').placeholder")}"`);
    await typeIn("rm-pace", "90"); await waitFor(settled, 20000);
    assert.ok(await ev("/-p90$/.test(new URLSearchParams(location.hash.slice(1)).get('room'))"), "pace: not in the address");
    assert.equal(await plan(), drawnBefore, "pace: the drawing changed with it");
    // The address alone gives the same rooms again (sent to a colleague): the room behind the #, the rest in the query.
    const sent = await ev("location.search + location.hash"), line = await ev("document.querySelector('.rm-line').textContent");
    await open(sent, 1440, "light");
    assert.equal(await ev("document.querySelector('.rm-line').textContent"), line, "the address does not give the same rooms again");
    assert.equal(await ev("document.getElementById('rm-pace').value"), "90", "the address does not give the pace again");
    assert.deepEqual(errors, [], "console or CSP errors");
    console.log(`room form: ${shots} pictures in ${dir}; all checks passed`);
  } finally {
    await cdp.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
