#!/usr/bin/env node
"use strict";
// The first picture on a screen that is taller than wide (src/core/openingView.js): somebody at work is large in the part of the picture the welcome card does not cover.
//
// No browser: the people stand where the engine puts them (the packers of the browser's packing flow, `line`, at their benches), the camera is a three.js PerspectiveCamera
// with the lens and the aspect of the simulator, and the people's positions are projected through it, as scripts/e2e/appearance.js (front) does in the browser. No pixel is judged.
const assert = require("assert");
const { PerspectiveCamera, Vector3 } = require("three");
const { openingView, FOV, WIDE, HEIGHT, CARD } = require("../src/core/openingView");
const { create } = require("./session");

const initial = { strategy: "CLASS-BASED", pickers: 3, packers: 4, forklifts: 2, seed: 0, stockSeed: 0, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false, settings: { packFlow: "line" } };
const sim = create(initial);
const FROM = { x: 22.8, z: 10.6 }; // where the camera of the wide screen stands (FootwearSimulator.goWelcome): the packer nearest to it is the one the opening view is made for
const tables = sim.anchors.packTables.slice(0, sim.packStationCount);
assert.strictEqual(tables.length, 4, "four benches");
const people = tables.map((t) => ({ x: t.x - 0.1, z: t.z + 0.7 })); // where a packer stands at the bench (BENCH_X, BENCH_Z of sim/subsystems/line.js)
const PUT = 1.46 - 0.7; // and the line: 0.76 m further south (PUT_Z)
const near = people.reduce((a, b) => (Math.hypot(a.x - FROM.x, a.z - FROM.z) < Math.hypot(b.x - FROM.x, b.z - FROM.z) ? a : b));

// a point of a person on the canvas, in px from its top left corner; null behind the lens
function project(camera, width, height, x, y, z) {
  const p = new Vector3(x, y, z).project(camera);
  return p.z > 1 || p.z < -1 ? null : { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
}
function camera(view, width, height) {
  const c = new PerspectiveCamera(FOV, width / height, 0.05, 900);
  c.position.set(...view.position); c.lookAt(new Vector3(...view.target)); c.updateMatrixWorld();
  return c;
}
// the same rule as the front check of the browser: head and hands in the picture and under the card, large
function seen(c, width, height, who) {
  const head = project(c, width, height, who.x, HEIGHT, who.z), hands = project(c, width, height, who.x, 1.0, who.z), feet = project(c, width, height, who.x, 0, who.z);
  if (!head || !hands || !feet) return { ok: false, why: "behind the lens" };
  const card = { right: Math.min(412, width - 12), bottom: CARD };
  const inside = (p) => p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  const free = (p) => !(p.x <= card.right && p.y <= card.bottom);
  const tall = (feet.y - head.y) / height;
  return { ok: [head, hands, feet].every(inside) && [head, hands].every(free) && tall >= 0.3, head, hands, feet, tall: +tall.toFixed(2) };
}

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check("a wide canvas keeps the view of the wide screen", () => {
  for (const [w, h] of [[1130, 786], [1150, 810], [900, 600], [508, 485], [WIDE * 500, 500]]) assert.strictEqual(openingView({ width: w, height: h, person: near }), null, `${w}x${h}`);
  assert.ok(openingView({ width: WIDE * 500 - 1, height: 500, person: near }));
  for (const bad of [[0, 500], [500, 0], [NaN, 500]]) assert.strictEqual(openingView({ width: bad[0], height: bad[1], person: near }), null);
});

check("a phone upright, a tablet upright, a narrow window: the nearest packer is large in the free part, in the picture from head to feet", () => {
  // the canvas of the page: 390 px wide with its header and the table of pickers under it (580 px high), the same at 360, 412 and 428; 1024 px with its side panel (714 x 786)
  for (const [w, h] of [[390, 580], [360, 520], [412, 640], [428, 700], [390, 480], [320, 460], [714, 786], [600, 900], [768, 900], [499, 500]]) {
    const view = openingView({ width: w, height: h, person: near });
    assert.ok(view, `${w}x${h}: a view`);
    const s = seen(camera(view, w, h), w, h, near);
    assert.ok(s.ok, `${w}x${h}: ${JSON.stringify(s)}`);
  }
});

check("the rule has teeth: the view of the wide screen on a phone upright leaves nobody large in the free part", () => {
  const wide = { position: [22.8, 2.7, 10.6], target: [17, 1.05, 5.0] };
  for (const [w, h] of [[390, 580], [360, 520]]) {
    const best = people.map((p) => seen(camera(wide, w, h), w, h, p));
    assert.ok(best.every((s) => !s.ok), `${w}x${h}: ${JSON.stringify(best)}`);
  }
  for (const [w, h] of [[1130, 786], [508, 485]]) assert.ok(people.some((p) => seen(camera(wide, w, h), w, h, p).ok), `${w}x${h} with the wide view`); // on the wide screen and at 768 it is satisfied, which is why they keep it
});

check("the packer turned to the line with the carton, 0.76 m south, is in the picture too: head, hands and feet inside, wherever he works", () => {
  for (const [w, h] of [[390, 580], [360, 520], [412, 640], [320, 460], [714, 786], [600, 900]]) {
    const c = camera(openingView({ width: w, height: h, person: near }), w, h);
    for (const dz of [0, PUT / 2, PUT]) for (const y of [HEIGHT, 1.0, 0]) {
      for (const dx of y > 0 ? [-0.3, 0.3] : [0]) { // and the width of the shoulders and the carton in the arms
        const p = project(c, w, h, near.x, y, near.z + dz);
        const side = project(c, w, h, near.x + dx, y, near.z + dz);
        assert.ok(p && side && [p, side].every((q) => q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h), `${w}x${h}: at +${dz.toFixed(2)} m, y ${y}, x ${dx}: ${JSON.stringify([p, side])}`);
      }
    }
  }
});

check("the other benches recede behind the nearest packer: a second packer is in the picture too", () => {
  for (const [w, h] of [[390, 580], [360, 520], [412, 640]]) {
    const c = camera(openingView({ width: w, height: h, person: near }), w, h);
    const inPicture = people.filter((p) => { const a = project(c, w, h, p.x, HEIGHT, p.z), f = project(c, w, h, p.x, 0, p.z); return a && f && [a, f].every((q) => q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h); });
    assert.ok(inPicture.length >= 2, `${w}x${h}: ${inPicture.length} of the packers in the picture`);
  }
});

check("the camera stands near the old place, in the hall and low", () => {
  for (const [w, h] of [[390, 580], [499, 500], [714, 786]]) {
    const { position, target } = openingView({ width: w, height: h, person: near });
    assert.ok(Math.hypot(position[0] - FROM.x, position[2] - FROM.z) < 4, `${w}x${h}: ${position}`);
    assert.ok(position[1] > 1.2 && position[1] < 2.2 && target[1] > 0.3 && target[1] < position[1], `${w}x${h}: ${position} -> ${target}`);
  }
});

check("the same input gives the same camera", () => {
  assert.deepStrictEqual(openingView({ width: 390, height: 580, person: near }), openingView({ width: 390, height: 580, person: near }));
});

let failed = 0;
for (const [name, fn] of checks) {
  try { fn(); console.log("ok   ", name); } catch (e) { failed++; console.log("FAIL ", name, "\n     ", e.message); }
}
for (const [w, h] of [[390, 580], [499, 500], [714, 786]]) { const s = seen(camera(openingView({ width: w, height: h, person: near }), w, h, near), w, h, near); console.log(`${w}x${h}`, JSON.stringify({ head: s.head, feet: s.feet, tall: s.tall })); }
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("test_opening_view: " + checks.length + " checks passed");
