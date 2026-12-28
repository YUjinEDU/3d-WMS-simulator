"use strict";
// The film of a visitor's own room (CI, job film-room3d; the README's "Your own orders and your own room"), in three cuts, light,
// English and Korean, about nine seconds, looping:
//   1. the room in 3D, following a picker from behind while they take a box from the shelf, at 5x: the moment chosen by rule in
//      Node (findMoment: the first pick of a trip, so the tote is empty before and holds the box after; the pick ends inside the cut
//      and the shelf's cell has a box less; nobody else within 1.5 m for the whole cut; of all such moments the one where the
//      shelves round the pick hold most), and refused in the page when the page's picker is not at that moment;
//   2. the people page's room form at 1440 px, where the drawing stands beside the steps: the + of the aisles pressed from FROM to
//      the room's own number and the drawing growing with it, both whole in the picture;
//   3. the same room in 3D from above, the answer's crew at work, at 60x.
// The bar shows what a visitor sees while the day plays (Pause, the speed, the clock), though the film steps the player itself.
// What the film shows is true: the room the form shows at the end of cut 2 is the room the 3D page plays (checked from the form's
// address), and the crew in 3D is the crew the people answer names for that room (lab/tools/people.js on the example's file, the day
// made as the page's button makes it: src/ask/engine/watchDay.js). docs/design/room-in-3d.md says how the room gets to 3D; the film
// opens it as scripts/e2e/room3d.js does (the day under localStorage "warehouse-day", then the simulator's address).
// Then a WebP (film_webp.py), a still (a picture of cut 3) and room3d.json (the answer, the crew, the end tick, what was made).
//
//   node scripts/e2e/film_room3d.js [--lang=en,ko] [outDir]    pictures, films and room3d.json in outDir (scripts/e2e/out/film-room3d)
//   node scripts/e2e/film_room3d.js --find [--day=file] [outDir]   the moment of cut 1 only (Node, no browser); the day kept in outDir/day.json
//   node scripts/e2e/film_room3d.js --publish [outDir]         room3d-*.webp and room3d.json into docs/img/film/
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
const SPEED = { follow: 5, over: 60 }; // seconds of the day a film second: speeds of the 3D page's bar (openRoom.js SPEEDS)
const SEC = { follow: 3.2, hold: 0.5, press: 0.55, end: 0.8, over: 3.0 };
const NEAR = 1.5, AFTER = 1.0; // m: nobody else this near the person followed; s: the cut goes on at least this long after the box is in the tote
const LIMIT = { webp: 0.9e6, still: 250e3, minSec: 8, maxSec: 10 };
const LADDER = [[1080, 72], [1080, 64], [960, 64], [960, 56], [880, 56], [880, 48], [800, 48], [720, 48]];
const TICK = 0.25;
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

// The moment of cut 1, searched in the day as the 3D page plays it (RoomPlayer, the same sim, in Node), tick by tick from START.
function findMoment(text) {
  const { readDay } = require("../../src/core/session/yourDay");
  const { RoomPlayer } = require("../../src/core/room/RoomPlayer");
  const seen = readDay(text, (({ model, data }) => ({ model, data }))(require("../model_version")));
  if (!seen.ok) throw Error("the day does not read: " + seen.why);
  const player = new RoomPlayer(seen, { speed: 1 }), sim = player.sim;
  player.advance(START);
  const span = Math.round((SEC.follow * SPEED.follow) / TICK), late = span - Math.round((AFTER * SPEED.follow) / TICK);
  const qtyAt = (loc) => (sim.trueInventory.locations.get(loc.id) || []).reduce((n, c) => n + (c.qty > 0 ? c.qty : 0), 0);
  const fullness = (loc) => sim.locs.filter((l) => Math.hypot(l.sx - loc.sx, l.sz - loc.sz) <= 2.5).reduce((n, l) => n + qtyAt(l), 0);
  const seenNow = (p) => p.active || p.phase !== "off_shift";
  const prev = new Map(), open = [], found = [];
  const refused = { near: 0, notDone: 0, late: 0, shelf: 0 };
  while (sim.tickCount < player.endTick - span - 1) {
    const n = sim.pickerCount;
    for (let k = 0; k < n; k++) {
      const p = sim.pickers[k], c = p.pickComponents || {}, look = (c.search || 0) + (c.interruption || 0), was = prev.get(k);
      const reaching = p.phase === "transfer" && p.elapsed >= look;
      if (reaching && p.stopCursor === 0 && !(was && was.reaching && was.stop === p.orderedStops?.[0])) {
        const loc = p.orderedStops?.[0]?.loc;
        if (loc && qtyAt(loc) > 0) open.push({ k, id: p.id, t0: sim.tickCount, elapsed: +p.elapsed.toFixed(3), look: +look.toFixed(3), pickDuration: +(p.pickDuration || 0).toFixed(3), loc, qty0: qtyAt(loc), full: fullness(loc), near: Infinity, done: null });
      }
      prev.set(k, { reaching, stop: p.orderedStops?.[0] });
    }
    for (let i = open.length - 1; i >= 0; i--) {
      const m = open[i], age = sim.tickCount - m.t0, p = sim.pickers[m.k];
      for (let j = 0; j < sim.pickerCount; j++) if (j !== m.k && seenNow(sim.pickers[j])) m.near = Math.min(m.near, Math.hypot(sim.pickers[j].x - p.x, sim.pickers[j].z - p.z));
      if (m.done === null && p.stopCursor > 0) m.done = age;
      if (age < span) continue;
      open.splice(i, 1);
      const why = m.near < NEAR ? "near" : m.done === null ? "notDone" : m.done > late ? "late" : !(qtyAt(m.loc) < m.qty0) ? "shelf" : null;
      if (why) refused[why]++; else found.push(m);
    }
    player.advance(TICK);
  }
  found.sort((a, b) => b.full - a.full || a.t0 - b.t0);
  if (!found.length) throw Error(`no moment in the day: a first pick of a trip, ending in the cut, nobody within ${NEAR} m (refused: ${JSON.stringify(refused)})`);
  const { loc, ...best } = found[0];
  return { ...best, near: +best.near.toFixed(2), loc: loc.id, moments: found.length, refused };
}

// The ring of a press on the form (a film-only element over the page).
const RING = `(() => { const r = document.createElement("div"); r.id = "film-ring";
  Object.assign(r.style, { position: "fixed", width: "40px", height: "40px", marginLeft: "-20px", marginTop: "-20px", borderRadius: "50%", border: "3px solid #b83b0e", opacity: "0", pointerEvents: "none", zIndex: "2147483647" });
  document.body.append(r); window.__ring = (x, y, u) => Object.assign(r.style, { left: x + "px", top: y + "px", opacity: u < 0 ? "0" : String(0.9 * (1 - u)), transform: "scale(" + (0.5 + 0.9 * Math.max(0, u)) + ")" }); return true; })()`;

async function film(cdp, url, lang, text, day, moment, keep) {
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
  // The bar as a visitor sees it while the day plays (Pause): the player paused again without the bar saying so, the film steps it.
  const playing = () => ev("(__room.pause(false), __room.player.paused = true, true)");
  await playing();
  // 1. The moment found in Node: the page's player taken to its tick, and refused when its picker is not there as in Node.
  const found = moment;
  const there = await read(`(() => { const sim = __room.player.sim; if (sim.tickCount > ${found.t0}) return { late: sim.tickCount };
    __room.player.advance((${found.t0} - sim.tickCount) * ${TICK}); const p = sim.pickers[${found.k}];
    return { tick: sim.tickCount, id: p.id, phase: p.phase, stop: p.stopCursor, elapsed: +p.elapsed.toFixed(3) }; })()`);
  if (there.tick !== found.t0 || there.id !== found.id || there.phase !== "transfer" || there.stop !== 0 || Math.abs(there.elapsed - found.elapsed) > 1e-3)
    throw Error(`room3d ${lang}: the page is not at the moment found in Node (${JSON.stringify(there)} for ${JSON.stringify(found)})`);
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
  await playing();
  await ev(`(__room.view("over"), __room.jump(${START}), true)`);
  await settle();
  const over = await read("({ facts: __room.facts(), bar: (document.querySelector('.room_bar') || {}).textContent || '', card: !!document.querySelector('.fw_day:not([hidden])') })");
  // At half the film's pictures a second (each picture shown twice): from above the people are small, and the weight is the follow's.
  const nOver = Math.round(SEC.over * FPS);
  for (let i = 0; i < nOver; i++) {
    if (i % 2 === 0) {
      await ev(`(__room.jump(${(2 * SPEED.over) / FPS}), true)`);
      await settle();
      await shot("over", null, { note: i === 0 ? "the room from above" : undefined, tick: Number(await ev("__room.player.sim.tickCount")) });
    } else cuts.over.push({ ...cuts.over[cuts.over.length - 1], note: undefined });
  }
  const end = await read("__room.facts()");

  // 2. The form: the room with FROM aisles, the + of the aisles pressed up to the room's own number, the drawing growing with it.
  const VW = 1440, VH = 900;
  await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
  const from = [FROM, ...ROOM.split("-").slice(1)].join("-");
  await send("Page.navigate", { url: `${url}${PATHS.people.slice(1)}?lang=${lang}&room=${from}` });
  await waitFor("document.readyState === 'complete' && !!document.querySelector('[data-ready]') && !!window.AskEngine", 60000);
  await ev("document.fonts.ready.then(() => true)");
  await ev("(document.documentElement.style.scrollBehavior = 'auto', document.documentElement.style.overflowAnchor = 'none', document.querySelector('#ask-room-open').click(), true)");
  await waitFor("!!document.querySelector('#ask-room-form .rm-stage svg.rm-plan') && !!document.querySelector('#rm-now-aisles')", 30000);
  await ev(RING);
  // The drawing and the aisles' row (side by side at this width: room.css, container rm from 840 px), the scroll that has both
  // in the window, and the box round both, 16:9, at least 640 px wide.
  const at = await read(`(() => { const plan = () => document.querySelector('#ask-room-form svg.rm-plan'), row = () => document.querySelector('#rm-now-aisles').closest('.rm-field') || document.querySelector('#rm-now-aisles').parentElement;
    // the drawing with the bar above it (the size of the floor and the m/ft switch, room.js), so that line is whole
    const bar = () => document.querySelector('#ask-room-form .rm-stage-bar'), rect = () => { const p = plan().getBoundingClientRect(), b = bar() ? bar().getBoundingClientRect() : p;
      const left = Math.min(p.left, b.left), top = Math.min(p.top, b.top); return { left, top, right: Math.max(p.right, b.right), bottom: Math.max(p.bottom, b.bottom), width: Math.max(p.right, b.right) - left, height: Math.max(p.bottom, b.bottom) - top }; };
    const top = Math.min(rect().top, row().getBoundingClientRect().top) + scrollY;
    scrollTo(0, Math.max(0, top - 24));
    const s = rect(), r = row().getBoundingClientRect();
    const fm = document.querySelector('#ask-room-form').getBoundingClientRect();
    return { form: { x: fm.left }, stage: { x: s.left, y: s.top, w: s.width, h: s.height }, row: { x: r.left, y: r.top, w: r.width, h: r.height }, scroll: scrollY, side: r.right <= s.left || s.right <= r.left }; })()`);
  await settle();
  if (!at.side) throw Error(`room3d ${lang}: the drawing and the aisles do not stand side by side at ${VW} px (${JSON.stringify(at)})`);
  const pad = 24, x0 = Math.min(at.stage.x, at.row.x) - pad, x1 = Math.max(at.stage.x + at.stage.w, at.row.x + at.row.w) + pad;
  const y0 = Math.min(at.stage.y, at.row.y) - pad, y1 = Math.max(at.stage.y + at.stage.h, at.row.y + at.row.h) + pad;
  const w = Math.min(VW, (VH * FW) / FH, Math.max(640, x1 - x0, ((y1 - y0) * FW) / FH)), h = (w * FH) / FW;
  // from the form's left edge, what the 16:9 box has over to the right of the drawing
  const box = { x: Math.max(0, Math.min(VW - w, x0)), y: Math.max(0, Math.min(VH - h, y1 - y0 > h ? y0 : (y0 + y1) / 2 - h / 2)), w, h };
  if (x1 - x0 > w + 1 || y1 - y0 > h + 1) throw Error(`room3d ${lang}: the drawing and the aisles do not fit one picture (${Math.round(x1 - x0)} x ${Math.round(y1 - y0)})`);
  // The box is as tall as the drawing, so 16:9 takes in the column left of the form, the file's, cut through its words:
  // that strip is laid over with the page's own ground for the cut (a film-only element; the form itself is untouched).
  const cover = await read(`(() => { const x = ${Math.round(x0)}; if (x <= ${Math.round(box.x)}) return 0;
    const c = document.createElement("div"); c.id = "film-cover";
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", bottom: "0", width: x + "px", background: [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find((b) => b && !/^(transparent|rgba\\(.*, 0\\))$/.test(b)) || "#fff", zIndex: "50", pointerEvents: "none" });
    document.body.append(c); return x; })()`);
  // The same above step 1: the box begins in the middle of the form's introduction, whose line was cut along its length.
  const above = await read(`(() => { const step = document.querySelector('#rm-now-aisles').closest('.rm-stepbox').getBoundingClientRect(), bar = document.querySelector('#ask-room-form .rm-stage-bar').getBoundingClientRect();
    const y = Math.floor(Math.min(step.top, bar.top)), c = document.createElement("div"); c.id = "film-cover-top"; if (y <= ${box.y}) return { y: 0, cut: [] };
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", right: "0", height: y + "px", background: [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find((b) => b && !/^(transparent|rgba\\(.*, 0\\))$/.test(b)) || "#fff", zIndex: "50", pointerEvents: "none" });
    document.body.append(c);
    // a line of text that begins under the cover and ends below it would be cut again
    const cut = [], walk = document.createTreeWalker(document.querySelector('#ask-room-form'), NodeFilter.SHOW_TEXT), r = document.createRange();
    for (let n; (n = walk.nextNode());) { if (!n.data.trim()) continue; r.selectNodeContents(n); for (const b of r.getClientRects()) if (b.width && b.top < y - 1 && b.bottom > y + 1) cut.push(n.data.trim().slice(0, 60)); }
    return { y, cut }; })()`);
  if (above.cut.length) throw Error(`room3d ${lang}: the picture's top edge cuts "${above.cut[0]}"`);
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
    ticks: [over.facts.tick, end.tick], formBox: box, formCover: cover, formCoverTop: above.y, drawing: fits, frames: frames.map(({ file, t, cut, note, tick }) => ({ file, t, cut, note, tick })) };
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
    const files = fs.readdirSync(out).filter((f) => /^room3d(-(en|ko)\.webp|\.json)$/.test(f));
    for (const f of files) fs.copyFileSync(path.join(out, f), path.join(to, f));
    console.log(`room3d: ${files.length} files into docs/img/film: ${files.join(", ")}`);
    return;
  }
  const dist = path.join(ROOT, "dist");
  if (!args.includes("--find")) {
    if (!PYTHON) throw Error("Python with Pillow is needed (PYTHON=<path>)");
    if (!fs.existsSync(path.join(dist, "index.html"))) throw Error("dist/ is missing: run npm run build first");
  }
  fs.mkdirSync(out, { recursive: true });
  console.log("room3d: the people answer for the room in Node ...");
  const { text, answer } = flag("day") ? { text: fs.readFileSync(flag("day"), "utf8"), answer: { text: "(--day)" } } : await dayText();
  fs.writeFileSync(path.join(out, "day.json"), text);
  const day = JSON.parse(text);
  console.log("room3d: the moment of the first cut, searched in the day in Node ...");
  const moment = findMoment(text);
  console.log(`room3d: ${moment.id} at tick ${moment.t0} (${moment.moments} moments kept, refused ${JSON.stringify(moment.refused)}): box in the tote after ${moment.done} ticks, nobody within ${moment.near} m, ${moment.full} pairs round the shelf`);
  if (args.includes("--find")) return; // the moment only, no browser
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
    moment, readme: `Three cuts: following a picker at ${SPEED.follow}x; the form, the aisles pressed from ${FROM} to ${ROOM.split("-")[0]}; the same room from above at ${SPEED.over}x, from minute ${START / 60}.`, films: {} };
  try {
    await cdp.send("Page.setBypassCSP", { enabled: true }); // the film's press ring, added from here; the pages are unchanged
    for (const lang of LANGS) {
      const keep = path.join(out, `frames-room3d-${lang}`);
      try { await film(cdp, url, lang, text, day, moment, keep); }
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
