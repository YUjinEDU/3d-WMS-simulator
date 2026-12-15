"use strict";
// Seed and tape roles for study 1 (docs/study1-pilot.md). One place, disjoint ranges, asserted on load.
// A seed drives the run's random streams AND picks its tape days inside the partition (wave_tapes.pick).
//
//   fit     training tapes: F0 runs that fit the `static` table and fill the `shuffled` donor bank
//   tune    validation tapes: M1 / M2 tuning (selection on paired throughput against F0)
//   dev     training tapes: the development pilot (20 paired seeds) and the fork oracle
//   test    test tapes: RESERVED for the confirmatory run; refused by every study-1 development script
const assert = require("node:assert/strict");

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const ROLES = Object.freeze({
  fit: Object.freeze({ seeds: range(3001, 3020), tape: "train" }),
  tune: Object.freeze({ seeds: range(4001, 4008), tape: "val" }),
  dev: Object.freeze({ seeds: range(1001, 1020), tape: "train" }),
  test: Object.freeze({ seeds: range(5001, 5200), tape: "test" }),
});
const TAPE_DAYS = 12;

{
  const seen = new Map();
  for (const [role, r] of Object.entries(ROLES)) for (const s of r.seeds) {
    assert(!seen.has(s), `seed ${s} is in both ${seen.get(s)} and ${role}`);
    seen.set(s, role);
  }
}

function roleOf(seed) {
  for (const [role, r] of Object.entries(ROLES)) if (r.seeds.includes(seed)) return role;
  return null;
}

// Development scripts call this for every run: never the test partition, never a test seed.
function assertDevelopment(seed, tape) {
  assert.notEqual(tape, "test", "study-1 development scripts never use the test partition");
  assert.notEqual(roleOf(seed), "test", `seed ${seed} is reserved for the confirmatory test`);
}

module.exports = { ROLES, TAPE_DAYS, roleOf, assertDevelopment, range };
