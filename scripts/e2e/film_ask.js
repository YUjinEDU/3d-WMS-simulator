// A short film of the answer page for the front page: a real order file (a day of the dataset the page has never seen) is
// dropped on the page, the crews appear as their trials finish, the answer stands there. English and Korean, one GIF each
// (and an MP4 when ffmpeg is there), 960 px wide, at most 12 s and 2 MB.
//
// The page is still changing, so this script waits for what the page and its engine do, never for a number of seconds:
// the page says it is drawn (data-ready), the engine's own promise says the answer is final. Every address and selector it
// relies on is in PAGE below; change them there when the page moves (it was "/ask/" before the front door).
//
// Time: before the drop and after the answer the film runs at real speed. The time the page computes is shortened to fit
// in 12 s when it is longer; film.json then says by how much, with a sentence for the README ("shortened: ...").
//
//   npm run build && npm run test:ask:film          the one command (Chrome via CHROME_PATH, as the other e2e scripts)
//   node scripts/e2e/film_ask.js [outDir]           the same; outDir defaults to scripts/e2e/out/film
//   node scripts/e2e/film_ask.js --assemble [outDir] make the GIF/MP4 again from the frames kept in outDir, without Chrome
// Needs ffmpeg on PATH (FFMPEG=<path> for another) for the MP4 and the best GIF; without it the GIF is made by Python with
// Pillow (PYTHON=<path>, default python3 / python). Exit 1 when the page gives no answer or a film is over its limits.
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const { PATHS } = require("./addresses");
const ROOT = path.resolve(__dirname, "../..");
// Everything the film relies on in the page. When the page changes, change it here.
const PAGE = {
  path: PATHS.people,                                    // the people page under dist/ ("My orders"; the simulator is the root)
  query: (lang) => `?lang=${lang}`,
  ready: "!!document.querySelector('[data-ready]')",     // page.js sets data-ready once the state the address asks for is drawn
  drop: "#ask-drop",                                     // the drop zone: dragenter/dragover/drop with a DataTransfer
  input: "#ask-file",                                    // the file field, used when the drop zone is not there
  head: "#ask-head",                                     // the answer's first sentence
  busy: ".busy",                                         // present while the page computes
};
const LANGS = ["en", "ko"];
const VIEW = { width: 960, height: 720 };                // CSS px = film px (deviceScaleFactor 1)
const FILM = { fps: 10, maxSec: 12, maxBytes: 2 * 1024 * 1024, introSec: 2.0, overSec: 0.8, holdSec: 2.6 };
const CAPTURE_MS = 100;                                   // at most one picture per 100 ms of real time

const argv = process.argv.slice(2), ASSEMBLE = argv.includes("--assemble");
const out = path.resolve(argv.find((a) => !a.startsWith("--")) || path.join(__dirname, "out", "film"));

// ---------------------------------------------------------------- film from frames (no browser)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: "ignore" }); return !r.error && r.status === 0; };
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const PYTHON = process.env.PYTHON || ["python3", "python"].find((p) => has(p, ["-I", "-c", "import PIL"])) || null;

/** The film's clock. Marks are Date.now() ms; real time before the drop and after the answer is kept, the time between is
 *  shortened by `speed` so that the film is at most FILM.maxSec. realAt(t) gives the real ms shown at film second t. */
function timeline(marks) {
  const pre = marks.drop - marks.start, work = marks.final - marks.drop, post = marks.end - marks.final;
  const budget = FILM.maxSec * 1000 - pre - post - 200;
  const speed = Math.max(1, work / Math.max(budget, 1000));
  const filmSec = (pre + work / speed + post) / 1000;
  const realAt = (t) => { const ms = t * 1000; return ms <= pre ? marks.start + ms : ms <= pre + work / speed ? marks.drop + (ms - pre) * speed : marks.final + (ms - pre - work / speed); };
  return { pre, work, post, speed, filmSec, realAt };
}

/** Picks one kept frame per film frame (the last one taken at or before that moment) and writes them as seq/f0000.png ... */
function sequence(dir, frames, marks) {
  const tl = timeline(marks), seq = path.join(dir, "seq");
  fs.rmSync(seq, { recursive: true, force: true });
  fs.mkdirSync(seq, { recursive: true });
  const n = Math.min(Math.round(tl.filmSec * FILM.fps), FILM.maxSec * FILM.fps);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const real = tl.realAt(i / FILM.fps);
    while (j + 1 < frames.length && frames[j + 1].t <= real) j++;
    fs.copyFileSync(path.join(dir, frames[j].file), path.join(seq, `f${String(i).padStart(4, "0")}.png`));
  }
  return { ...tl, frames: n, seq };
}

function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.error || r.status !== 0) throw Error(`ffmpeg failed: ${r.error ? r.error.message : "exit " + r.status}`);
}

/** GIF (ffmpeg, else Pillow) and MP4 (ffmpeg only) of one language; smaller widths and palettes until the GIF is under 2 MB. */
function encode(dir, lang, seq) {
  const gif = path.join(dir, `ask-${lang}.gif`), mp4 = path.join(dir, `ask-${lang}.mp4`), withFfmpeg = has(FFMPEG, ["-version"]);
  const input = ["-framerate", String(FILM.fps), "-i", path.join(seq, "f%04d.png")];
  let made = null;
  for (const [width, colors] of [[960, 128], [880, 96], [800, 64]]) {
    if (withFfmpeg) {
      ffmpeg([...input, "-vf", `scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", gif]);
    } else if (PYTHON) {
      const script = path.join(__dirname, "film_gif.py");
      const r = spawnSync(PYTHON, ["-I", script, seq, gif, String(width), String(colors), String(Math.round(1000 / FILM.fps))], { stdio: "inherit" });
      if (r.error || r.status !== 0) throw Error("Pillow could not make the GIF");
    } else throw Error("Neither ffmpeg nor Python with Pillow is there to make the GIF; the frames are in " + seq);
    made = { file: path.basename(gif), width, colors, bytes: fs.statSync(gif).size, by: withFfmpeg ? "ffmpeg" : "Pillow" };
    if (made.bytes <= FILM.maxBytes) break;
  }
  const result = { gif: made };
  if (withFfmpeg) {
    ffmpeg([...input, "-vf", "scale=960:-2:flags=lanczos", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "28", "-movflags", "+faststart", mp4]);
    result.mp4 = { file: path.basename(mp4), bytes: fs.statSync(mp4).size };
  } else result.mp4 = null;
  return result;
}

/** Makes the films of every language from the frames and marks kept in `dir`; writes film.json; returns the problems. */
function assemble(dir) {
  const report = { page: PAGE.path, view: VIEW, fps: FILM.fps, films: {} }, problems = [];
  for (const lang of LANGS) {
    const keep = path.join(dir, `frames-${lang}`), kept = path.join(keep, "frames.json");
    if (!fs.existsSync(kept)) { problems.push(`${lang}: no frames in ${keep}`); continue; }
    const { frames, marks, answer, file } = JSON.parse(fs.readFileSync(kept, "utf8"));
    const s = sequence(keep, frames, marks), made = encode(dir, lang, s.seq);
    const workSec = +(s.work / 1000).toFixed(1), shownSec = +(s.work / s.speed / 1000).toFixed(1);
    report.films[lang] = { file, answer, frames: s.frames, filmSec: +(s.frames / FILM.fps).toFixed(1), workSec, shownSec,
      speed: +s.speed.toFixed(2), gif: made.gif, mp4: made.mp4,
      readme: s.speed > 1.05 ? `Shortened: the page worked ${Math.round(workSec)} s on this file; the film shows it in ${Math.round(shownSec)} s.` : "Real time, not shortened." };
    if (made.gif.bytes > FILM.maxBytes) problems.push(`${lang}: the GIF is ${made.gif.bytes} bytes, over ${FILM.maxBytes}`);
    if (s.frames / FILM.fps > FILM.maxSec + 0.01) problems.push(`${lang}: the film is ${s.frames / FILM.fps} s long`);
  }
  fs.writeFileSync(path.join(dir, "film.json"), JSON.stringify(report, null, 1));
  return { report, problems };
}

// ---------------------------------------------------------------- frames from the page (Chrome)
async function record() {
  const { launch } = require("./cdp");
  const { start } = require("../../serve");
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, PAGE.path.replace(/^\//, ""), "index.html")) && !fs.existsSync(path.join(dist, "index.html")))
    throw Error("dist/ is missing: run npm run build first");
  fs.mkdirSync(out, { recursive: true });
  // A day of the dataset the page has never seen, as the order file a person would drop (src/ask/make/footwear_csv.js).
  const { rows, csv } = require("../../src/ask/make/footwear_csv"), DAY = "2023-01-16", name = `orders-${DAY}.csv`;
  const text = csv(rows([DAY]).list);
  const { server, url } = await start({ root: dist, host: "127.0.0.1", port: 0 });
  const errors = [];
  const cdp = await launch({ dir: out, windowSize: `${VIEW.width},${VIEW.height}`, onEvent: (d) => {
    if (d.method === "Runtime.exceptionThrown") errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  } });
  const { send, ev, waitFor } = cdp;
  try {
    await send("Emulation.setDeviceMetricsOverride", { width: VIEW.width, height: VIEW.height, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    for (const lang of LANGS) {
      const keep = path.join(out, `frames-${lang}`);
      fs.rmSync(keep, { recursive: true, force: true });
      fs.mkdirSync(keep, { recursive: true });
      await send("Page.navigate", { url: url + PAGE.path + PAGE.query(lang) });
      await waitFor(`document.readyState === 'complete' && ${PAGE.ready}`, 30000);
      await ev("document.fonts.ready.then(() => true)");
      // the engine loads once the page is drawn (page.js ready), so it may come a moment after data-ready
      try { await waitFor("!!window.AskEngine", 30000); } catch (e) { throw Error("the page has no engine (dist/ask/engine.js did not load)"); }
      // The engine's own promise tells when the answer is final; its progress, when trials end.
      await ev(`(() => { const e = window.AskEngine, ask = e.ask; window.__film = { final: null, trials: 0 };
        e.ask = (f, o, p) => ask(f, o, (d, x) => { window.__film.trials = d; if (p) p(d, x); }).then((a) => { window.__film.final = performance.now(); window.__film.answer = a && a.answer; return a; }); return true; })()`);
      // Pictures at a fixed rhythm, in the background, until stopped.
      const frames = [], marks = { start: Date.now() };
      let recording = true, count = 0;
      const loop = (async () => {
        while (recording) {
          const at = Date.now();
          const s = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
          const file = `${String(count++).padStart(5, "0")}.png`;
          fs.writeFileSync(path.join(keep, file), Buffer.from(s.data, "base64"));
          frames.push({ file, t: at });
          const wait = CAPTURE_MS - (Date.now() - at);
          if (wait > 0) await sleep(wait);
        }
      })();
      const pause = async (sec) => { const until = Date.now() + sec * 1000; while (Date.now() < until) await sleep(50); };
      await pause(FILM.introSec);
      // The drop: the zone into view, the file held over it, then let go. Without a drop zone, the file field.
      const zone = await ev(`!!document.querySelector(${JSON.stringify(PAGE.drop)})`);
      if (zone) {
        await ev(`(() => { const z = document.querySelector(${JSON.stringify(PAGE.drop)}); z.scrollIntoView({ block: "center" });
          window.__filmFile = new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, { type: "text/csv" });
          const dt = new DataTransfer(); dt.items.add(window.__filmFile); window.__filmDrag = dt;
          for (const t of ["dragenter", "dragover"]) z.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); return true; })()`);
        await pause(FILM.overSec);
        marks.drop = Date.now();
        await ev(`(document.querySelector(${JSON.stringify(PAGE.drop)}).dispatchEvent(new DragEvent("drop", { dataTransfer: window.__filmDrag, bubbles: true, cancelable: true })), true)`);
      } else {
        const tmp = path.join(out, name);
        fs.writeFileSync(tmp, text);
        const { root } = await send("DOM.getDocument", { depth: -1 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: PAGE.input });
        if (!nodeId) throw Error(`neither ${PAGE.drop} nor ${PAGE.input} is on the page: change PAGE in film_ask.js`);
        marks.drop = Date.now();
        await send("DOM.setFileInputFiles", { nodeId, files: [tmp] });
      }
      // The answer is where the page computes: back to the top once it has started, so that the crews are seen as they come.
      await waitFor(`!!document.querySelector(${JSON.stringify(PAGE.busy)}) || window.__film.final !== null`, 20000);
      await ev("(window.scrollTo(0, 0), true)");
      await waitFor(`window.__film.final !== null && !document.querySelector(${JSON.stringify(PAGE.busy)})`, 600000);
      await ev("document.fonts.ready.then(() => true)");
      marks.final = Date.now();
      await pause(FILM.holdSec);
      recording = false;
      await loop;
      marks.end = Date.now();
      const answer = await ev(`(window.__film.answer || document.querySelector(${JSON.stringify(PAGE.head)})?.textContent || "").slice(0, 300)`);
      if (!/\d|명/.test(answer)) throw Error(`${lang}: no answer on the page: ${answer}`);
      fs.writeFileSync(path.join(keep, "frames.json"), JSON.stringify({ file: name, answer, marks, frames }, null, 1));
      console.log(`film ${lang}: ${frames.length} pictures over ${((marks.end - marks.start) / 1000).toFixed(1)} s, the page worked ${((marks.final - marks.drop) / 1000).toFixed(1)} s; ${answer.split(/(?<=\.)\s/)[0]}`);
    }
    if (errors.length) throw Error("errors on the page: " + errors.join(" | "));
  } finally {
    await cdp.close();
    server.close();
  }
}

if (require.main === module) (async () => {
  if (!ASSEMBLE) await record();
  const { report, problems } = assemble(out);
  for (const [lang, f] of Object.entries(report.films))
    console.log(`film ${lang}: ${f.gif.file} ${(f.gif.bytes / 1024).toFixed(0)} kB (${f.gif.width} px, ${f.gif.by})${f.mp4 ? `, ${f.mp4.file} ${(f.mp4.bytes / 1024).toFixed(0)} kB` : ", no MP4 (no ffmpeg)"}, ${f.filmSec} s; ${f.readme}`);
  if (problems.length) { console.error(problems.join("\n")); process.exitCode = 1; }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });

module.exports = { timeline, PAGE };
