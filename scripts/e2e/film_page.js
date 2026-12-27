// Two films of the answer page for the README, made in headless Chrome from the page itself (dist/, the site as Pages serves
// it), and taken again with one command whenever the page's words change:
//   room    about 12 s: an order file over the drop zone (the deadline 16:00 given); dropped, the visitor's room (the
//           candle garage) stands drawn with its people and the round of the file; one aisle more, longer aisles and
//           "A cart" change the drawing; "How many people does this room need?"; the crews come in; the answer, held 3 s.
//   whatif  about 6 s: the same room and file; "What if I change it?" and the ready change that saves most: both rooms side
//           by side with the same round, and the line that says what it saves, held 3 s.
// Each for desktop (a page 1200 px wide, drawn 1200 px) and phone (390 px at 2x), light and dark, English and Korean.
//
// Time is the film's, not the browser's: every picture is taken at a film second chosen here (a press, a pan, a hold), so a
// slow runner makes the same film. Only the page's own work runs in real time (reading the file, counting the crews); it is
// shortened to fit, and page.json says by how much for the line under the film. Nothing of the page is changed for a visitor:
// the film adds a pointer and the file it holds (film-only elements), keeps focus() from scrolling (so the film's own camera
// decides what is in the picture) and watches AskEngine.ask to know when the answer is final.
//
//   npm run build && npm run film:page                      everything (Chrome via CHROME_PATH, ffmpeg and Python with Pillow)
//   node scripts/e2e/film_page.js [--film=room,whatif] [--device=desktop,phone] [--scheme=light,dark] [--lang=en,ko] [outDir]
//   node scripts/e2e/film_page.js --assemble [outDir]       the films again from the pictures kept in outDir, without Chrome
//   node scripts/e2e/film_page.js --publish [outDir]        copy the films of outDir into docs/img/film/ (page-*.webp|gif|jpg, page.json)
// outDir defaults to scripts/e2e/out/film-page. Exit 1 when the page gives no answer or a film is over its limits.
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
// Everything the film relies on in the page. When the page changes, change it here.
const ROOM = require("../../src/ask/make/candles_csv").GARAGE.address; // the candle garage: 4 aisles of 3.6 m, 1.2 m wide, 3 shelves, 6 products a shelf
const PAGE = {
  path: "/",
  query: (lang) => `?lang=${lang}&room=${ROOM}`,
  ready: "!!document.querySelector('[data-ready]') && !!window.AskEngine", // drawn, and the engine loaded (page.js ready())
  drop: "#ask-drop",
  deadline: "#ask-deadline",                             // "Every order packed by": read when the file is dropped (page.js run())
  roomOpen: "#ask-room-open",
  plan: "#ask-room-form figure:first-of-type svg.rm-plan",
  withFile: "!!document.querySelector('#ask-room-form svg.rm-plan .rm-route')", // the round of the file is drawn
  settled: "!document.querySelector('#ask-room-form .rm-line.rm-busy')",
  aislesMore: "#rm-now-aisles ~ .rm-plus",
  lengthMore: "#rm-now-length ~ .rm-plus",
  cart: "label[for=rm-carry-cart]",
  people: "#ask-room-form .rm-people",
  whatif: "#ask-room-form .rm-whatif",
  readyOf: (i) => `#ask-room-form .rm-readies .rm-ready:nth-of-type(${i + 1})`, // the ready changes of "What if"
  line: "#ask-room-form .rm-line",
  whereNone: "#rm-where-scattered",                       // "No, in no particular order"
  stage: "#ask-room-form .rm-stage",
  answer: "#ask-answer",
  head: "#ask-head",
  busy: ".busy",
};
const FILE = "candles-orders.csv", DEADLINE = "16:00"; // the van comes at 16:00
const DEVICES = {
  // width, height: the window the page is laid out in (CSS px); film: the film's size; minW: the narrowest box filmed (the
  // closest the camera comes: 1200 / 560, about 2x on a wide page; none on a phone, whose page is already the film's width).
  // fps, keyEvery (s): a phone's film is mostly scrolling, every picture new: fewer of them to stay under its limit.
  desktop: { width: 1200, height: 900, mobile: false, film: [1200, 675], minW: 560, maxBytes: 1.6e6, fps: 15, keyEvery: 2,
    ladder: [[1200, 85], [1200, 78], [1200, 70], [1080, 70], [960, 66], [840, 60]] },
  phone: { width: 390, height: 844, mobile: true, film: [780, 1388], minW: 390, maxBytes: 1.2e6, fps: 12, keyEvery: 3,
    ladder: [[780, 80], [780, 72], [702, 72], [702, 64], [624, 64], [624, 56], [546, 56]] },
};
const LIMIT = { gif: 2e6, still: 250e3 };
const SCHEMES = ["light", "dark"], LANGS = ["en", "ko"], FILMS = ["room", "whatif"];

// The order file: a made-up candle shop the week before Christmas (src/ask/make/candles_csv.js, the README's and the room
// form's checks use the same file).
const candles = () => require("../../src/ask/make/candles_csv").csv();

const argv = process.argv.slice(2), opt = (k, all) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1].split(",") : all; };
const ASSEMBLE = argv.includes("--assemble"), PUBLISH = argv.includes("--publish");
const out = path.resolve(argv.find((a) => !a.startsWith("--")) || path.join(__dirname, "out", "film-page"));
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const has = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: "ignore" }); return !r.error && r.status === 0; };
const PYTHON = process.env.PYTHON || ["python3", "python"].find((p) => has(p, ["-I", "-c", "import PIL"])) || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

// ---------------------------------------------------------------- in the page (film-only)
// The pointer, the file it holds and the ring of a press: fixed elements over the page, moved by the film between pictures.
const OVERLAY = (file, rows) => `(() => {
  const S = "http://www.w3.org/2000/svg", put = (e, s) => { Object.assign(e.style, s); return e; };
  const layer = put(document.createElement("div"), { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483647" });
  layer.id = "film-layer";
  const card = put(document.createElement("div"), { position: "absolute", left: "0", top: "0", width: "15.5rem", padding: "0.55rem 0.7rem", borderRadius: "8px",
    background: "#ffffff", color: "#1d2330", border: "1px solid #b8c0cc", boxShadow: "0 10px 28px rgba(0,0,0,0.28)", font: "600 0.9rem system-ui, sans-serif", opacity: "0" });
  const name = put(document.createElement("div"), { display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.35rem" });
  const icon = document.createElementNS(S, "svg"); icon.setAttribute("viewBox", "0 0 20 24"); icon.setAttribute("width", "18"); icon.setAttribute("height", "22");
  const page = document.createElementNS(S, "path"); page.setAttribute("d", "M2 1 H13 L18 6 V23 H2 Z"); page.setAttribute("fill", "#e8f0fb"); page.setAttribute("stroke", "#2f6fc0"); page.setAttribute("stroke-width", "1.5");
  icon.appendChild(page); name.appendChild(icon); name.appendChild(document.createTextNode(${JSON.stringify(file)}));
  const pre = put(document.createElement("div"), { font: "400 0.72rem ui-monospace, Consolas, monospace", color: "#4a5160", whiteSpace: "pre", overflow: "hidden" });
  pre.textContent = ${JSON.stringify(rows)};
  card.appendChild(name); card.appendChild(pre);
  const ring = put(document.createElement("div"), { position: "absolute", width: "44px", height: "44px", marginLeft: "-22px", marginTop: "-22px", borderRadius: "50%",
    border: "3px solid #2f6fc0", opacity: "0" });
  const arrow = document.createElementNS(S, "svg"); arrow.setAttribute("viewBox", "0 0 24 32"); arrow.setAttribute("width", "26"); arrow.setAttribute("height", "34");
  const a = document.createElementNS(S, "path"); a.setAttribute("d", "M2 2 L2 26 L8.5 20 L13 30 L17 28.2 L12.6 18.4 L21 18 Z"); a.setAttribute("fill", "#111"); a.setAttribute("stroke", "#fff"); a.setAttribute("stroke-width", "1.6"); a.setAttribute("stroke-linejoin", "round");
  arrow.appendChild(a);
  const cursor = put(document.createElement("div"), { position: "absolute", left: "0", top: "0", opacity: "0", filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.35))" });
  cursor.appendChild(arrow);
  layer.appendChild(card); layer.appendChild(ring); layer.appendChild(cursor);
  document.body.appendChild(layer);
  window.__filmLayer = {
    // x, y: the pointer's tip in the viewport; card: shown (0..1) with its corner under the tip; press: 0..1 of the ring.
    set({ x, y, show = 1, card: c = 0, press = -1, cardScale = 1 }) {
      put(cursor, { transform: \`translate(\${x - 2}px, \${y - 2}px)\`, opacity: String(show) });
      put(card, { transform: \`translate(\${x - 18}px, \${y - 14}px) scale(\${cardScale})\`, transformOrigin: "18px 14px", opacity: String(c) });
      if (press < 0 || press > 1) put(ring, { opacity: "0" });
      else put(ring, { left: x + "px", top: y + "px", opacity: String(0.9 * (1 - press)), transform: \`scale(\${0.5 + 0.9 * press})\` });
    },
  };
  return true;
})()`;
// focus() keeps the page's own focus but does not scroll: the film's camera decides what is in the picture.
const NO_SCROLL = `(() => { for (const P of [HTMLElement.prototype, SVGElement.prototype]) { const f = P.focus; P.focus = function (o) { return f.call(this, Object.assign({}, o, { preventScroll: true })); }; } })();`;
// The engine's own promise says when an answer is final; the last call is the one shown.
const WATCH = `(() => { const e = window.AskEngine, ask = e.ask; window.__film = { calls: 0, final: null, finalCall: 0, answer: null };
  e.ask = (f, o, p) => { const n = ++window.__film.calls; return ask(f, o, p).then((a) => { if (n === window.__film.calls) { window.__film.final = performance.now(); window.__film.finalCall = n; window.__film.answer = a && a.answer; } return a; }); };
  return true; })()`;

// ---------------------------------------------------------------- one film in Chrome
async function film(cdp, url, name, device, scheme, lang, keep) {
  const { send, ev, waitFor } = cdp, D = DEVICES[device], [FW, FH] = D.film, frames = [], marks = [];
  fs.rmSync(keep, { recursive: true, force: true });
  fs.mkdirSync(keep, { recursive: true });
  await send("Emulation.setDeviceMetricsOverride", { width: D.width, height: D.height, deviceScaleFactor: 1, mobile: D.mobile });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Emulation.setLocaleOverride", {}).catch(() => {}); // a second override throws: the last one off first
  await send("Emulation.setLocaleOverride", { locale: lang === "ko" ? "ko-KR" : "en-GB" }).catch(() => {});
  await send("Page.navigate", { url: url + PAGE.path + PAGE.query(lang) });
  await waitFor(`document.readyState === 'complete' && ${PAGE.ready}`, 60000);
  await ev("document.fonts.ready.then(() => true)");
  await ev(WATCH);
  await ev("(document.documentElement.style.scrollBehavior = 'auto', true)");
  // Step 2 open: the garage drawn, the form empty of a file.
  await ev(`(document.querySelector(${JSON.stringify(PAGE.roomOpen)}).click(), true)`);
  await waitFor(`!!document.querySelector(${JSON.stringify(PAGE.plan)})`, 30000);
  const text = candles(), rows = text.split("\n").slice(0, 4).join("\n");
  await ev(OVERLAY(FILE, rows));
  // The browser's own scroll anchoring off: the camera holds on to what it aims at itself (capture), and two that move the
  // scroll at once made pictures at a scroll neither asked for.
  await ev("(document.documentElement.style.overflowAnchor = 'none', document.body.style.overflowAnchor = 'none', true)");
  // The visitor's deadline, given before the file (the page takes it with the file), in the picture from frame 0.
  await ev(`(() => { const d = document.querySelector(${JSON.stringify(PAGE.deadline)}); d.value = ${JSON.stringify(DEADLINE)}; d.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);

  // The camera: the page's own scroll (the page laid out as a visitor sees it) and, inside the window, the box that is
  // filmed (viewport px), drawn sharp at the film's size: a close-up where the page's part is small. The pointer and the
  // file are in viewport px too.
  const view = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, top: r.top + scrollY }; })()`);
  const scrollNow = () => ev("scrollY");
  const maxScroll = () => ev("Math.max(0, document.documentElement.scrollHeight - innerHeight)");
  const cam = { y: 0, box: { x: 0, y: 0, w: Math.min(D.width, D.height * FW / FH) }, anchor: undefined, dy: 0, seen: null, retakes: 0 };
  const hOf = (w) => (w * FH) / FW;
  let pointer = { x: D.width * 0.7, y: D.height * 0.6, show: 0, card: 0, press: -1 };
  const setPointer = (p) => ev(`(window.__filmLayer.set(${JSON.stringify(p)}), true)`);
  const place = async () => { await ev(`(scrollTo(0, ${Math.round(cam.y)}), window.__filmLayer.set(${JSON.stringify(pointer)}), true)`); };
  // Where the camera stands holds on to the element it was aimed at (its top dy px below the scroll): when the page
  // grows or shrinks above it, the camera goes with it, as a reader's eye does (and the browser's scroll anchoring would,
  // if it chose the same element; it does not always).
  const anchored = (sel, dy) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) scrollTo(0, Math.round(e.getBoundingClientRect().top + scrollY - ${dy})); return scrollY; })()`);
  const capture = async () => {
    // The scroll put, the page let draw a picture at it (the drawing at the top is sticky: placed for the scroll of the last
    // drawn picture), the scroll put again if the page moved it meanwhile; where the drawing stands kept with the picture.
    const b = cam.box, put = () => (cam.anchor ? anchored(cam.anchor, cam.dy) : ev(`(scrollTo(0, ${Math.round(cam.y)}), scrollY)`));
    // A picture during which the scroll or the drawing moved is taken again (at most three times; the count kept).
    // Where things stand: the scroll, the drawing's top and the top of the element the camera holds on to.
    const where = () => ev(`(() => { const top = (q) => { const e = q && document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().top) : ""; }; return scrollY + ":" + top(${JSON.stringify(PAGE.stage)}) + ":" + top(${JSON.stringify(cam.anchor || "")}); })()`);
    let s, before, after;
    for (cam.retakes = 0; ; cam.retakes++) {
      let y = await put();
      await settle();
      const again = await put();
      if (again !== y) { await settle(); y = again; }
      cam.y = y;
      before = await where();
      s = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: y + b.y, width: b.w, height: hOf(b.w), scale: FW / b.w } });
      after = await where();
      if (before === after || cam.retakes >= 3) break;
    }
    cam.seen = before === after ? before : `${before} -> ${after}`;
    return s.data;
  };
  let filmT = 0;
  const keepPicture = (data, note) => {
    const file = `${String(frames.length).padStart(5, "0")}.png`;
    fs.writeFileSync(path.join(keep, file), Buffer.from(data, "base64"));
    frames.push({ file, t: +filmT.toFixed(3), note: note || undefined, box: { ...cam.box, y: Math.round(cam.box.y) }, scroll: Math.round(cam.y), seen: cam.seen, retakes: cam.retakes || undefined });
    filmT += 1 / D.fps;
  };
  const shoot = async (note) => keepPicture(await capture(), note);
  const hold = async (sec, note) => { for (let i = 0, n = Math.max(1, Math.round(sec * D.fps)); i < n; i++) await shoot(i === 0 ? note : undefined); };
  const move = async (sec, f, note) => { const n = Math.max(1, Math.round(sec * D.fps)); for (let i = 1; i <= n; i++) { await f(ease(i / n)); await shoot(i === 1 ? note : undefined); } };
  // The box round some elements of the page (viewport px, at the scroll they are measured at), as wide as the film's shape
  // asks, at least minW wide (the closest the camera comes), inside the window.
  const boxOf = (rs, pad = 14) => {
    rs = rs.filter(Boolean);
    const x0 = Math.min(...rs.map((r) => r.x)) - pad, x1 = Math.max(...rs.map((r) => r.x + r.w)) + pad, y0 = Math.min(...rs.map((r) => r.y)) - pad, y1 = Math.max(...rs.map((r) => r.y + r.h)) + pad;
    let w = Math.max(x1 - x0, ((y1 - y0) * FW) / FH, D.minW);
    w = Math.min(w, D.width, (D.height * FW) / FH);
    const h = hOf(w), cx = (x0 + x1) / 2;
    // Taller than the box can hold: its top kept.
    const y = y1 - y0 > h ? y0 : (y0 + y1) / 2 - h / 2;
    return { x: Math.max(0, Math.min(D.width - w, cx - w / 2)), y: Math.max(0, Math.min(D.height - h, y)), w };
  };
  // Where the camera goes for these elements: the scroll that has them in the window (below the drawing, which stays at
  // the top of the window while the form goes by: room.css .rm-stage), and the box round them there.
  const aim = async (sels, { withStage = false, pad } = {}) => {
    const stage = withStage ? await view(PAGE.stage) : null, most = await maxScroll();
    const all = await Promise.all(sels.map(view)), top = Math.min(...all.filter(Boolean).map((r) => r.top)), bottom = Math.max(...all.filter(Boolean).map((r) => r.top + r.h));
    const room = D.height - 24 - (withStage && stage ? stage.h : 0);
    let y = withStage && stage ? top - stage.h - 28 : bottom - top < room ? (top + bottom) / 2 - D.height / 2 : top - 20;
    if (withStage && stage && stage.top < top && stage.top > y) y = stage.top - 12; // the drawing not yet stuck: both from its top
    y = Math.max(0, Math.min(most, Math.round(y)));
    // Measured at that scroll and put back in one step, so that the page draws no picture at the scroll measured at.
    const list = [...(withStage ? [PAGE.stage] : []), ...sels];
    const rs = await ev(`(() => { const was = scrollY; scrollTo(0, ${y}); const rs = ${JSON.stringify(list)}.map((q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }); scrollTo(0, was); return rs; })()`);
    return { y, box: boxOf(rs, pad), anchor: sels[0], dy: all[0] ? all[0].top - y : 0 };
  };
  const go = async (to, sec, note) => {
    const from = { y: cam.y, box: { ...cam.box } }, toY = async () => (to.anchor ? ev(`(() => { const e = document.querySelector(${JSON.stringify(to.anchor)}); return e ? e.getBoundingClientRect().top + scrollY - ${to.dy} : ${to.y}; })()`) : to.y);
    const end = () => { cam.anchor = to.anchor; cam.dy = to.dy; };
    if (Math.abs((await toY()) - from.y) < 2 && Math.abs(to.box.w - from.box.w) < 2 && Math.abs(to.box.x - from.box.x) < 2 && Math.abs(to.box.y - from.box.y) < 2) return end();
    cam.anchor = undefined;
    await move(sec, async (u) => {
      cam.y = from.y + ((await toY()) - from.y) * u;
      cam.box = { x: from.box.x + (to.box.x - from.box.x) * u, y: from.box.y + (to.box.y - from.box.y) * u, w: from.box.w + (to.box.w - from.box.w) * u };
      await place();
    }, note);
    end();
  };
  const settle = () => ev("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
  const cut = async (to) => { cam.y = to.y; cam.box = { ...to.box }; cam.anchor = to.anchor; cam.dy = to.dy; await place(); await settle(); await capture(); }; // the first picture after a jump can be one the page has not drawn yet: taken and thrown away
  // The pointer to the middle of an element, then a press: the ring, the click, and what the page drew after it.
  const press = async (sel, note, { travel = 0.4, after = 0.4 } = {}) => {
    const r = await view(sel);
    if (!r) throw Error(`${name}: ${sel} is not on the page`);
    const to = { x: r.x + r.w / 2, y: r.y + r.h / 2 }, from = { ...pointer };
    await move(travel, (u) => setPointer((pointer = { ...pointer, show: 1, x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u })), note);
    await ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
    await waitFor(PAGE.settled, 20000);
    for (let i = 1; i <= 4; i++) { await setPointer({ ...pointer, press: i / 4 }); await shoot(); }
    await setPointer(pointer);
    await hold(after);
  };
  // The page's own work in real time: pictures as fast as they come until done(), shown in at most `budget` s of film.
  const real = async (done, budget, most, note) => {
    const taken = [], t0 = Date.now();
    while (true) {
      const data = await capture(), at = Date.now() - t0;
      taken.push({ data, at });
      if (await ev(done)) break;
      if (at > most * 1000) throw Error(`${name}: the page did not finish in ${most} s (${done})`);
    }
    const work = taken[taken.length - 1].at / 1000, shown = Math.min(budget, Math.max(1 / D.fps, work)), n = Math.max(1, Math.round(shown * D.fps));
    let j = 0;
    for (let i = 0; i < n; i++) {
      const want = (i / Math.max(1, n - 1)) * work * 1000;
      while (j + 1 < taken.length && taken[j + 1].at <= want) j++;
      keepPicture(taken[j].data, i === 0 ? note : undefined);
    }
    marks.push({ note, workSec: +work.toFixed(2), shownSec: +(n / D.fps).toFixed(2) });
    return work;
  };
  const dropFile = (only) => ev(`(() => { const z = document.querySelector(${JSON.stringify(PAGE.drop)});
    const f = new File([${JSON.stringify(text)}], ${JSON.stringify(FILE)}, { type: "text/csv" }), dt = new DataTransfer(); dt.items.add(f); window.__filmDrag = dt;
    for (const t of ${JSON.stringify(only ? ["drop"] : ["dragenter", "dragover"])}) z.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);

  let answer = null, chosen = null, tried = null;
  if (name === "room") {
    // Frame 0: the file held over the drop zone, lit as the page lights it, the deadline 16:00 beside it.
    await cut(await aim([PAGE.drop, PAGE.deadline]));
    const z = await view(PAGE.drop);
    pointer = { x: z.x + z.w * 0.42, y: z.y + z.h * 0.45, show: 1, card: 1, press: -1 };
    await setPointer(pointer);
    await dropFile(false);
    await hold(0.4, "file over the drop zone");
    await move(0.2, (u) => setPointer((pointer = { ...pointer, card: 1 - u, cardScale: 1 - 0.5 * u })));
    await ev(`(document.querySelector(${JSON.stringify(PAGE.drop)}).dispatchEvent(new DragEvent("drop", { dataTransfer: window.__filmDrag, bubbles: true, cancelable: true })), true)`);
    pointer = { ...pointer, card: 0, cardScale: 1 };
    await real(`${PAGE.withFile} && ${PAGE.settled}`, 0.25, 60, "the file read: the room drawn with it");
    await go(await aim([PAGE.aislesMore, PAGE.lengthMore], { withStage: true }), 0.5, "to the room");
    await press(PAGE.aislesMore, "one aisle more");
    await press(PAGE.lengthMore, "aisles one bay longer", { travel: 0.3 });
    await go(await aim([PAGE.cart], { withStage: true }), 0.35);
    await press(PAGE.cart, "a cart", { after: 0.5 });
    await go(await aim([PAGE.people], { withStage: true }), 0.3);
    // The button; the camera goes up to the answer while the crews come in.
    const r = await view(PAGE.people), to = { x: r.x + r.w / 2, y: r.y + r.h / 2 }, from = { ...pointer };
    await move(0.35, (u) => setPointer((pointer = { ...pointer, x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u })), "the button");
    await ev(`(window.__film.final = null, document.querySelector(${JSON.stringify(PAGE.people)}).click(), true)`);
    for (let i = 1; i <= 3; i++) { await setPointer({ ...pointer, press: i / 3 }); await shoot(); }
    pointer = { ...pointer, show: 0, press: -1 };
    await setPointer(pointer);
    await waitFor(`!!document.querySelector(${JSON.stringify(PAGE.busy)}) || window.__film.final !== null`, 30000);
    await go(await aim([PAGE.answer], { pad: 10 }), 0.4, "up to the answer");
    await real(`window.__film.final !== null && window.__film.finalCall === window.__film.calls && !document.querySelector(${JSON.stringify(PAGE.busy)})`, 2.2, 900, "the crews come in");
    await ev("document.fonts.ready.then(() => true)");
    await cut(await aim([PAGE.head], { pad: 18 })); // the answer grew when it was final
    await hold(3, "the answer");
    answer = await ev(`(document.querySelector(${JSON.stringify(PAGE.head)})?.textContent || window.__film.answer || "").slice(0, 400)`);
    if (!/\d/.test(answer)) throw Error(`${name} ${lang}: no answer on the page: ${answer}`);
  } else {
    // Not filmed: the file dropped and read; "Do your best sellers stand next to packing?" answered "no particular order"
    // (otherwise every change "depends on where your products stand"); each ready change tried for what it saves; the
    // room back as it was.
    await dropFile(true);
    await waitFor(`${PAGE.withFile} && ${PAGE.settled}`, 60000);
    await ev(`(() => { const r = document.querySelector(${JSON.stringify(PAGE.whereNone)}); if (r) r.click(); return true; })()`);
    await waitFor(PAGE.settled, 20000);
    await ev(`(document.querySelector(${JSON.stringify(PAGE.whatif)}).click(), true)`);
    tried = [];
    for (let i = 0; i < 3; i++) {
      const ok = await ev(`(() => { const b = document.querySelector(${JSON.stringify(PAGE.readyOf(i))}); if (!b || b.disabled) return false; b.click(); return true; })()`);
      if (!ok) { tried.push({ i, text: null }); continue; }
      await waitFor(PAGE.settled, 30000);
      const said = await ev(`(() => { const l = document.querySelector(${JSON.stringify(PAGE.line)}); return { text: l.textContent, kind: l.getAttribute("class"), button: document.querySelector(${JSON.stringify(PAGE.readyOf(i))}).textContent }; })()`);
      // What it saves: the line's verdict "less" first, then the largest "N % less" it says anywhere (a rule of products).
      const less = [...said.text.matchAll(/(\d+(?:[.,]\d+)?)\s?%\s?(?:less|덜|줄)/g)].map((m) => Number(m[1].replace(",", ".")));
      const pct = less.length ? Math.max(...less) : 0, saves = /rm-less/.test(said.kind);
      tried.push({ i, ...said, pct, saves, score: (saves ? 1000 : 0) + pct });
    }
    chosen = tried.filter((x) => x.text).sort((a, b) => b.score - a.score)[0];
    if (!chosen) throw Error(`${name} ${lang}: no ready change could be pressed`);
    await ev(`(document.querySelector("#ask-room-form .rm-back").click(), document.querySelector(${JSON.stringify(PAGE.whatif)}).click(), true)`);
    await waitFor(PAGE.settled, 20000);
    await settle();
    // Filmed: the room, "What if I change it?", the ready change, both rooms and the line.
    await cut(await aim([PAGE.whatif], { withStage: true }));
    const w = await view(PAGE.whatif);
    pointer = { x: w.x + w.w * 0.75, y: Math.min(D.height - 40, w.y + w.h + 50), show: 1, card: 0, press: -1 };
    await setPointer(pointer);
    await hold(0.5, "the room");
    await press(PAGE.whatif, "what if I change it?", { travel: 0.35, after: 0.25 });
    await go(await aim([PAGE.readyOf(chosen.i)], { withStage: true }), 0.3);
    await press(PAGE.readyOf(chosen.i), chosen.button, { travel: 0.35, after: 0.1 });
    pointer = { ...pointer, show: 0 };
    await setPointer(pointer);
    await go(await aim([PAGE.line], { withStage: true }), 0.35, "the line");
    await hold(3, "what it saves");
    answer = await ev(`document.querySelector(${JSON.stringify(PAGE.line)}).textContent`);
  }
  // The room the answer was given for, as the page itself writes it in its address (room.js addressWith: #room= the room,
  // then= the changed one, behind the #).
  const address = JSON.parse(await ev(`JSON.stringify((() => { const p = new URLSearchParams(location.hash.slice(1)); return { room: p.get("room"), then: p.get("then") }; })())`));
  fs.writeFileSync(path.join(keep, "frames.json"), JSON.stringify({ film: name, device, scheme, lang, fps: D.fps, size: D.film, room: ROOM, address, file: FILE, deadline: DEADLINE, answer, chosen, tried, marks, frames }, null, 1));
  console.log(`${name} ${device} ${scheme} ${lang}: ${frames.length} pictures, ${(frames.length / D.fps).toFixed(1)} s; ${marks.map((m) => `${m.note} ${m.workSec} s shown in ${m.shownSec} s`).join("; ")}; ${String(answer).split(/(?<=[.다])\s/)[0]}`);
}

async function record(which) {
  const { launch } = require("./cdp");
  const { start } = require("../../serve");
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "ask", "room.js")) && !fs.existsSync(path.join(dist, "room.js"))) throw Error("dist/ is missing or old (no room.js): run npm run build first");
  fs.mkdirSync(out, { recursive: true });
  const { server, url } = await start({ root: dist, host: "127.0.0.1", port: 0 });
  const errors = [];
  const cdp = await launch({ dir: out, windowSize: "1200,900", onEvent: (d) => {
    if (d.method === "Runtime.exceptionThrown") errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  } });
  try {
    await cdp.send("Page.setBypassCSP", { enabled: true }); // the film's own pointer and file, added from here; the page is unchanged
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: NO_SCROLL });
    // One film that fails does not stop the others: its error, and the page as it was then, beside its pictures.
    const failed = [];
    for (const v of which) {
      const keep = path.join(out, `frames-${base(v)}`);
      try { await film(cdp, url, v.film, v.device, v.scheme, v.lang, keep); }
      catch (e) {
        failed.push(`${base(v)}: ${e.message}`);
        console.error(`${base(v)} failed: ${e.stack || e.message}`);
        fs.mkdirSync(keep, { recursive: true });
        fs.writeFileSync(path.join(keep, "error.txt"), String(e.stack || e.message));
        const s = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }).catch(() => null);
        if (s) fs.writeFileSync(path.join(out, `error-${base(v)}.png`), Buffer.from(s.data, "base64"));
        fs.rmSync(path.join(keep, "frames.json"), { force: true });
      }
    }
    if (errors.length) failed.push("errors on the page: " + errors.join(" | "));
    return failed;
  } finally {
    await cdp.close();
    server.close();
  }
}

// ---------------------------------------------------------------- films from the pictures (no browser)
// A room address of the page (room.js encode: aisles-length-width-shelves-per shelf[-unit][-where][-c carry][-p pace]) as
// its numbers, and as the lab's --room / --now words (lab/cli.js rooms --help).
const WHERE = { b: "beside-packing", f: "fronts", s: "scattered", c: "closed-up" };
function roomOf(address) {
  const x = /^(\d+)-([\d.]+)-([\d.]+)-(\d+)-(\d+)(?:-(m|ft))?(?:-([bfsuc]))?(?:-c(\d+))?(?:-p([\d.]+))?$/.exec(String(address || ""));
  if (!x) throw Error(`not a room address: ${address}`);
  return { aisles: +x[1], length: +x[2], width: +x[3], shelves: +x[4], perShelf: +x[5], unit: x[6] || "m", products: WHERE[x[7]] || null, carry: x[8] ? +x[8] : null, pace: x[9] ? +x[9] : null };
}
const wordsOf = (r, keys = ["aisles", "length", "width", "shelves", "perShelf", "products", "carry", "pace"]) =>
  keys.filter((k) => r[k] !== null && r[k] !== undefined).map((k) => `${k === "perShelf" ? "per-shelf" : k}=${r[k]}`).join(" ");
const firstSentence = (text) => (String(text || "").replace(/\s+/g, " ").trim().match(/^.*?[.다](?=\s|$)/) || [""])[0];
/** What page.json says of a film's room: the room the answer was given for, taken from the page's address, and the lab command
 *  that gives the same first sentence (film_check.py --answers runs it). */
function labOf(film, lang, address, answer) {
  const room = roomOf(address.room), env = {};
  let args;
  if (film === "room") args = ["lab/cli.js", "people", FILE, "--lang", lang, "--deadline", DEADLINE, "--room", wordsOf(room), "--jobs", "2"];
  else {
    const then = roomOf(address.then), change = {};
    for (const k of ["aisles", "length", "width", "shelves", "perShelf"]) if (then[k] !== room[k]) change[k] = then[k];
    if (then.products) change.products = then.products;
    args = ["lab/cli.js", "rooms", FILE, "--lang", lang, "--now", wordsOf(room), "--then", wordsOf(change)];
  }
  const q = (a) => (/^[\w./:=-]+$/.test(a) ? a : `"${a}"`);
  return { address, room, then: address.then ? roomOf(address.then) : null, sentence: firstSentence(answer), lab: { make: ["src/ask/make/candles_csv.js", FILE], args, env },
    command: `node src/ask/make/candles_csv.js ${FILE} && node ${args.map(q).join(" ")}` };
}
const base = (v) => `page-${v.film}${v.device === "phone" ? "-phone" : ""}-${v.scheme}-${v.lang}`;
const size = (f) => fs.statSync(f).size;
function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.error || r.status !== 0) throw Error(`ffmpeg failed: ${r.error ? r.error.message : "exit " + r.status}`);
}
function encode(v, keep) {
  const D = DEVICES[v.device], name = path.join(out, base(v)), made = {}, seq = path.join(keep, "%05d.png");
  const kept = JSON.parse(fs.readFileSync(path.join(keep, "frames.json"), "utf8")), n = kept.frames.length;
  if (!PYTHON) throw Error("Python with Pillow is needed for the WebP (PYTHON=<path>)");
  // Pictures that do not belong between their neighbours (film_check.py), and the pictures taken again.
  const chk = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_check.py"), keep], { encoding: "utf8" });
  if (chk.error || chk.status !== 0) throw Error("film_check.py failed");
  // A picture the camera moved to on purpose (a pan or a zoom: its scroll or box not its neighbours') is not odd.
  const moved = (i, j) => { const a = kept.frames[i], b = kept.frames[j]; return !a || !b || Math.abs(a.scroll - b.scroll) > 8 || Math.abs(a.box.w - b.box.w) > 4 || Math.abs(a.box.y - b.box.y) > 4; };
  made.odd = JSON.parse(chk.stdout).filter((i) => !(moved(i - 1, i) || moved(i, i + 1)));
  made.retakes = kept.frames.filter((f) => f.retakes).length;
  // WebP: the page is flat colour, so quality first and width only when it must; a key frame every 2 s (film_webp.py).
  const W = D.film[0];
  for (const [width, q] of D.ladder) {
    const r = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_webp.py"), keep, name + ".webp", String(width), String(q), String(Math.round(1000 / kept.fps)), String(D.keyEvery * kept.fps)], { stdio: ["ignore", "pipe", "inherit"] });
    if (r.error || r.status !== 0) throw Error("Pillow could not make the WebP");
    made.webp = { width, q, bytes: size(name + ".webp") };
    if (made.webp.bytes <= D.maxBytes) break;
  }
  // The still for reduced motion: the last picture.
  const last = path.join(keep, kept.frames[n - 1].file);
  for (const q of [2, 3, 4, 5, 6, 8]) { ffmpeg(["-i", last, "-q:v", String(q), name + ".jpg"]); made.jpg = { q, bytes: size(name + ".jpg") }; if (made.jpg.bytes <= LIMIT.still) break; }
  // A GIF beside the desktop film in light (the README's old readers), every second picture.
  if (v.device === "desktop" && v.scheme === "light") {
    const gif = path.join(out, `page-${v.film}-${v.lang}.gif`);
    for (const [width, colors] of [[960, 128], [880, 96], [800, 80], [720, 64], [640, 64]]) {
      ffmpeg(["-framerate", String(kept.fps), "-i", seq, "-vf", `fps=${kept.fps / 2},scale=${width}:${2 * Math.round((width * D.film[1]) / D.film[0] / 2)}:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", gif]);
      made.gif = { file: path.basename(gif), width, colors, bytes: size(gif) };
      if (made.gif.bytes <= LIMIT.gif) break;
    }
  }
  ffmpeg(["-framerate", String(kept.fps), "-i", seq, "-vf", `select='not(mod(n\\,${Math.max(1, Math.floor(n / 12))}))',scale=400:${2 * Math.round((400 * D.film[1]) / D.film[0] / 2)},tile=4x3`, "-frames:v", "1", "-q:v", "4", path.join(out, `sheet-${base(v)}.jpg`)]);
  return { kept, made };
}
function assemble(which) {
  const report = { startAddress: ROOM, steps: "The room film starts from startAddress, adds an aisle, makes the aisles one bay longer and chooses a cart; the what-if film answers that products stand in no particular order and takes a ready change. Each film's room says the room its answer was given for.", file: FILE, deadline: DEADLINE, films: {} }, problems = [];
  for (const v of which) {
    const keep = path.join(out, `frames-${base(v)}`);
    if (!fs.existsSync(path.join(keep, "frames.json"))) { problems.push(`${base(v)}: no pictures in ${keep}`); continue; }
    const { kept, made } = encode(v, keep), D = DEVICES[v.device], sec = kept.frames.length / kept.fps;
    const work = kept.marks.reduce((s, m) => s + m.workSec, 0), shown = kept.marks.reduce((s, m) => s + m.shownSec, 0);
    if (kept.chosen && !kept.chosen.saves) problems.push(`${base(v)}: no ready change saves walking on this file (${kept.chosen.button}: ${kept.chosen.text.slice(0, 120)})`);
    report.films[base(v)] = { ...v, sec: +sec.toFixed(1), answer: kept.answer, ...(kept.address ? labOf(v.film, v.lang, kept.address, kept.answer) : {}), chosen: kept.chosen && { button: kept.chosen.button, line: kept.chosen.text, pct: kept.chosen.pct, saves: kept.chosen.saves },
      workSec: +work.toFixed(1), shownSec: +shown.toFixed(1), marks: kept.marks, made,
      readme: work > shown * 1.05 ? `Shortened: the page worked ${Math.round(work)} s; the film shows it in ${Math.round(shown) || 1} s.` : "Real time, not shortened." };
    if (made.webp.bytes > D.maxBytes) problems.push(`${base(v)}: WebP ${made.webp.bytes} bytes, over ${D.maxBytes}`);
    if (made.gif && made.gif.bytes > LIMIT.gif) problems.push(`${base(v)}: GIF ${made.gif.bytes} bytes`);
    if (made.odd.length) problems.push(`${base(v)}: pictures that do not belong between their neighbours: ${made.odd.join(", ")}`);
    if (made.jpg.bytes > LIMIT.still) problems.push(`${base(v)}: JPG ${made.jpg.bytes} bytes`);
    if (sec > (v.film === "room" ? 13.5 : 7.5)) problems.push(`${base(v)}: ${sec.toFixed(1)} s long`);
  }
  fs.writeFileSync(path.join(out, "page.json"), JSON.stringify(report, null, 1));
  return { report, problems };
}
// The films into docs/img/film/: from outDir, or from the folders in it that hold a page.json (CI's artifact film-page has one
// folder a job), their page.json made one (every film, every problem).
function publish() {
  const to = path.join(ROOT, "docs", "img", "film");
  const dirs = [out, ...fs.readdirSync(out).map((d) => path.join(out, d))].filter((d) => fs.existsSync(path.join(d, "page.json")));
  if (!dirs.length) throw Error(`no page.json in ${out} or its folders`);
  let report = null, n = 0;
  for (const d of dirs) {
    const r = JSON.parse(fs.readFileSync(path.join(d, "page.json"), "utf8"));
    report = report ? { ...report, films: { ...report.films, ...r.films }, problems: [...report.problems, ...(r.problems || [])] } : { ...r, problems: [...(r.problems || [])] };
    for (const f of fs.readdirSync(d).filter((f) => /^page-.*\.(webp|gif|jpg)$/.test(f))) { fs.copyFileSync(path.join(d, f), path.join(to, f)); n++; }
  }
  fs.writeFileSync(path.join(to, "page.json"), JSON.stringify(report, null, 1) + "\n");
  console.log(`copied ${n} films to docs/img/film/ and page.json (${Object.keys(report.films).length} films, ${report.problems.length} problems)`);
}

if (require.main === module) (async () => {
  if (PUBLISH) return publish();
  const which = [];
  for (const f of opt("film", FILMS)) for (const device of opt("device", Object.keys(DEVICES))) for (const scheme of opt("scheme", SCHEMES)) for (const lang of opt("lang", LANGS)) which.push({ film: f, device, scheme, lang });
  const failed = ASSEMBLE ? [] : await record(which);
  const { report, problems } = assemble(which.filter((v) => fs.existsSync(path.join(out, `frames-${base(v)}`, "frames.json"))));
  problems.unshift(...failed);
  // The first sentence of each film again from the lab (film_check.py --answers): a film whose sentence the lab does not give is a problem.
  fs.writeFileSync(path.join(out, "page.json"), JSON.stringify({ ...report, problems }, null, 1));
  if (PYTHON && Object.values(report.films).some((f) => f.lab)) {
    const chk = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_check.py"), "--answers", path.join(out, "page.json")], { encoding: "utf8", cwd: ROOT });
    if (chk.stdout) console.log(chk.stdout.trim());
    if (chk.status !== 0) problems.push(`the lab does not give a film's first sentence: ${(chk.stdout || chk.stderr || "").trim().split("\n").slice(-3).join(" / ")}`);
  }
  fs.writeFileSync(path.join(out, "page.json"), JSON.stringify({ ...report, problems }, null, 1));
  for (const [n, f] of Object.entries(report.films)) console.log(`${n}: webp ${(f.made.webp.bytes / 1e6).toFixed(2)} MB (${f.made.webp.width} px q${f.made.webp.q})${f.made.gif ? `, gif ${(f.made.gif.bytes / 1e6).toFixed(2)} MB (${f.made.gif.width} px)` : ""}, jpg ${(f.made.jpg.bytes / 1e3).toFixed(0)} kB; ${f.sec} s; ${f.readme}`);
  if (problems.length) { console.error(problems.join("\n")); process.exitCode = 1; }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });

module.exports = { PAGE, ROOM, DEVICES, candles, labOf, roomOf };
