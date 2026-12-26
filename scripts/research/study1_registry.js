"use strict";
// Seed and tape roles for study 1 (docs/study1/harness-2b.md, docs/study1/experiment-design.md sec. 9-10). One place,
// disjoint seeds, disjoint tape blocks, asserted on load.
//
// A run unit is (role, tape block, replicate). Every unit has its own seed, and the seed drives only the run's
// random streams (rngStreams derives every stream from (seed, name, entity), so two seeds in one block are
// independent streams on the same demand). The tape is the block the registry assigns to the seed; the seed
// no longer chooses days (wave_tapes.pick looks the seed up here).
//
//   fit     F0 runs that fit the `static` table and fill the `shuffled` donor bank, and the  train blocks, odd index
//           M3 label store (scripts/research/m3_data.js: F0, random-cand, random-tie runs)
//   dev     development pilot and fork oracle                                             train blocks, even index
//   tune    M1 / M2 tuning (selection on paired throughput against F0)                    all validation blocks
//   diag    tuning-optimism diagnostic: fresh seeds on DEV and TUNE blocks, balanced       5 dev + 5 val blocks
//   test    RESERVED for the confirmatory run; refused by every development script        all test blocks
//           (opened only by scripts/research/confirm.js, see assertConfirmatory)
//
// No block is shared between fit, dev, tune and test. `diag` deliberately reuses dev and tune blocks with
// fresh seeds (it asks whether the validation tapes or the tuning seeds explain the tuning optimism).
// Each role uses every one of its blocks the same number of times (REPS).
//
// LEGACY: the seeds of the first harness (fit 3001-3020, dev 1001-1020, tune 4001-4008, test 5001-5200) are not
// units. They keep their seed-hash 12-day windows (wave_tapes.pick) so the first pilot and tuning can be
// reproduced as diagnostics. Legacy test seeds stay refused.
const assert = require("node:assert/strict");

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const TAPE_DAYS = 12; // legacy tapes only; registered seeds get their block whatever tapeDays says

// Blocks per partition at BLOCK_MIN_WAVES = 200 (wave_tapes.js): train 25, val 5, test 10. Checked on load of
// the tapes (checkAgainstTapes) so a change of the cut cannot silently shift the assignment.
const BLOCK_COUNTS = Object.freeze({ train: 25, val: 5, test: 10 });
const ROLE_DEF = Object.freeze({
  fit: { part: "train", blocks: range(0, 24).filter((i) => i % 2 === 1), reps: 2, base: 13001 },
  dev: { part: "train", blocks: range(0, 24).filter((i) => i % 2 === 0), reps: 3, base: 11001 },
  tune: { part: "val", blocks: range(0, 4), reps: 2, base: 14001 },
  // diag: dev blocks 0, 6, 12, 18, 24 (index in the partition) and all five validation blocks, 4 fresh seeds each.
  diag: { parts: [{ part: "train", blocks: [0, 6, 12, 18, 24] }, { part: "val", blocks: range(0, 4) }], reps: 4, base: 16001 },
  test: { part: "test", blocks: range(0, 9), reps: 20, base: 15001 },
});

function buildUnits() {
  const units = [];
  for (const [role, d] of Object.entries(ROLE_DEF)) {
    const groups = d.parts || [{ part: d.part, blocks: d.blocks }];
    let k = 0;
    for (const g of groups) for (const b of g.blocks) for (let r = 0; r < d.reps; r++) {
      units.push(Object.freeze({ role, seed: d.base + k++, part: g.part, block: b, blockId: `${g.part}-b${String(b).padStart(2, "0")}`, rep: r }));
    }
  }
  return units;
}
const UNITS = Object.freeze(buildUnits());
const BY_SEED = new Map(UNITS.map((u) => [u.seed, u]));

const LEGACY = Object.freeze({
  fit: Object.freeze({ seeds: range(3001, 3020), tape: "train" }),
  tune: Object.freeze({ seeds: range(4001, 4008), tape: "val" }),
  dev: Object.freeze({ seeds: range(1001, 1020), tape: "train" }),
  test: Object.freeze({ seeds: range(5001, 5200), tape: "test" }),
});

// ROLES keeps the shape older scripts read ({seeds, tape}); `units` and `blocks` add the block structure.
const ROLES = Object.freeze(Object.fromEntries(Object.keys(ROLE_DEF).map((role) => {
  const us = UNITS.filter((u) => u.role === role);
  const parts = [...new Set(us.map((u) => u.part))];
  return [role, Object.freeze({ seeds: us.map((u) => u.seed), tape: parts.length === 1 ? parts[0] : null, units: us, blocks: [...new Set(us.map((u) => u.blockId))], reps: ROLE_DEF[role].reps })];
})));

// ---- load-time checks: disjoint seeds (with legacy too), disjoint blocks across fit/dev/tune/test, balance.
{
  const seen = new Map();
  for (const u of UNITS) { assert(!seen.has(u.seed), `seed ${u.seed} registered twice`); seen.set(u.seed, u.role); }
  for (const [role, r] of Object.entries(LEGACY)) for (const s of r.seeds) assert(!seen.has(s), `legacy ${role} seed ${s} collides with a unit`);
  const owner = new Map();
  for (const u of UNITS) {
    if (u.role === "diag") continue;
    const o = owner.get(u.blockId);
    assert(!o || o === u.role, `block ${u.blockId} shared by ${o} and ${u.role}`);
    owner.set(u.blockId, u.role);
  }
  for (const u of UNITS.filter((x) => x.role === "diag")) assert(["dev", "tune"].includes(owner.get(u.blockId)), `diag block ${u.blockId} is not a dev or tune block`);
  for (const role of Object.keys(ROLE_DEF)) {
    const per = new Map();
    for (const u of UNITS.filter((x) => x.role === role)) per.set(u.blockId, (per.get(u.blockId) || 0) + 1);
    assert.equal(new Set(per.values()).size, 1, `role ${role} uses its blocks unequally`);
  }
  for (const u of UNITS) assert(u.block < BLOCK_COUNTS[u.part], `${u.blockId} beyond ${BLOCK_COUNTS[u.part]} ${u.part} blocks`);
}

function unitOf(seed) { return BY_SEED.get(Number(seed)) || null; }
function legacyRoleOf(seed) {
  for (const [role, r] of Object.entries(LEGACY)) if (r.seeds.includes(Number(seed))) return role;
  return null;
}
function roleOf(seed) { const u = unitOf(seed); return u ? u.role : legacyRoleOf(seed) ? `legacy-${legacyRoleOf(seed)}` : null; }

// Development scripts call this for every run: never the test partition, never a test seed (unit or legacy).
function assertDevelopment(seed, tape) {
  assert.notEqual(tape, "test", "study-1 development scripts never use the test partition");
  const r = roleOf(seed);
  assert(r !== "test" && r !== "legacy-test", `seed ${seed} is reserved for the confirmatory test`);
  const u = unitOf(seed);
  if (u) assert.equal(u.part, tape, `seed ${seed} is a ${u.part} unit (${u.blockId}), not ${tape}`);
}

// A script started for `role` refuses any seed or tape outside it. `role` may be a legacy role ("legacy-dev")
// for reproduction diagnostics. Returns the unit (or a legacy pseudo-unit).
// The one door to the test role (docs/study1/decisions-2026-12-19.md item 5): scripts/research/confirm.js sets
// STUDY1_CONFIRMATORY to CONFIRM_TOKEN for itself and the run processes it starts. Without it the test role is
// refused everywhere; with it only registered test units on the test partition pass.
const CONFIRM_TOKEN = "open-test-partition";
function confirmatoryOpen() { return process.env.STUDY1_CONFIRMATORY === CONFIRM_TOKEN; }
function assertConfirmatory(seed, tape) {
  assert(confirmatoryOpen(), "assertRole: the test role is not runnable from development scripts (only scripts/research/confirm.js opens it)");
  assert.equal(tape, "test", `the confirmatory run uses the test partition, not ${tape}`);
  const u = unitOf(seed);
  assert(u && u.role === "test", `seed ${seed} is not a registered test unit`);
  return u;
}

function assertRole(role, seed, tape) {
  assert(role, "assertRole: a role is required");
  if (role === "test") return assertConfirmatory(seed, tape);
  assertDevelopment(seed, tape);
  const r = roleOf(seed);
  assert.equal(r, role, `seed ${seed} belongs to role ${r}, not ${role}`);
  const u = unitOf(seed);
  if (u) return u;
  const lr = LEGACY[role.replace(/^legacy-/, "")];
  assert.equal(lr.tape, tape, `legacy seed ${seed} runs on ${lr.tape}, not ${tape}`);
  return { role, seed: Number(seed), part: tape, block: null, blockId: null, rep: null, legacy: true };
}

// Cross-check the frozen block counts against the actual cut (called by wave_tapes CLI and the tests).
function checkAgainstTapes(tapes) {
  for (const [p, n] of Object.entries(BLOCK_COUNTS)) assert.equal(tapes.blocks[p].length, n, `${p}: ${tapes.blocks[p].length} blocks, registry expects ${n}`);
}

module.exports = { ROLES, ROLE_DEF, UNITS, LEGACY, TAPE_DAYS, BLOCK_COUNTS, CONFIRM_TOKEN, roleOf, unitOf, assertDevelopment, assertRole, assertConfirmatory, confirmatoryOpen, checkAgainstTapes, range };
