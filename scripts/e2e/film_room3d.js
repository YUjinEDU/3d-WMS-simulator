"use strict";
// The film of a visitor's own room (CI, job film-room3d): the drawing of the room form, then the same room in 3D from above
// with the answer's crew at work. About ten seconds, light, English and Korean. docs/design/room-in-3d.md says how the room
// gets to 3D; this film opens it the way scripts/e2e/room3d.js does:
//   1. the answer page at ?lang=..&room=ROOM, the room form open: the drawing, a slow step closer (film time: one picture a
//      film frame);
//   2. the people answer for that room in Node (lab/tools/people.js, the example's file) and its day for the 3D page
//      (src/ask/engine/watchDay.js), as the page's button makes it; the text under localStorage "warehouse-day" on the
//      same origin, then 3d/;
//   3. the 3D room paused, its card closed with its x, twenty minutes in (__room.jump), from above (__room.view("over")); the
//      drawing's last picture laid over it and faded out; then the day played in film time: each film frame
//      __room.jump(SPEED / fps) and one picture.
// Then WebP (film_webp.py), a GIF, a still (a frame of the crew at work) and room3d.json (crew, end tick, what was made).
//
//   node scripts/e2e/film_room3d.js [--lang=en,ko] [--speed=60] [outDir]    pictures, films and room3d.json in outDir (scripts/e2e/out/film-room3d)
//   node scripts/e2e/film_room3d.js --publish [outDir]         room3d-*.webp|jpg and room3d.json into docs/img/film/ (the GIF stays out: 1.9 MB)
// Needs dist/ built with the room's 3D page (src/core/room), Chrome (CHROME_PATH), Python with Pillow (PYTHON), ffmpeg.
// Exit 1 when a film is over its limit, not 8 to 12 s long, or has pictures that do not belong between their neighbours.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../..");
const args = process.argv.slice(2), flag = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const out = path.resolve(args.find((a) => !a.startsWith("--")) || path.join(__dirname, "out", "film-room3d"));
const LANGS = (flag("lang") || "en,ko").split(",");
const ROOM = "6-9.6-1.5-4-6-m"; // the visitor's room (product-race): 6 aisles of 9.6 m, 1.5 m wide, 4 shelves, 6 to a shelf
const EXAMPLE = "src/ask/examples/footwear-2023-01-12.csv";
const FW = 1200, FH = 675, FPS = 15;
const SPEED = Number(flag("speed") || 60); // seconds of the day a film second: one of the 3D page's speeds (openRoom.js SPEEDS; 20 is its default)
const START = 1200; // twenty minutes in: people out in the aisles
const SEC = { drawing: 2.6, fade: 0.6, day: 6.6 };
const LIMIT = { webp: 2e6, gif: 2e6, still: 250e3, minSec: 8, maxSec: 12 };
const LADDER = [[1200, 80], [1200, 72], [1080, 72], [1080, 64], [960, 64], [960, 56], [840, 56]];
const has = (cmd, a) => spawnSync(cmd, a, { stdio: "ignore" }).status === 0;
const PYTHON = process.env.PYTHON || ["python3", "python"].find((p) => has(p, ["-I", "-c", "import PIL"])) || null;
const size = (f) => fs.statSync(f).size;
const ffmpeg = (a) => { const r = spawnSync(process.env.FFMPEG || "ffmpeg", ["-y", "-loglevel", "error", ...a], { stdio: "inherit" }); if (r.error || r.status !== 0) throw Error("ffmpeg failed"); };

// The address back to the room people takes (as scripts/e2e/room3d.js roomOf, src/ask/room.js decode).
function roomOf(address) {
  const x = /^(\d+)-([\d.]+)-([\d.]+)-(\d+)-(\d+)(?:-(m|ft))?(?:-([bfsuc]))?(?:-c(\d+))?$/.exec(address);
  if (!x) throw Error("not a room address: " + address);
  const where = { b: "beside-packing", f: "fronts", s: "scattered", c: "closed-up" }[x[7]];
  return { aisles: +x[1], aisleLengthM: +x[2], aisleWidthM: +x[3], levels: +x[4], productsPerShelf: +x[5], ...(x[8] && { carry: +x[8] }), ...(where && { products: where }) };
}

// The day for the 3D page, as the answer page's button makes it.
async function dayText() {
  const [PEOPLE] = require("../../lab/tools/people");
  const { watchDay } = require("../../src/ask/engine/watchDay");
  const { runJob } = require("../../lab/lib/engine");
  const versions = (({ model, data }) => ({ model, data }))(require("../model_version"));
  const races = [];
  const answer = await PEOPLE.run({ file: EXAMPLE, room: roomOf(ROOM) }, { baseDir: ROOT, jobs: Number(process.env.LAB_TEST_JOBS || 2), onRace: (i, x) => { races[i] = x; } });
  const text = await watchDay({ race: races[0], answer, versions, runTrials: async (list) => ({ records: list.map((f) => runJob(f.job, f.inputs)) }) });
  return { text, answer };
}

// The film's own layer on the 3D page: the drawing's last picture over the room, faded out.
const LAYER = (png) => `(() => { const i = document.createElement("img"); i.id = "film-fade"; i.src = "data:image/png;base64,${png}";
  Object.assign(i.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", zIndex: "2147483647", pointerEvents: "none", opacity: "1" });
  document.body.append(i); return new Promise((r) => (i.complete ? r(true) : (i.onload = () => r(true)))); })()`;

async function film(cdp, url, lang, text, keep) {
  const { send, ev, waitFor } = cdp, frames = [];
  fs.rmSync(keep, { recursive: true, force: true });
  fs.mkdirSync(keep, { recursive: true });
  const settle = () => ev("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
  const keepPicture = (data, note, extra) => {
    const file = `${String(frames.length).padStart(5, "0")}.png`;
    fs.writeFileSync(path.join(keep, file), Buffer.from(data, "base64"));
    frames.push({ file, t: +(frames.length / FPS).toFixed(3), note, ...extra });
  };
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Emulation.setLocaleOverride", {}).catch(() => {});
  await send("Emulation.setLocaleOverride", { locale: lang === "ko" ? "ko-KR" : "en-GB" }).catch(() => {});

  // 1. The drawing of the form: the page as a visitor at 1200 px sees it, the drawing filmed close and a little closer.
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${url}?lang=${lang}&room=${ROOM}` });
  await waitFor("document.readyState === 'complete' && !!document.querySelector('[data-ready]') && !!window.AskEngine", 60000);
  await ev("document.fonts.ready.then(() => true)");
  await ev("(document.documentElement.style.scrollBehavior = 'auto', document.documentElement.style.overflowAnchor = 'none', document.querySelector('#ask-room-open').click(), true)");
  await waitFor("!!document.querySelector('#ask-room-form .rm-stage svg.rm-plan')", 30000);
  const stage = await ev(`(() => { const e = document.querySelector('#ask-room-form .rm-stage'); const r0 = e.getBoundingClientRect(); scrollTo(0, Math.max(0, r0.top + scrollY - 16)); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, scroll: scrollY }; })()`);
  await settle();
  const pad = 16, fit = Math.min(1200, Math.max(stage.w + 2 * pad, ((stage.h + 2 * pad) * FW) / FH, 520));
  const boxAt = (w) => { const h = (w * FH) / FW, cx = stage.x + stage.w / 2, cy = stage.y + Math.min(stage.h, (h * 0.9)) / 2; return { x: Math.max(0, Math.min(1200 - w, cx - w / 2)), y: Math.max(0, Math.min(900 - h, cy - h / 2)), w, h }; };
  const n1 = Math.round(SEC.drawing * FPS);
  let last = null;
  for (let i = 0; i < n1; i++) {
    const u = i / (n1 - 1), e = u * u * (3 - 2 * u), b = boxAt(fit * (1.08 - 0.08 * e));
    const s = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: stage.scroll + b.y, width: b.w, height: b.h, scale: FW / b.w } });
    keepPicture(s.data, i === 0 ? "the drawing" : undefined, { box: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w) } });
    last = s.data;
  }

  // 2. The same room in 3D: the day handed over as the page's button does, the room from above, the crew at work.
  await send("Emulation.setDeviceMetricsOverride", { width: FW, height: FH, deviceScaleFactor: 1, mobile: false });
  await ev(`(localStorage.setItem("warehouse-day", ${JSON.stringify(text)}), true)`);
  await send("Page.navigate", { url: `${url}?lang=${lang}` });
  await waitFor("!!window.__room && window.__room.ready", 180000);
  await ev("(window.__room.player.paused = true, true)");
  await ev("(() => { const x = document.querySelector('.fw_day .close'); if (x) x.click(); return true; })()");
  // The bar says the speed the film plays at (the select changes the player's speed; the player stays paused, the film steps it).
  await ev(`(() => { const s = document.querySelector("[data-room-speed]"); if (s) { s.value = "${SPEED}"; s.dispatchEvent(new Event("change")); } return true; })()`);
  await ev(`(__room.jump(${START}), __room.view("over"), true)`);
  await settle();
  const seen = JSON.parse(await ev("JSON.stringify({ facts: __room.facts(), bar: (document.querySelector('.room_bar') || {}).textContent || '', card: !!document.querySelector('.fw_day:not([hidden])') })"));
  await ev(LAYER(last));
  const nFade = Math.round(SEC.fade * FPS), nDay = Math.round(SEC.day * FPS), per = SPEED / FPS;
  let still = null;
  for (let i = 0; i < nFade + nDay; i++) {
    if (i < nFade) await ev(`(document.getElementById("film-fade").style.opacity = "${(1 - (i + 1) / nFade).toFixed(3)}", true)`);
    else if (i === nFade) await ev("(document.getElementById('film-fade').remove(), true)");
    const tick = Number(await ev(`__room.jump(${per})`));
    await settle();
    const s = await send("Page.captureScreenshot", { format: "png" });
    keepPicture(s.data, i === 0 ? "the room in 3D" : undefined, { tick });
    if (i === nFade + Math.round(nDay * 0.6)) still = frames[frames.length - 1].file;
  }
  const end = JSON.parse(await ev("JSON.stringify(__room.facts())"));
  fs.writeFileSync(path.join(keep, "frames.json"), JSON.stringify({ lang, room: ROOM, fps: FPS, size: [FW, FH], speed: SPEED, start: START, still, crew: seen.facts.crew, endTick: seen.facts.endTick, bar: seen.bar.replace(/\s+/g, " ").trim(), cardOpen: seen.card, ticks: [seen.facts.tick, end.tick], frames }, null, 1));
  console.log(`room3d ${lang}: ${frames.length} pictures, ${(frames.length / FPS).toFixed(1)} s; crew ${JSON.stringify(seen.facts.crew)}, ticks ${seen.facts.tick} -> ${end.tick}; bar "${seen.bar.replace(/\s+/g, " ").trim()}"`);
}

function encode(lang, keep) {
  const kept = JSON.parse(fs.readFileSync(path.join(keep, "frames.json"), "utf8")), name = path.join(out, `room3d-${lang}`), made = {};
  const chk = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_check.py"), keep], { encoding: "utf8" });
  if (chk.error || chk.status !== 0) throw Error("film_check.py failed");
  made.odd = JSON.parse(chk.stdout);
  for (const [width, q] of LADDER) {
    const r = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_webp.py"), keep, name + ".webp", String(width), String(q), String(Math.round(1000 / FPS)), String(2 * FPS)], { stdio: ["ignore", "pipe", "inherit"] });
    if (r.error || r.status !== 0) throw Error("Pillow could not make the WebP");
    made.webp = { width, q, bytes: size(name + ".webp") };
    if (made.webp.bytes <= LIMIT.webp) break;
  }
  const still = path.join(keep, kept.still);
  for (const q of [2, 3, 4, 5, 6, 8]) { ffmpeg(["-i", still, "-q:v", String(q), name + ".jpg"]); made.jpg = { q, bytes: size(name + ".jpg") }; if (made.jpg.bytes <= LIMIT.still) break; }
  const seq = path.join(keep, "%05d.png");
  for (const [width, colors] of [[960, 128], [880, 96], [800, 80], [720, 64], [640, 64]]) {
    ffmpeg(["-framerate", String(FPS), "-i", seq, "-vf", `fps=${FPS / 2},scale=${width}:${2 * Math.round((width * FH) / FW / 2)}:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", name + ".gif"]);
    made.gif = { width, colors, bytes: size(name + ".gif") };
    if (made.gif.bytes <= LIMIT.gif) break;
  }
  const n = kept.frames.length;
  ffmpeg(["-framerate", String(FPS), "-i", seq, "-vf", `select='not(mod(n\\,${Math.max(1, Math.floor(n / 12))}))',scale=400:226,tile=4x3`, "-frames:v", "1", "-q:v", "4", path.join(out, `sheet-room3d-${lang}.jpg`)]);
  return { kept, made };
}

async function main() {
  if (args.includes("--publish")) {
    const to = path.join(ROOT, "docs/img/film");
    const files = fs.readdirSync(out).filter((f) => /^room3d(-(en|ko)\.(webp|jpg)|\.json)$/.test(f));
    for (const f of files) fs.copyFileSync(path.join(out, f), path.join(to, f));
    console.log(`room3d: ${files.length} files into docs/img/film: ${files.join(", ")}`);
    return;
  }
  if (!PYTHON) throw Error("Python with Pillow is needed (PYTHON=<path>)");
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) throw Error("dist/ is missing: run npm run build first");
  fs.mkdirSync(out, { recursive: true });
  console.log("room3d: the people answer for the room in Node ...");
  const { text, answer } = await dayText();
  const day = JSON.parse(text);
  const { launch } = require("./cdp");
  const { start } = require("../../serve");
  const { server, url: at } = await start({ root: dist, host: "127.0.0.1", port: 0 }), url = at.endsWith("/") ? at : at + "/";
  const errors = [];
  const cdp = await launch({ dir: out, windowSize: "1200,900", onEvent: (d) => {
    if (d.method === "Runtime.exceptionThrown") errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  } });
  const problems = [], report = { room: ROOM, file: EXAMPLE, speed: SPEED, start: START, answer: String(answer.text || "").slice(0, 600),
    crew: [day.scenario.pickers, day.scenario.packers], endTick: day.trial.endTick, minute: day.trial.minute,
    ref: spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim(),
    readme: `The 3D room plays at ${SPEED} times: a second of the film is ${SPEED} s of the day, from minute ${START / 60}.`, films: {} };
  try {
    await cdp.send("Page.setBypassCSP", { enabled: true }); // the film's fade layer, added from here; the pages are unchanged
    for (const lang of LANGS) {
      const keep = path.join(out, `frames-room3d-${lang}`);
      try { await film(cdp, url, lang, text, keep); }
      catch (e) {
        problems.push(`room3d ${lang}: ${e.message}`);
        fs.writeFileSync(path.join(out, `error-room3d-${lang}.txt`), String(e.stack || e));
        const s = await cdp.send("Page.captureScreenshot", { format: "png" }).catch(() => null);
        if (s) fs.writeFileSync(path.join(out, `error-room3d-${lang}.png`), Buffer.from(s.data, "base64"));
      }
    }
  } finally { await cdp.close(); server.close(); }
  for (const e of errors) problems.push("the page threw: " + e.split("\n")[0]);
  for (const lang of LANGS) {
    const keep = path.join(out, `frames-room3d-${lang}`);
    if (!fs.existsSync(path.join(keep, "frames.json"))) continue;
    const { kept, made } = encode(lang, keep), sec = kept.frames.length / FPS;
    report.films[lang] = { sec: +sec.toFixed(1), crew: kept.crew, endTick: kept.endTick, ticks: kept.ticks, bar: kept.bar, cardOpen: kept.cardOpen, made };
    if (made.webp.bytes > LIMIT.webp) problems.push(`room3d ${lang}: WebP ${made.webp.bytes} bytes`);
    if (made.gif.bytes > LIMIT.gif) problems.push(`room3d ${lang}: GIF ${made.gif.bytes} bytes`);
    if (made.jpg.bytes > LIMIT.still) problems.push(`room3d ${lang}: JPG ${made.jpg.bytes} bytes`);
    if (sec < LIMIT.minSec || sec > LIMIT.maxSec) problems.push(`room3d ${lang}: ${sec.toFixed(1)} s long`);
    if (made.odd.length) problems.push(`room3d ${lang}: pictures that do not belong between their neighbours: ${made.odd.join(", ")}`);
    if (kept.cardOpen) problems.push(`room3d ${lang}: the card is still open`);
    if (!(kept.ticks[1] > kept.ticks[0])) problems.push(`room3d ${lang}: the day did not move`);
  }
  report.problems = problems;
  fs.writeFileSync(path.join(out, "room3d.json"), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ crew: report.crew, endTick: report.endTick, films: Object.fromEntries(Object.entries(report.films).map(([k, f]) => [k, { sec: f.sec, webp: f.made.webp, gif: f.made.gif.bytes, jpg: f.made.jpg.bytes }])), problems }, null, 1));
  if (problems.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
