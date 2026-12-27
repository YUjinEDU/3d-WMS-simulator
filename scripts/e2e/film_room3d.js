"use strict";
// The film of a visitor's own room (CI, job film-room3d; the README's "Your own orders and your own room"), in three cuts, light,
// English and Korean, about nine seconds, looping:
//   1. the room in 3D, following a picker from behind while they take a box from the shelf (the first picture: the person large,
//      the hand at the shelf), at 1x;
//   2. the people page's room form: the drawing and the aisles, the + of the aisles pressed from FROM to the room's own number and
//      the drawing growing with it;
//   3. the same room in 3D from above, the answer's crew at work, at 60x.
// What the film shows is true: the room the form shows at the end of cut 2 is the room the 3D page plays (checked from the form's
// address), and the crew in 3D is the crew the people answer names for that room (lab/tools/people.js on the example's file, the day
// made as the page's button makes it: src/ask/engine/watchDay.js). docs/design/room-in-3d.md says how the room gets to 3D; the film
// opens it as scripts/e2e/room3d.js does (the day under localStorage "warehouse-day", then the simulator's address).
// Then a WebP (film_webp.py), a still (a picture of cut 3) and room3d.json (the answer, the crew, the end tick, what was made).
//
//   node scripts/e2e/film_room3d.js [--lang=en,ko] [outDir]    pictures, films and room3d.json in outDir (scripts/e2e/out/film-room3d)
//   node scripts/e2e/film_room3d.js --publish [outDir]         room3d-*.webp|jpg and room3d.json into docs/img/film/
// Needs dist/ built, Chrome (CHROME_PATH), Python with Pillow (PYTHON), ffmpeg.
// Exit 1 when a film is over its limit, not 8 to 10 s long, shows another room or crew than the answer's, or has pictures that do
// not belong between their neighbours.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { PATHS } = require("./addresses");

const ROOT = path.join(__dirname, "../..");
const args = process.argv.slice(2), flag = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const out = path.resolve(args.find((a) => !a.startsWith("--")) || path.join(__dirname, "out", "film-room3d"));
const LANGS = (flag("lang") || "en,ko").split(",");
const ROOM = "6-9.6-1.5-4-6-m"; // the visitor's room: 6 aisles of 9.6 m, 1.5 m wide, 4 shelves, 6 to a shelf
const FROM = 3; // the aisles the form starts with in cut 2; pressed up to the room's own
const EXAMPLE = "src/ask/examples/footwear-2023-01-12.csv";
const FW = 1200, FH = 675, FPS = 15;
const START = 1200; // twenty minutes in: people out in the aisles
const SPEED = { follow: 1, over: 60 }; // seconds of the day a film second: speeds of the 3D page's bar (openRoom.js SPEEDS)
const SEC = { follow: 3.2, hold: 0.5, press: 0.55, end: 0.8, over: 3.0 };
const LIMIT = { webp: 1.8e6, still: 250e3, minSec: 8, maxSec: 10 };
const LADDER = [[1080, 72], [1080, 64], [960, 64], [960, 56], [880, 56], [880, 48]];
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
const shape = (address) => String(address).split("-").slice(0, 5).join("-"); // aisles, length, width, shelves, per shelf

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

// The ring of a press on the form (a film-only element over the page).
const RING = `(() => { const r = document.createElement("div"); r.id = "film-ring";
  Object.assign(r.style, { position: "fixed", width: "40px", height: "40px", marginLeft: "-20px", marginTop: "-20px", borderRadius: "50%", border: "3px solid #b83b0e", opacity: "0", pointerEvents: "none", zIndex: "2147483647" });
  document.body.append(r); window.__ring = (x, y, u) => Object.assign(r.style, { left: x + "px", top: y + "px", opacity: u < 0 ? "0" : String(0.9 * (1 - u)), transform: "scale(" + (0.5 + 0.9 * Math.max(0, u)) + ")" }); return true; })()`;

async function film(cdp, url, lang, text, day, keep) {
  const { send, ev, waitFor } = cdp, cuts = { follow: [], form: [], over: [] };
  fs.rmSync(keep, { recursive: true, force: true });
  fs.mkdirSync(keep, { recursive: true });
  const settle = () => ev("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
  const read = async (expr) => JSON.parse(await ev(`JSON.stringify(${expr})`));
  const shot = async (cut, clip, extra) => { const s = await send("Page.captureScreenshot", { format: "png", ...(clip && { clip }) }); cuts[cut].push({ data: s.data, ...extra }); };
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Emulation.setLocaleOverride", {}).catch(() => {});
  await send("Emulation.setLocaleOverride", { locale: lang === "ko" ? "ko-KR" : "en-GB" }).catch(() => {});
  await send("Emulation.setDeviceMetricsOverride", { width: FW, height: FH, deviceScaleFactor: 1, mobile: false });

  // The room in 3D: the day handed over as the page's button does, the card closed, twenty minutes in.
  await send("Page.navigate", { url: `${url}${PATHS.people.slice(1)}?lang=${lang}` });
  await waitFor("document.readyState === 'complete'", 60000);
  await ev(`(localStorage.setItem("warehouse-day", ${JSON.stringify(text)}), true)`);
  await send("Page.navigate", { url: `${url}${PATHS.simulator.slice(1)}?lang=${lang}` });
  await waitFor("!!window.__room && window.__room.ready", 180000);
  await ev("(window.__room.pause(true), true)");
  await ev("(() => { const x = document.querySelector('.fw_day .close'); if (x) x.click(); return true; })()");
  const speedTo = (v) => ev(`(() => { const s = document.querySelector("[data-room-speed]"); if (s) { s.value = "${v}"; s.dispatchEvent(new Event("change")); } return true; })()`);
  await speedTo(SPEED.follow);
  await ev(`(__room.jump(${START}), true)`);
  // 1. A picker at the shelf, reaching for the box (past the look along the shelf), with at least the cut's length of the pick left.
  const found = await read(`(() => { const sim = __room.player.sim, n = __room.facts().people.length;
    for (let i = 0; i < 4800; i++) {
      for (let k = 0; k < n; k++) { const p = sim.pickers[k], c = p.pickComponents || {}, look = (c.search || 0) + (c.interruption || 0);
        if (p.phase === "transfer" && p.elapsed > look + 0.2 && (p.pickDuration || 0) - p.elapsed > 1) return { k, tick: sim.tickCount, id: p.id, left: +((p.pickDuration || 0) - p.elapsed).toFixed(2) }; }
      __room.player.advance(0.25);
    }
    return null; })()`);
  if (!found) throw Error(`room3d ${lang}: no picker at a shelf in 20 minutes of the day`);
  await ev(`(__room.jump(0), __room.view("follow", ${found.k}), true)`);
  await settle();
  const follow = await read("__room.facts()");
  const nFollow = Math.round(SEC.follow * FPS);
  for (let i = 0; i < nFollow; i++) {
    await shot("follow", null, { note: i === 0 ? "following a picker at the shelf" : undefined, tick: Number(await ev("__room.player.sim.tickCount")) });
    await ev(`(__room.jump(${SPEED.follow / FPS}), true)`);
    await settle();
  }
  // 3. The same room from above, the crew at work (the bar says the speed the film plays at; the player stays paused, the film steps it).
  await speedTo(SPEED.over);
  await ev(`(__room.view("over"), __room.jump(${START}), true)`);
  await settle();
  const over = await read("({ facts: __room.facts(), bar: (document.querySelector('.room_bar') || {}).textContent || '', card: !!document.querySelector('.fw_day:not([hidden])') })");
  const nOver = Math.round(SEC.over * FPS);
  for (let i = 0; i < nOver; i++) {
    await ev(`(__room.jump(${SPEED.over / FPS}), true)`);
    await settle();
    await shot("over", null, { note: i === 0 ? "the room from above" : undefined, tick: Number(await ev("__room.player.sim.tickCount")) });
  }
  const end = await read("__room.facts()");

  // 2. The form: the room with FROM aisles, the + of the aisles pressed up to the room's own number, the drawing growing with it.
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  const from = [FROM, ...ROOM.split("-").slice(1)].join("-");
  await send("Page.navigate", { url: `${url}${PATHS.people.slice(1)}?lang=${lang}&room=${from}` });
  await waitFor("document.readyState === 'complete' && !!document.querySelector('[data-ready]') && !!window.AskEngine", 60000);
  await ev("document.fonts.ready.then(() => true)");
  await ev("(document.documentElement.style.scrollBehavior = 'auto', document.documentElement.style.overflowAnchor = 'none', document.querySelector('#ask-room-open').click(), true)");
  await waitFor("!!document.querySelector('#ask-room-form .rm-stage svg.rm-plan') && !!document.querySelector('#rm-now-aisles')", 30000);
  await ev(RING);
  // The scroll that has the aisles' row just under the drawing (which stays at the top of the window: room.css .rm-stage), and the
  // box round both, 16:9, at least 560 px wide.
  const at = await read(`(() => { const stage = document.querySelector('#ask-room-form .rm-stage'), row = document.querySelector('#rm-now-aisles').closest('.rm-field') || document.querySelector('#rm-now-aisles').parentElement;
    const s0 = stage.getBoundingClientRect(), r0 = row.getBoundingClientRect();
    scrollTo(0, Math.max(0, r0.top + scrollY - s0.height - 40));
    const s = stage.getBoundingClientRect(), r = row.getBoundingClientRect();
    return { stage: { x: s.left, y: s.top, w: s.width, h: s.height }, row: { x: r.left, y: r.top, w: r.width, h: r.height }, scroll: scrollY }; })()`);
  await settle();
  const pad = 16, x0 = Math.min(at.stage.x, at.row.x) - pad, x1 = Math.max(at.stage.x + at.stage.w, at.row.x + at.row.w) + pad;
  const y0 = Math.min(at.stage.y, at.row.y) - pad, y1 = Math.max(at.stage.y + at.stage.h, at.row.y + at.row.h) + pad;
  const w = Math.min(1200, (900 * FW) / FH, Math.max(560, x1 - x0, ((y1 - y0) * FW) / FH)), h = (w * FH) / FW;
  const box = { x: Math.max(0, Math.min(1200 - w, (x0 + x1) / 2 - w / 2)), y: Math.max(0, Math.min(900 - h, y1 - y0 > h ? y0 : (y0 + y1) / 2 - h / 2)), w, h };
  const clip = () => ({ x: box.x, y: at.scroll + box.y, width: box.w, height: box.h, scale: FW / box.w });
  const plus = await read("(() => { const r = document.querySelector('#rm-now-aisles ~ .rm-plus').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
  const hold = async (sec, note) => { for (let i = 0, n = Math.round(sec * FPS); i < n; i++) await shot("form", clip(), { note: i === 0 ? note : undefined }); };
  await hold(SEC.hold, "the form");
  const aisles = ROOM.split("-")[0] - FROM;
  for (let p = 0; p < aisles; p++) {
    await ev("(document.querySelector('#rm-now-aisles ~ .rm-plus').click(), true)");
    const n = Math.round(SEC.press * FPS);
    for (let i = 0; i < n; i++) { await ev(`(window.__ring(${plus.x}, ${plus.y}, ${i < 5 ? i / 4 : -1}), true)`); await settle(); await shot("form", clip(), { note: i === 0 ? `aisles ${FROM + p + 1}` : undefined }); }
  }
  await hold(SEC.end, "the room as the 3D page plays it");
  // The room the form shows: its address (room.js addressWith, behind the #), else its five numbers as typed.
  const formRoom = await ev("(() => { const p = new URLSearchParams(location.hash.slice(1)); return p.get('room') || ['aisles', 'length', 'width', 'levels', 'perShelf'].map((k) => parseFloat(document.querySelector('#rm-now-' + k).value)).join('-'); })()");
  const fits = await read(`(() => { const s = document.querySelector('#ask-room-form .rm-stage svg.rm-plan').getBoundingClientRect(); return { x: s.left, y: s.top, w: s.width, h: s.height }; })()`);

  // The pictures in the film's order: follow, form, over.
  const frames = [];
  for (const cut of ["follow", "form", "over"]) for (const f of cuts[cut]) {
    const file = `${String(frames.length).padStart(5, "0")}.png`;
    fs.writeFileSync(path.join(keep, file), Buffer.from(f.data, "base64"));
    frames.push({ file, t: +(frames.length / FPS).toFixed(3), cut, note: f.note, tick: f.tick });
  }
  const still = frames.filter((f) => f.cut === "over")[Math.round(nOver * 0.6)].file;
  const kept = { lang, room: ROOM, from, formRoom, fps: FPS, size: [FW, FH], speed: SPEED, start: START, still, found,
    follow: { gap: follow.followGap, clear: follow.followClear, zone: follow.followZone }, crew: over.facts.crew, room3d: over.facts.room,
    answerCrew: { pickers: day.scenario.pickers, packers: day.scenario.packers }, endTick: over.facts.endTick, bar: over.bar.replace(/\s+/g, " ").trim(), cardOpen: over.card,
    ticks: [over.facts.tick, end.tick], formBox: box, drawing: fits, frames: frames.map(({ file, t, cut, note, tick }) => ({ file, t, cut, note, tick })) };
  fs.writeFileSync(path.join(keep, "frames.json"), JSON.stringify(kept, null, 1));
  console.log(`room3d ${lang}: ${frames.length} pictures, ${(frames.length / FPS).toFixed(1)} s (follow ${cuts.follow.length}, form ${cuts.form.length}, over ${cuts.over.length}); `
    + `following ${found.id} at tick ${found.tick} (gap ${follow.followGap} m); form ${from} -> ${formRoom}; crew ${JSON.stringify(over.facts.crew)}, answer ${JSON.stringify(kept.answerCrew)}; bar "${kept.bar}"`);
}

function encode(lang, keep) {
  const kept = JSON.parse(fs.readFileSync(path.join(keep, "frames.json"), "utf8")), name = path.join(out, `room3d-${lang}`), made = {};
  const chk = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_check.py"), keep], { encoding: "utf8" });
  if (chk.error || chk.status !== 0) throw Error("film_check.py failed");
  // The first picture of each cut differs from the last of the one before on purpose: not odd.
  const firsts = new Set(kept.frames.map((f, i) => (i > 0 && kept.frames[i - 1].cut !== f.cut ? [i - 1, i] : [])).flat());
  made.odd = JSON.parse(chk.stdout).filter((i) => !firsts.has(i) && i !== 0 && i !== kept.frames.length - 1);
  for (const [width, q] of LADDER) {
    const r = spawnSync(PYTHON, ["-I", path.join(__dirname, "film_webp.py"), keep, name + ".webp", String(width), String(q), String(Math.round(1000 / FPS)), String(2 * FPS)], { stdio: ["ignore", "pipe", "inherit"] });
    if (r.error || r.status !== 0) throw Error("Pillow could not make the WebP");
    made.webp = { width, q, bytes: size(name + ".webp") };
    if (made.webp.bytes <= LIMIT.webp) break;
  }
  const still = path.join(keep, kept.still);
  for (const q of [2, 3, 4, 5, 6, 8]) { ffmpeg(["-i", still, "-q:v", String(q), name + ".jpg"]); made.jpg = { q, bytes: size(name + ".jpg") }; if (made.jpg.bytes <= LIMIT.still) break; }
  const n = kept.frames.length;
  ffmpeg(["-framerate", String(FPS), "-i", path.join(keep, "%05d.png"), "-vf", `select='not(mod(n\\,${Math.max(1, Math.floor(n / 12))}))',scale=400:226,tile=4x3`, "-frames:v", "1", "-q:v", "4", path.join(out, `sheet-room3d-${lang}.jpg`)]);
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
  const problems = [], report = { room: ROOM, from: FROM, file: EXAMPLE, speed: SPEED, start: START, answer: String(answer.text || "").slice(0, 600),
    crew: [day.scenario.pickers, day.scenario.packers], endTick: day.trial.endTick, minute: day.trial.minute,
    ref: spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim(),
    readme: `Three cuts: following a picker at ${SPEED.follow}x; the form, the aisles pressed from ${FROM} to ${ROOM.split("-")[0]}; the same room from above at ${SPEED.over}x, from minute ${START / 60}.`, films: {} };
  try {
    await cdp.send("Page.setBypassCSP", { enabled: true }); // the film's press ring, added from here; the pages are unchanged
    for (const lang of LANGS) {
      const keep = path.join(out, `frames-room3d-${lang}`);
      try { await film(cdp, url, lang, text, day, keep); }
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
    report.films[lang] = { sec: +sec.toFixed(1), crew: kept.crew, answerCrew: kept.answerCrew, formRoom: kept.formRoom, follow: kept.follow, found: kept.found, endTick: kept.endTick, ticks: kept.ticks, bar: kept.bar, cardOpen: kept.cardOpen, made };
    if (made.webp.bytes > LIMIT.webp) problems.push(`room3d ${lang}: WebP ${made.webp.bytes} bytes`);
    if (made.jpg.bytes > LIMIT.still) problems.push(`room3d ${lang}: JPG ${made.jpg.bytes} bytes`);
    if (sec < LIMIT.minSec || sec > LIMIT.maxSec) problems.push(`room3d ${lang}: ${sec.toFixed(1)} s long`);
    if (made.odd.length) problems.push(`room3d ${lang}: pictures that do not belong between their neighbours: ${made.odd.join(", ")}`);
    if (kept.cardOpen) problems.push(`room3d ${lang}: the card is still open`);
    if (!(kept.ticks[1] > kept.ticks[0])) problems.push(`room3d ${lang}: the day did not move`);
    if (shape(kept.formRoom) !== shape(ROOM)) problems.push(`room3d ${lang}: the form ends at ${kept.formRoom}, the 3D page plays ${ROOM}`);
    if (kept.room3d.aisles !== roomOf(ROOM).aisles || kept.room3d.levels !== roomOf(ROOM).levels || kept.room3d.perShelf !== roomOf(ROOM).productsPerShelf) problems.push(`room3d ${lang}: the 3D room is ${JSON.stringify(kept.room3d)}, not ${ROOM}`);
    if (!kept.crew || kept.crew.pickers !== kept.answerCrew.pickers || kept.crew.packers !== kept.answerCrew.packers) problems.push(`room3d ${lang}: the crew in 3D ${JSON.stringify(kept.crew)} is not the answer's ${JSON.stringify(kept.answerCrew)}`);
    if (!(kept.follow.gap !== null && kept.follow.gap < 6 && kept.follow.clear > 0)) problems.push(`room3d ${lang}: following, the camera is not behind the person (${JSON.stringify(kept.follow)})`);
  }
  report.problems = problems;
  fs.writeFileSync(path.join(out, "room3d.json"), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ crew: report.crew, endTick: report.endTick, films: Object.fromEntries(Object.entries(report.films).map(([k, f]) => [k, { sec: f.sec, webp: f.made.webp, jpg: f.made.jpg.bytes }])), problems }, null, 1));
  if (problems.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
