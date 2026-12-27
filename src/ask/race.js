// The visitor watches the day: three small plans of the warehouse side by side, one picker fewer than the answer, the
// answer, one more, under one clock. Pickers move (blue on a trip, an amber ring waiting, a small grey dot with nothing to
// do), a bar under each plan fills with the orders packed, and each room stops at its finish. One try of the answer's,
// drawn from its trace (lab/lib/trace.js, format race/1; lab/lib/race.js chose the crews and the try). A canvas per room and
// no library; loaded by page.js after the page is there. Tested in Node by scripts/test_ask_page.js (the pure parts).
//   AskRace.mount(slot, data, W)   data: answers/race.json (or the engine's race); returns { stop() }
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.AskRace = make();
})(this, function () {
  "use strict";
  const PLAY_SEC = 24;            // the whole day in about this many seconds of the visitor's
  const TRAIL_SEC = 150;          // where a picker walked in the last minutes of the day, fading
  const BENCH = [-1.78, -0.66, 2.35, 0.7]; // a packing bench from its middle, m (rackClearance.js TABLE)
  const clock = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

  /** A trace read back: cumulative orders, positions in metres per sample. */
  function decode(t) {
    const sum = (d, k = 1) => { const out = new Float32Array(d.length); let v = 0; for (let i = 0; i < d.length; i++) out[i] = (v += d[i]) / k; return out; };
    return { t0: t.t0Sec, every: t.everySec, frames: t.frames, total: t.total, floor: t.floor, came: sum(t.came), packed: sum(t.packed),
      people: t.people.map((p) => ({ x: sum(p.x, 10), z: sum(p.z, 10), s: p.s })) };
  }

  /** What one room shows at second t of the day: each picker's place and state, the orders in and packed, done or not. */
  function at(room, t, spanSec) {
    const r = room.trace, f = Math.max(0, Math.min(r.frames - 1, (t - r.t0) / r.every)), i = Math.floor(f), j = Math.min(r.frames - 1, i + 1), k = f - i;
    const back = Math.max(1, Math.round(spanSec / r.every)); // a wait of a few seconds inside the span still shows
    const people = r.people.map((p) => {
      let waiting = false;
      for (let q = Math.max(0, j - back); q <= j; q++) if (p.s[q] === "1") { waiting = true; break; }
      return { x: p.x[i] + (p.x[j] - p.x[i]) * k, z: p.z[i] + (p.z[j] - p.z[i]) * k, state: waiting ? "wait" : p.s[j] === "2" ? "idle" : "trip", i, j };
    });
    return { people, came: Math.round(r.came[i]), packed: Math.round(r.packed[i]), done: t >= room.packedAt * 60 };
  }

  /** The words around the picture: caption, the sentence for a screen reader, each room's finish beside the answer's. */
  // A day that climbs (data.climb, lab/lib/race.js climbRace): the rooms are the crews the answer names, fewest people first,
  // each with its own packers; none of them is "the answer", so none is marked, and each is set against the first.
  const crewOf = (data, W, c) => (data.climb ? W.raceCrew(c.pickers, c.packers) : W.pickers(c.pickers));
  function wordsOf(data, W) {
    const o = data.origin === null ? 0 : data.origin, same = (c) => c.pickers === data.answer && (c.packers === undefined || data.packers === null || data.packers === undefined || c.packers === data.packers);
    const a = data.climb ? data.crews[0] : data.crews.find(same);
    const finish = (c) => (data.origin === null ? W.duration(c.packedAt) : clock(o + c.packedAt));
    const rooms = data.crews.map((c) => {
      const d = Math.round(c.packedAt) - Math.round(a.packedAt);
      const versus = c === a ? null : data.climb ? W.raceVersusCrew(d, crewOf(data, W, a)) : d > 0 ? W.raceLater(d, a.pickers) : d < 0 ? W.raceEarlier(-d, a.pickers) : W.raceSame(a.pickers);
      return { pickers: c.pickers, packers: c.packers, label: crewOf(data, W, c), answer: !data.climb && c === a, finish: finish(c), versus, short: c === a ? null : W.raceShort(d) };
    });
    const mean = a.mean === null ? null : data.origin === null ? W.duration(a.mean) : clock(o + a.mean), off = a.mean === null ? 0 : Math.abs(a.packedAt - a.mean);
    // a crew not on this try: tried with these packers on another try only (extra), or never with them (fresh: the chart's crews
    // ran at other packers, lab/lib/race.js traces them fresh); each said as it was
    const notHere = (had) => data.crews.filter((c) => !c.tried && (c.mean !== null) === had).map((c) => c.pickers), extra = notHere(true), fresh = notHere(false);
    return { rooms, one: W.raceOne(data.climb ? null : data.packers ?? null), caption: [W.raceCaption(data.seeds, off >= 3 ? { shown: finish(a), mean } : null), extra.length ? W.raceExtra(extra) : "", fresh.length ? W.raceFresh(fresh, data.packers) : ""].filter(Boolean).join(" "),
      summary: data.climb ? W.raceSummaryCrews(rooms.map((r) => [r.label, r.finish])) : W.raceSummary(rooms.map((r) => [r.pickers, r.finish])) };
  }

  /** data: a race (answers/race.json, or the engine's race()), or "preparing": its place kept, a line that it comes. */
  function mount(slot, data, W) {
    const doc = slot.ownerDocument, win = doc.defaultView;
    const el = (tag, attrs, ...kids) => { const n = doc.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, v); for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c); return n; };
    if (data === "preparing") { // the same place, so the page does not jump when the plans come
      slot.replaceChildren(el("section", { class: "race preparing", "aria-labelledby": "ask-race-head" }, el("h2", { id: "ask-race-head" }, W.raceHead), el("p", null, W.racePreparing)));
      return { stop() {} };
    }
    const rooms = data.crews.map((c) => ({ ...c, trace: decode(c.trace) })), said = wordsOf(data, W), o = data.origin === null ? 0 : data.origin;
    const start = Math.min(...rooms.map((r) => r.trace.t0)), end = Math.max(...rooms.map((r) => r.packedAt * 60)) + 60;
    const show = (t) => (data.origin === null ? W.duration((t - start) / 60) : clock(o + t / 60));
    // The plan: every rack and bench, x to the right and z down, the same box for the three rooms.
    const f = rooms[0].trace.floor, box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x0, z0, x1, z1] of f.racks) { box[0] = Math.min(box[0], x0, x1); box[1] = Math.min(box[1], z0, z1); box[2] = Math.max(box[2], x0, x1); box[3] = Math.max(box[3], z0, z1); }
    const pad = 20, bx = [box[0] / 10 - pad / 10, box[1] / 10 - pad / 10, box[2] / 10 + pad / 10, box[3] / 10 + pad / 10], aspect = (bx[3] - bx[1]) / (bx[2] - bx[0]);

    const clockEl = el("p", { class: "raceclock", "aria-hidden": "true" }, show(start));
    const views = rooms.map((r, k) => {
      const canvas = el("canvas", { "aria-hidden": "true" }), at_ = el("b", { class: "at" }), vs = el("span", { class: "vs" }), vsShort = el("span", { class: "vs short" });
      const done = el("div", { class: "done", hidden: "" }, el("span", { class: "check", "aria-hidden": "true" }), el("span", { class: "plate" }, at_, vs, vsShort)); // a plate: the words stay readable over the plan
      const count = el("span", { class: "count" }), packed = el("span", { class: "packed" }), came = el("span", { class: "came" });
      const node = el("div", { class: `room${said.rooms[k].answer ? " chosen" : ""}` }, el("div", { class: "map" }, canvas, done),
        el("p", { class: "crew" }, el("b", null, said.rooms[k].label), count), el("div", { class: "bar", "aria-hidden": "true" }, came, packed));
      at_.textContent = said.rooms[k].finish;
      vs.textContent = said.rooms[k].versus || "";
      vsShort.textContent = said.rooms[k].short || ""; // narrow screens: "+79 min"
      return { r, canvas, done, count, packed, came, node };
    });
    const range = el("input", { type: "range", min: String(start), max: String(end), step: "30", value: String(start), "aria-label": W.raceTime });
    const play = el("button", { type: "button", class: "secondary" });
    const legend = el("ul", { class: "racekey", "aria-hidden": "true" }, ...["trip", "wait", "idle", "packedKey", "cameKey"].map((k) => el("li", { class: k }, W.raceKey[k])));
    const box_ = el("section", { class: "race", "aria-labelledby": "ask-race-head" },
      el("div", { class: "racetop" }, el("h2", { id: "ask-race-head" }, W.raceHead), clockEl),
      el("p", { class: "hint raceone" }, said.one), // before the picture: its finishes are one try's, and its packers the same in every room
      el("p", { class: "visually-hidden" }, said.summary),
      el("div", { class: "rooms" }, views.map((v) => v.node)),
      el("div", { class: "racecontrols" }, play, range), legend, el("p", { class: "hint" }, said.caption));
    slot.replaceChildren(box_);

    const css = win.getComputedStyle(box_), color = (name, d) => (css.getPropertyValue(name) || d).trim();
    const C = { rack: color("--race-rack", "#c9ced6"), bench: color("--race-bench", "#b7bdc7"), trip: color("--series", "#257de0"), wait: color("--warn-line", "#b07800"), idle: color("--muted", "#545a63"), veil: color("--panel", "#f5f6f8") };
    let t = start, playing = false, last = null, frame = null;
    function paint(v, s) {
      const c = v.canvas, w = c.clientWidth || 200, h = Math.round(w * aspect), dpr = win.devicePixelRatio || 1;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.height = `${h}px`; }
      const g = c.getContext("2d"), sc = (w / (bx[2] - bx[0])) * dpr, X = (x) => (x - bx[0]) * sc, Z = (z) => (z - bx[1]) * sc;
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = C.rack;
      for (const [x0, z0, x1, z1] of f.racks) g.fillRect(X(Math.min(x0, x1) / 10), Z(Math.min(z0, z1) / 10), Math.max(1, Math.abs(x1 - x0) / 10 * sc), Math.max(1, Math.abs(z1 - z0) / 10 * sc));
      g.fillStyle = C.bench;
      for (const [x, z] of f.tables) g.fillRect(X(x / 10 + BENCH[0]), Z(z / 10 + BENCH[1]), (BENCH[2] - BENCH[0]) * sc, (BENCH[3] - BENCH[1]) * sc);
      const r = v.r.trace, back = Math.round(TRAIL_SEC / r.every);
      g.lineWidth = 1.5 * dpr; g.lineCap = "round";
      for (const p of r.people) { // the trail: the last minutes, fading
        const now = s.people[r.people.indexOf(p)];
        for (let q = Math.max(1, now.i - back); q <= now.i; q++) {
          if (p.s[q] === "2" && p.s[q - 1] === "2") continue;
          g.globalAlpha = 0.08 + 0.4 * ((q - (now.i - back)) / back);
          g.strokeStyle = p.s[q] === "1" ? C.wait : C.trip;
          g.beginPath(); g.moveTo(X(p.x[q - 1]), Z(p.z[q - 1])); g.lineTo(X(p.x[q]), Z(p.z[q])); g.stroke();
        }
      }
      g.globalAlpha = 1;
      for (const p of s.people) {
        g.beginPath();
        if (p.state === "idle") { g.fillStyle = C.idle; g.arc(X(p.x), Z(p.z), 2.2 * dpr, 0, 7); g.fill(); }
        else if (p.state === "wait") { g.strokeStyle = C.wait; g.lineWidth = 2 * dpr; g.arc(X(p.x), Z(p.z), 4.5 * dpr, 0, 7); g.stroke(); g.beginPath(); g.fillStyle = C.wait; g.arc(X(p.x), Z(p.z), 1.8 * dpr, 0, 7); g.fill(); }
        else { g.fillStyle = C.trip; g.arc(X(p.x), Z(p.z), 4 * dpr, 0, 7); g.fill(); }
      }
      if (s.done) { g.globalAlpha = 0.9; g.fillStyle = C.veil; g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1; }
    }
    function drawAt(time) {
      t = Math.max(start, Math.min(end, time));
      const span = (end - start) / PLAY_SEC / 30; // about two frames of the film: a wait shorter than that still shows
      clockEl.textContent = show(t);
      range.value = String(Math.round(t));
      range.setAttribute("aria-valuetext", show(t));
      for (const v of views) {
        const s = at(v.r, t, Math.max(span, 6));
        paint(v, s);
        v.done.hidden = !s.done;
        v.count.textContent = s.done ? said.rooms[views.indexOf(v)].finish : W.racePacked(s.packed, v.r.trace.total);
        v.packed.style.width = `${(100 * s.packed) / v.r.trace.total}%`;
        v.came.style.width = `${(100 * s.came) / v.r.trace.total}%`;
      }
      const ended = t >= end;
      play.textContent = playing ? W.racePause : ended ? W.raceAgain : W.racePlay;
      box_.setAttribute("data-at", show(t));
    }
    function tick(now) {
      if (!playing) return;
      if (last !== null) drawAt(t + ((now - last) / 1000) * ((end - start) / PLAY_SEC));
      last = now;
      if (t >= end) { playing = false; drawAt(end); box_.setAttribute("data-ended", "true"); return; }
      frame = win.requestAnimationFrame(tick);
    }
    const go = () => { if (t >= end) t = start; playing = true; last = null; box_.removeAttribute("data-ended"); frame = win.requestAnimationFrame(tick); drawAt(t); };
    const halt = () => { playing = false; if (frame !== null) win.cancelAnimationFrame(frame); frame = null; drawAt(t); };
    play.addEventListener("click", () => (playing ? halt() : go()));
    // the value first: halt() draws the time it stopped at, which sets the slider back
    range.addEventListener("input", () => { const v = Number(range.value); halt(); drawAt(v); });
    // Still with prefers-reduced-motion: the final picture and a play button. Else it starts when it comes into view.
    const still = win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    drawAt(still ? end : start);
    let seen = null;
    if (!still && win.IntersectionObserver) {
      seen = new win.IntersectionObserver((xs) => { if (xs.some((x) => x.isIntersecting)) { seen.disconnect(); seen = null; go(); } }, { threshold: 0.35 });
      seen.observe(box_);
    }
    const resize = () => drawAt(t);
    win.addEventListener("resize", resize);
    box_.setAttribute("data-ready", "true");
    return { stop() { halt(); if (seen) seen.disconnect(); win.removeEventListener("resize", resize); }, at: (time) => drawAt(time), end, start };
  }
  return { mount, decode, at, wordsOf, clock };
});
