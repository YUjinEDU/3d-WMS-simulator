"use strict";
// Movements no person, trolley or truck makes, counted on every tick from positions alone.
//   node scripts/audit_motion.js                       default rules, browser rules and field mode, a table per setting
//   node scripts/audit_motion.js --settings=field --runs=RANDOM/8/5 --hours=1 --list=20
// Per agent and tick (0.25 s):
//   jump     the body moved further than anybody walks (truck: drives) in a tick
//   spin     the body turned faster than BODY_TURN_RATE (truck: its own yaw limit)
//   cart     the trolley's centre moved, or it turned, further than a trolley pushed by that body can
//   slide    a step of the body more than 75 degrees off the way it faces, other than round a trolley it turns
//   crab     sideways, and backwards: on like that for more than FAR metres, with no second of anything else in between
//   dither   within 4 s the body turned to and fro three times or more, 20 degrees or more each way
// Per pair, as episodes (a gap of over 1 s starts a new one) and seconds, deeper than SHALLOW:
//   man-man, man-cart (another picker's), cart-cart, truck-man, truck-cart, truck-truck
// Not a check of the rules' own books: nothing here reads a reservation, a claim or a queue.
const os = require("node:os");
const { fork } = require("node:child_process");
const { overlapDepth, forkliftBox } = require("./lib/movementWatch");

const DT = 0.25, BODY = 0.28, SHALLOW = 0.02, FAR = 2.5;
const LIMIT = { walk: 0.55, truck: 0.75, turn: 2.4 * DT + 0.03, truckTurn: 0.9 * DT + 0.03, cartTurn: 2.4 * DT + 0.03 };
const SETTINGS = {
  default: {},
  browser: { packFlow: "handled" },
  field: { packFlow: "handled", moveRule: "autonomous", scanRule: "physical", liftRule: "two-stop" },
};
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const cartBox = (t) => ({ x: t.x, z: t.z, c: Math.cos(t.heading), s: Math.sin(t.heading), hl: 0.6, hw: 0.33 });
function discIn(p, b) { // how deep a body is in a box
  const dx = p.x - b.x, dz = p.z - b.z;
  return BODY - Math.hypot(Math.max(0, Math.abs(dx * b.c + dz * b.s) - b.hl), Math.max(0, Math.abs(dz * b.c - dx * b.s) - b.hw));
}
// The trolley a picker has with it, on the walk back as well.
function cartOf(sim, p) {
  if (!p.active || p.phase === "off_shift") return null;
  const s = sim.traffic.motion.states.get(p.id);
  return (s && s.trolley) || null;
}

function createMotionAudit() {
  const last = new Map(), open = new Map(), w = { ticks: 0, points: {}, pairs: {}, examples: [], moved: 0 };
  const point = (kind, where, t, id, size) => {
    const r = ((w.points[kind] ||= {})[where] ||= { n: 0, max: 0 });
    r.n++; r.max = Math.max(r.max, size);
    w.examples.push({ kind, where, t, id, size: +size.toFixed(2) });
  };
  const pair = (kind, where, t, a, b, depth, sim) => {
    const key = `${kind} ${a} ${b}`;
    let e = open.get(key);
    if (!e || t - e.end > 1) {
      e = { kind, where, t, id: `${a} ${b}`, end: t, sec: 0, size: 0 };
      open.set(key, e); w.examples.push(e);
      ((w.pairs[kind] ||= {})[where] ||= { n: 0, sec: 0, max: 0 }).n++;
    }
    e.end = t; e.sec += DT; e.size = Math.max(e.size, +depth.toFixed(2));
    const r = w.pairs[kind][e.where]; r.sec += DT; r.max = Math.max(r.max, depth);
  };
  w.tick = (sim) => {
    const t = sim.simTime, T = sim.traffic;
    const zone = (x, z) => { const c = T.classify(x, z).kind; return c !== "open" ? c : x > T.zone.x0 - 1 && x < T.zone.x1 + 6 && z > T.zone.z0 - 4 ? "pack" : "open"; };
    const men = sim.pickers.filter((p, i) => i < sim.pickerCount || p.active);
    const carts = new Map(men.map((p) => [p.id, cartOf(sim, p)]));
    for (const p of [...men, ...sim.forklifts]) {
      const truck = !("stopCursor" in p), c = truck ? null : carts.get(p.id), o = last.get(p.id);
      const now = { x: p.x, z: p.z, h: p.heading, phase: p.phase, c: c && { x: c.x, z: c.z, h: c.heading, parked: Boolean(c.parked) }, still: false, turns: o ? o.turns : [], dir: o ? o.dir : 0, sum: o ? o.sum : 0, odd: o ? o.odd : null };
      last.set(p.id, now);
      if (!o) continue;
      const step = Math.hypot(p.x - o.x, p.z - o.z), turn = angle(p.heading - o.h), who = truck ? "truck" : p.phase === o.phase ? p.phase : `${o.phase}>${p.phase}`;
      const where = `${who} ${zone(p.x, p.z)}`;
      w.moved += step > 1e-4 ? 1 : 0;
      if (step > (truck ? LIMIT.truck : LIMIT.walk)) point("jump", where, t, p.id, step);
      if (Math.abs(turn) > (truck ? LIMIT.truckTurn : LIMIT.turn)) point("spin", where, t, p.id, Math.abs(turn));
      if (!truck && step > 0.04 && step <= LIMIT.walk && !(now.c && o.c && Math.abs(angle(now.c.h - o.c.h)) > 0.05)) {
        const off = Math.abs(angle(Math.atan2(p.z - o.z, p.x - o.x) + p.heading));
        if (off > 1.31) point("slide", where, t, p.id, off);
        const kind = off > 1.83 ? "backwards" : off > 1.31 ? "crab" : null, on = now.odd;
        if (kind && on && on.kind === kind) now.odd = { ...on, m: on.m + step, t };
        else if (kind) now.odd = { kind, m: step, t, where };
        if (kind && now.odd.m > FAR && now.odd.m - step <= FAR) point(kind, now.odd.where, t, p.id, now.odd.m);
      }
      if (now.odd && t - now.odd.t > 1) now.odd = null;
      // To and fro: a turn counts once it has gone 20 degrees the other way.
      if (!truck) {
        const s = Math.sign(turn);
        if (s && s !== now.dir) { now.dir = s; now.sum = 0; }
        now.sum += Math.abs(turn);
        if (now.sum > 0.35 && (!now.turns.length || now.turns[now.turns.length - 1].s !== now.dir)) now.turns = [...now.turns, { t, s: now.dir }];
        now.turns = now.turns.filter((k) => t - k.t <= 4);
        if (now.turns.length >= 4) { point("dither", where, t, p.id, now.turns.length); now.turns = []; }
      }
      // A trolley that is there from one tick to the next: only at the place where trolleys are taken and left.
      if (!truck && Boolean(now.c) !== Boolean(o.c)) point(now.c ? "cart comes" : "cart goes", where, t, p.id, 0);
      now.still = step < 1e-3 && (!now.c || !o.c || Math.hypot(now.c.x - o.c.x, now.c.z - o.c.z) < 1e-3);
      if (now.c && o.c) {
        const cs = Math.hypot(now.c.x - o.c.x, now.c.z - o.c.z), ct = Math.abs(angle(now.c.h - o.c.h));
        // The bar turns no faster than the body may: at 1.02 m that is 0.6 m, on top of the step.
        if (cs > step + 1.02 * LIMIT.cartTurn || ct > LIMIT.cartTurn) point("cart", `${now.c.parked !== o.c.parked ? "park " : ""}${where}`, t, p.id, Math.max(cs / 1.02, ct));
      }
    }
    const boxes = new Map(men.map((p) => [p.id, carts.get(p.id) && cartBox(carts.get(p.id))]));
    const flat = (a, b) => (a === b ? a : [a, b].sort().join("+"));
    const rest = (...a) => (a.every((p) => last.get(p.id).still) ? "still " : "");
    const what = (p) => `${rest(p)}${p.active || p.phase === "to_staging" ? p.phase : "off"} ${zone(p.x, p.z)}`;
    for (let i = 0; i < men.length; i++) for (let j = i + 1; j < men.length; j++) {
      const p = men[i], q = men[j], d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d > 4) continue;
      const P = boxes.get(p.id), Q = boxes.get(q.id), where = flat(what(p), what(q));
      if (2 * BODY - d > SHALLOW) pair("man-man", where, t, p.id, q.id, 2 * BODY - d);
      if (Q && discIn(p, Q) > SHALLOW) pair("man-cart", where, t, p.id, q.id, discIn(p, Q));
      if (P && discIn(q, P) > SHALLOW) pair("man-cart", where, t, q.id, p.id, discIn(q, P));
      if (P && Q) { const o = overlapDepth(P, Q); if (o > SHALLOW) pair("cart-cart", where, t, p.id, q.id, o); }
    }
    for (const [k, f] of sim.forklifts.entries()) {
      const F = forkliftBox(f);
      for (const p of men) {
        if (Math.hypot(p.x - f.x, p.z - f.z) > 4.5) continue;
        const d = discIn(p, F), P = boxes.get(p.id);
        if (d > SHALLOW) pair("truck-man", `${f.phase} / ${what(p)}`, t, f.id, p.id, d);
        if (P) { const o = overlapDepth(F, P); if (o > SHALLOW) pair("truck-cart", `${f.phase} / ${what(p)}`, t, f.id, p.id, o); }
      }
      for (const g of sim.forklifts.slice(k + 1)) { const o = overlapDepth(F, forkliftBox(g)); if (o > SHALLOW) pair("truck-truck", `${f.phase}+${g.phase}`, t, f.id, g.id, o); }
    }
    w.ticks++;
  };
  return w;
}
module.exports = { createMotionAudit, SETTINGS };

function runOne({ setting, strategy, pickers, seed, hours, forklifts = 2 }) {
  const { create } = require("./session"), { FIXED_DT } = require("../src/core/sim");
  const sim = create({ strategy, pickers, packers: 4, forklifts: Math.max(1, forklifts), seed, stockSeed: seed, rngMode: "isolated", dispatchPolicy: "shipped",
    freezePlan: false, fifoBatch: false, settings: SETTINGS[setting] });
  const w = createMotionAudit();
  w.tick(sim);
  if (!forklifts) sim.forklifts.length = 0; // pickers only, to tell whose fault a jam is
  while (sim.simTime < hours * 3600) { sim.step(FIXED_DT); w.tick(sim); }
  return { setting, run: `${strategy}/${pickers}/${seed}`, picked: sim.trueInventory.kpi.picked, points: w.points, pairs: w.pairs, examples: w.examples };
}

if (require.main === module) {
  if (process.argv[2] === "--worker") process.on("message", (c) => process.send(runOne(c)));
  else {
    const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
    const hours = Number(arg("hours", 2)), list = Number(arg("list", 0)), only = arg("kind", "");
    const runs = arg("runs", "RANDOM/8/5,CLASS-BASED/8/1,CLASS-BASED/6/9173,DEDICATED/8/43,HYBRID/6/7").split(",");
    const jobs = arg("settings", "default,browser,field").split(",").flatMap((setting) => runs.map((r) => {
      const [strategy, pickers, seed] = r.split("/");
      return { setting, strategy, pickers: +pickers, seed: +seed, hours, forklifts: Number(arg("forklifts", 2)) };
    }));
    const out = [];
    let next = 0;
    const finish = () => {
      for (const setting of new Set(jobs.map((j) => j.setting))) {
        const mine = out.filter((r) => r.setting === setting), sum = {};
        for (const r of mine) for (const group of [r.points, r.pairs]) for (const [k, by] of Object.entries(group)) for (const [where, v] of Object.entries(by)) {
          const e = ((sum[k] ||= {})[where] ||= { n: 0, sec: 0, max: 0 });
          e.n += v.n; e.sec += v.sec || 0; e.max = Math.max(e.max, v.max);
        }
        console.log(`\n== ${setting}: ${mine.length} runs of ${hours} h, ${mine.reduce((a, r) => a + r.picked, 0)} pairs picked (${mine.map((r) => r.picked).join(" ")})`);
        for (const [k, by] of Object.entries(sum)) {
          const rows = Object.entries(by).sort((a, b) => b[1].n - a[1].n), all = rows.reduce((a, [, v]) => [a[0] + v.n, a[1] + v.sec, Math.max(a[2], v.max)], [0, 0, 0]);
          console.log(`${k.padEnd(11)} ${String(all[0]).padStart(6)}  ${all[1] ? all[1].toFixed(0).padStart(7) + " s" : "         "}  max ${all[2].toFixed(2)}   ${rows.slice(0, 6).map(([w, v]) => `${w} ${v.n}`).join(" | ")}`);
        }
        if (list) for (const r of mine) for (const e of r.examples.filter((e) => !only || only.split(",").includes(e.kind)).slice(0, list)) console.log(`  ${r.run} ${e.kind} ${e.t} ${e.id} ${e.size}${e.sec ? ` ${e.sec}s` : ""} ${e.where}`);
      }
    };
    for (let k = 0; k < Math.min(Number(arg("jobs", Math.min(5, os.cpus().length))), jobs.length); k++) {
      const c = fork(__filename, ["--worker"]);
      const give = () => (next < jobs.length ? c.send(jobs[next++]) : c.disconnect());
      c.on("message", (r) => { out.push(r); if (out.length === jobs.length) finish(); give(); });
      c.on("exit", (code) => { if (code) { console.error("worker failed"); process.exitCode = 1; } });
      give();
    }
  }
}
