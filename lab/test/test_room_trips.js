"use strict";
// The count's trips against the engine's (two-rooms.md, "what people carry"): the same file, room and carry as people --room
// builds them, one engine run each, completed trips against the count's trips (roomCount.js prepareDay). A trip of the count
// closes at the engine's limits: the boxes a person carries, 8 orders (footwear/routing.js TROLLEY_TOTES), 9 compartments.
// single_lines.csv (400 orders of one box): equal at every carry; the orders close the trips from carry 16 up.
// webshop.csv: the count at most 3 under the engine, which never mixes two waves on a trip (the count's day is one wave).
// Usage: node lab/test/test_room_trips.js (one simulator process, about 10 s)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { open } = require("../lib/question");
const { freeze } = require("../lib/spec");
const engine = require("../lib/engine");
const { ORDERS_A_TRIP } = require("../lib/roomCount");
const { TROLLEY_TOTES } = require("../../src/core/footwear/routing");

const samples = path.resolve(__dirname, "../samples/people");
const ROOM = "aisles=6 length=7.2 shelves=1 per-shelf=10 products=scattered";
const CARRIES = [4, 8, 16, 24];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-trips-"));
let checks = 0;
const ok = (what) => { checks++; console.log("ok  " + what); };

function trips(file, carry) {
  const q = open({ text: fs.readFileSync(path.join(samples, file), "utf8"), encoding: null }, { room: `${ROOM} carry=${carry}` }, null);
  const day = q.forDay(q.asks.at(-1));
  fs.writeFileSync(path.join(tmp, "day.csv"), day.text);
  const { job, inputs } = freeze({ ...q.base("day.csv", day, { packers: 4 }), pickers: 4, seed: 11001 }, tmp);
  let done = 0;
  engine.runJob(job, inputs, (w) => { done = w.sim.completedTrips; });
  return { engine: done, count: day.room.data.trips, byOrders: day.room.data.byOrders, data: day.room.data };
}

try {
  assert.equal(ORDERS_A_TRIP, TROLLEY_TOTES, "the count reads the engine's number of orders a trip");
  const single = CARRIES.map((c) => trips("single_lines.csv", c));
  single.forEach((t, i) => assert.equal(t.count, t.engine, `single_lines carry ${CARRIES[i]}: count ${t.count}, engine ${t.engine}`));
  assert.deepEqual(single.map((t) => t.byOrders > 0), [false, false, true, true], "the orders close the trips from carry 16 up");
  ok(`single_lines.csv: the count's trips equal the engine's at carry ${CARRIES.join(", ")} (${single.map((t) => t.count).join(", ")})`);

  const shop = CARRIES.map((c) => trips("webshop.csv", c));
  shop.forEach((t, i) => assert.ok(t.count <= t.engine && t.engine - t.count <= 3, `webshop carry ${CARRIES[i]}: count ${t.count}, engine ${t.engine}`));
  ok(`webshop.csv: the count at most 3 trips under the engine (${shop.map((t) => `${t.count}/${t.engine}`).join(", ")})`);

  const { roomSentences } = require("../lib/peopleRoomWords");
  const said = (t, lang) => roomSentences(t.data, lang).join("\n");
  assert.match(said(single[3], "en"), /A cart takes at most 8 orders at a time, each in its own box/);
  assert.match(said(single[3], "ko"), /카트 하나는 한 번에 주문을 8건까지/);
  assert.doesNotMatch(said(single[0], "en"), /A cart takes at most/);
  ok("the cart's 8 orders said when they close a trip, in English and Korean, and not when they do not");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`test_room_trips: ${checks} checks passed`);
