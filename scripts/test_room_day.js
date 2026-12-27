"use strict";
// A day in the visitor's own room, watched in 3D (docs/design/room-in-3d.md): the payload of a room's try plays that try.
// As scripts/test_your_day.js does for the example hall, for rooms: one try of the people answer's job in a room (lab/lib/question.js
// open with room, base, spec.js freeze, engine.js runJob); its payload (session/yourDay.js makeDay with the room and its products)
// goes through JSON and readDay, and the sim built from it (src/core/room/roomSim.js, through scripts/session.js create) plays to
// the end: tick by tick (checkpoint, state digest, the minute of the last packed order), and as the room player plays it, in frames
// at the page's speeds with pauses (checkpoint, digest without _accum). Also: the payload's size and the cost of the largest room.
// One simulator process.   node scripts/test_room_day.js [--only=<name>]
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const { open } = require("../lab/lib/question");
const { freeze, readTextInfo } = require("../lab/lib/spec");
const { floor, runJob } = require("../lab/lib/engine");
const { ownOrders } = require("../lab/lib/orders");
const { create } = require("./session");
const { playTo, checkpoint } = require("../src/core/session/recording");
const { makeDay, readDay, endOf, roomLayout } = require("../src/core/session/yourDay");
const { wallsOf } = require("../src/core/room/roomWalls");
const { propsOf } = require("../src/core/room/roomProps");
const { roomHolds } = require("../src/core/sim/floorPlan");
const { stateDigest } = require("./research/sim_clone");
const { FIXED_DT } = require("../src/core/sim");
const { RoomPlayer } = require("../src/core/room/RoomPlayer");
const versions = (({ model, data }) => ({ model, data }))(require("./model_version"));

const EXAMPLE = "src/ask/examples/footwear-2023-01-12.csv", WEBSHOP = "lab/samples/people/webshop.csv";
// The three rooms of the browser check (the garage also with the example's orders and 4 pickers, who use four waiting places), the
// narrowest room the form takes, packing at either end of the front, and the largest the form takes (for its size and cost). Every
// crew here but one is one the room holds (floorPlan.js roomHolds), so the walls drawn are the drawing's: the shelving's width, no
// wider. The garage holds 3 pickers; its 4 are a crew the visitor gives themselves (people --max-pickers 4), played in a wider room.
const ROOMS = [
  { name: "garage, 2 aisles", file: WEBSHOP, room: { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.2, levels: 4, productsPerShelf: 12 }, pickers: 1, packers: 1, seed: 1 },
  { name: "garage, 2 aisles, 4 pickers", file: EXAMPLE, room: { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.2, levels: 4, productsPerShelf: 12 }, pickers: 4, packers: 2, seed: 1, beyond: true },
  { name: "the narrowest, 1 aisle of 1.2 m", file: WEBSHOP, room: { aisles: 1, aisleLengthM: 2.4, aisleWidthM: 1.2, levels: 4, productsPerShelf: 40 }, pickers: 2, packers: 1, seed: 1 },
  { name: "packing at the right end, 2 aisles", file: WEBSHOP, room: { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.2, levels: 4, productsPerShelf: 12, packing: "right" }, pickers: 3, packers: 1, seed: 1 },
  { name: "packing at the left end, 6 aisles", file: EXAMPLE, room: { aisles: 6, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, packing: "left" }, pickers: 3, packers: 2, seed: 1 },
  { name: "the form's default", file: EXAMPLE, room: { aisles: 6, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6 }, pickers: 3, packers: 2, seed: 3 },
  { name: "12 aisles", file: EXAMPLE, room: { aisles: 12, aisleLengthM: 14.4, aisleWidthM: 1.5, levels: 5, productsPerShelf: 6, carry: 24, pace: 120 }, pickers: 4, packers: 2, seed: 2 },
  { name: "the largest, 20 aisles of 30 m", file: EXAMPLE, room: { aisles: 20, aisleLengthM: 30, aisleWidthM: 2.4, levels: 6, productsPerShelf: 40 }, pickers: 4, packers: 2, seed: 1 },
];
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const cpu = () => process.cpuUsage().user / 1e6;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "room-day-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const digestBut = (sim, leave) => { const f = { ...stateDigest(sim).fields }; for (const k of leave) delete f[k]; return JSON.stringify(f); };

/** The try of a room's answer and its payload, as the answer page makes them (src/ask/engine/watchDay.js dayFrom). */
function tryIn(d) {
  const q = open(readTextInfo(d.file, ROOT), { file: d.file, room: d.room }, null), day = q.forDay(q.asks[0]);
  const dayFile = path.join(TMP, `${ROOMS.indexOf(d)}.csv`);
  fs.writeFileSync(dayFile, day.text);
  const { job, inputs } = freeze({ ...q.base(dayFile, day, { packers: d.packers }), pickers: d.pickers, seed: d.seed }, ROOT);
  let t = cpu();
  const record = runJob(job, inputs), labSec = cpu() - t;
  assert.ok(record.status === "ok" && record.finished, `${d.name}: the try packs every order`);
  const { warehouse } = floor(job, inputs);
  t = cpu();
  const text = makeDay({ job, inputs, orders: ownOrders(job, inputs, warehouse), record, versions, origin: day.origin, said: null });
  return { job, inputs, record, text, labSec, makeSec: cpu() - t, day };
}

/** The room player itself (src/core/room/RoomPlayer.js), fed frames of real time at a speed; frames(f) -> [seconds, speed, paused]. */
function asThePlayer(seen, frames) {
  const f = roomLayout(seen.floor, seen.initial.strategy).layout.floor, player = new RoomPlayer(seen, { speed: 20 }), W = wallsOf(f, seen.crew.pickers), body = 0.25;
  // the furniture the 3D room stands on the floor (roomProps.js): each on something solid of the engine's, a rack or a staffed table
  const props = propsOf(f), within = (p, r) => p.x0 >= r.x0 - 1e-9 && p.x1 <= r.x1 + 1e-9 && p.z0 >= r.z0 - 1e-9 && p.z1 <= r.z1 + 1e-9;
  for (const p of props) assert.ok([...f.racks, ...f.tables.slice(0, f.staffed)].some((r) => within(p, r)), `the ${p.kind} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) stands where the engine has nothing solid`);
  let nearest = Infinity;
  for (let f = 0; !player.ended; f++) {
    const [seconds, speed, paused] = frames(f);
    player.speed = speed; player.paused = paused;
    player.frame(seconds);
    // nobody of the crew walks through the walls the 3D room draws (roomWalls.js); the sim's pickers beyond the crew are not drawn
    for (const p of player.sim.pickers.slice(0, player.sim.pickerCount)) {
      assert.ok(p.x - body >= W.west && p.x + body <= W.east && p.z - body >= W.north && p.z + body <= W.south, `${p.id} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) is outside the walls drawn ${JSON.stringify(W)}`);
      // and nobody walks through that furniture: the middle of a person keeps clear of every piece of it
      for (const q of props) {
        const gap = Math.hypot(Math.max(q.x0 - p.x, 0, p.x - q.x1), Math.max(q.z0 - p.z, 0, p.z - q.z1));
        nearest = Math.min(nearest, gap);
        assert.ok(gap > 0.1, `${p.id} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) walks through the ${q.kind} at (${q.x.toFixed(2)}, ${q.z.toFixed(2)})`);
      }
    }
    assert.ok(f < 1e7, "the player never reaches the end");
  }
  assert.equal(player.end.matched, true);
  assert.ok(nearest < Infinity, "the furniture was looked at");
  return player.sim;
}

for (const d of ROOMS) {
  if (only && !d.name.includes(only)) continue;
  const { job, record, text, labSec, makeSec } = tryIn(d);
  let t = cpu();
  const seen = readDay(JSON.parse(JSON.stringify(text)), versions), readSec = cpu() - t;
  assert.equal(seen.ok, true, `${d.name}: ${seen.sentence}`);
  assert.equal(seen.floor.kind, "room");
  assert.deepEqual([seen.floor.spec.aisles, seen.floor.spec.levels, seen.floor.spec.tables], [d.room.aisles, d.room.levels, d.packers]);
  assert.equal(seen.floor.carry, job.rules.tripUnits);
  // the room as drawn: packing where the visitor put it, the walls the shelving's width (the crew is one the room holds)
  const spec = seen.floor.spec, held = roomHolds({ aisles: spec.aisles, aisleWidth: spec.aisleWidth, packing: spec.packing });
  assert.equal(spec.packing, "front-" + (d.room.packing ?? "middle"), `${d.name}: packing`);
  assert.equal(d.pickers <= held.pickers && d.packers <= held.packers, !d.beyond, `${d.name}: the room holds ${held.packers} packers and ${held.pickers} pickers`);
  const drawn = wallsOf(roomLayout(seen.floor, seen.initial.strategy).layout.floor, seen.crew.pickers), width = spec.aisles * (spec.aisleWidth + 1);
  if (d.beyond) assert.ok(drawn.extra > 0, `${d.name}: a crew beyond the room's is played in a room wider than the drawing (the card says so from 0.3 m), not ${JSON.stringify(drawn)}`);
  else assert.deepEqual([drawn.north, drawn.south, drawn.extra], [0, width, 0], `${d.name}: the walls are the drawing's (0 to ${width} m), not ${JSON.stringify(drawn)}`);
  // the visitor's pace (docs/design/pace.md) goes with the day: without it the 3D room would play other people than the answer did
  assert.equal(seen.initial.settings.pickSec, job.rules.pickSec);
  assert.equal(job.rules.pickSec !== undefined, d.room.pace !== undefined, `${d.name}: the pace reaches the engine`);

  // tick by tick: the lab's try, to the digest
  t = cpu();
  const sim = create(seen.initial, seen.day, seen.floor);
  const shelves = sim.locs.length, stocked = sim.locs.filter((l) => l.cells.length).length;
  const played = playTo(sim, seen.file, seen.file.endTick);
  const playSec = cpu() - t;
  assert.equal(played.matched, true, `${d.name}: checkpoint`);
  assert.equal(stateDigest(sim).all, record.state, `${d.name}: state digest`);
  assert.equal(Math.round(sim.simTime / 60 * 100) / 100, record.metrics.finishedAtMin, `${d.name}: minute`);
  assert.equal(endOf(sim, seen).matched, true);

  // as the player plays it: 60 frames a second at speed 20, and uneven frames with pauses, speeds and single ticks
  const ref = digestBut(sim, ["_accum"]), speeds = [1, 4, 20, 60];
  t = cpu();
  for (const [how, frames] of Object.entries({
    "60 frames a second at 20x": () => [1 / 60, 20, false],
    "uneven frames, pauses, speeds 1 to 60, single ticks": (f) => (f % 97 < 7 ? [1 / 60, 20, true] : f % 89 === 0 ? [FIXED_DT, 1, false] : [(1 + (f % 7) / 10) / 60, speeds[(f >> 8) % 4], false]),
  })) {
    const s = asThePlayer(seen, frames);
    assert.equal(s.tickCount, seen.file.endTick, `${d.name}, ${how}: stops at the end`);
    assert.equal(JSON.stringify(checkpoint(s)), JSON.stringify(seen.file.result), `${d.name}, ${how}: checkpoint`);
    assert.equal(digestBut(s, ["_accum"]), ref, `${d.name}, ${how}: state`);
  }
  const pageSec = (cpu() - t) / 2;
  console.log(`PASS ${d.name}: ${d.room.aisles} aisles of ${d.room.aisleLengthM} m, ${shelves} shelves (${stocked} with a product, ${seen.floor.placement.length} products), carry ${seen.floor.carry}; ` +
    `${seen.day.waves.length} waves, crew ${seen.crew.pickers}+${seen.crew.packers}, last order packed at minute ${seen.minute} (tick ${seen.file.endTick}); payload ${(text.length / 1000).toFixed(1)} kB; ` +
    `CPU lab ${labSec.toFixed(1)} s, makeDay ${makeSec.toFixed(2)} s, readDay ${readSec.toFixed(2)} s, playTo ${playSec.toFixed(1)} s, as the player ${pageSec.toFixed(1)} s`);

  if (d === ROOMS[0]) {
    // A room payload that is not a room the block takes is damaged, said in a sentence and never a throw.
    const p = JSON.parse(text), why = (x) => readDay(JSON.stringify(x), versions).why;
    assert.equal(why({ ...p, floor: { ...p.floor, aisles: 0 } }), "damaged");
    assert.equal(why({ ...p, floor: { ...p.floor, at: [9999] } }), "damaged");
    assert.equal(why({ ...p, floor: { ...p.floor, products: p.floor.products.slice(1) } }), "damaged");
    assert.equal(why({ ...p, floor: { ...p.floor, kind: "hall" } }), "damaged");
    assert.equal(why({ ...p, floor: { ...p.floor, packing: "back-left" } }), "damaged");
    assert.equal(p.floor.packing, undefined, "packing in the middle is left out of the payload, as days were written before");
    // A changed hall (CAD keys) or a room without the file's products is refused when the payload is made.
    assert.throws(() => makeDay({ job: { ...job, layout: { northAisles: 8 } }, orders: { skus: [], waves: [], times: [] }, record, versions }), /not played in 3D/);
    console.log("PASS refusals: a damaged room, a changed hall");
  }
}
// The answer page's side for a room (src/ask/engine/watchDay.js): the people answer in the garage, its race, and the text watchDay makes of it,
// which readDay takes with the room's floor and the player plays to the answer's try. (people runs its own tries: about 15 s CPU.)
(async () => {
  if (only && !"watchDay".includes(only)) return console.log("room day: all passed");
  const [PEOPLE] = require("../lab/tools/people"), { watchDay } = require("../src/ask/engine/watchDay");
  const races = [], g = ROOMS[0], answer = await PEOPLE.run({ file: g.file, room: g.room }, { baseDir: ROOT, jobs: Number(process.env.LAB_TEST_JOBS || 1), onRace: (i, r) => { races[i] = r; } });
  assert.equal(races.length, 1, "a room's answer has a race");
  const text = await watchDay({ race: races[0], answer, versions, runTrials: async (list) => ({ records: list.map((f) => runJob(f.job, f.inputs)) }) });
  const seen = readDay(text, versions);
  assert.equal(seen.ok, true, seen.sentence);
  assert.equal(seen.floor.kind, "room");
  assert.deepEqual([seen.crew.pickers, seen.crew.packers], [answer.decision.crew.pickers, answer.decision.crew.packers]);
  assert.ok(seen.said && seen.said.tries >= 1, "the answer's mean and range for its crew");
  const s = asThePlayer(seen, () => [1 / 60, 60, false]);
  assert.equal(endOf(s, seen).matched, true);
  console.log(`PASS watchDay: the garage's answer (${seen.crew.pickers}+${seen.crew.packers}) as the text the 3D page reads, played to its try's end at minute ${seen.minute}`);
  console.log("room day: all passed");
})().catch((e) => { console.error(e); process.exitCode = 1; });
