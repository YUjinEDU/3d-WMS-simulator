"use strict";
// "Watch this day in 3D", the answer page's side (docs/design/see-your-day.md): one try of the answer, the visitor's own orders, as the text the 3D page
// reads (src/core/session/yourDay.js), and the key it is left under. The day stays in this browser: it goes into localStorage on the click and the 3D page
// takes it out; nothing about it is in an address and nothing is sent.
//
//   const text = await AskEngine.watch();            // the text for the answer on the page, or throws one sentence why not
//   AskEngine.keepDay(text) && location.assign("3d/") // { ok: false, why } when the browser keeps nothing between pages
//   the example (no engine run on the page): the text is days/example.json, made by src/ask/make/day.js
//
// Which try: the one the three rooms show (lab/lib/race.js: the answer's seed nearest the crews' means), of the crew the answer recommends, so the
// picture of the page and the 3D page play the same day. What it says of it: the answer's own mean and range for that crew over its tries.
const { makeDay, KEY } = require("../../core/session/yourDay");
const { ownOrders } = require("../../../lab/lib/orders");
const { floor } = require("../../../lab/lib/engine");
const { rowsOf } = require("../../../lab/lib/race");

/** The answer's table row of a crew, as what it said: minutes after minute 0, over its tries; null when it tried the crew on no seed. */
function saidOf(answer, pickers, packers) {
  const row = rowsOf(answer.decision).find((r) => r.pickers === pickers && r.packers === packers);
  return row && row.packed && row.tried ? { mean: row.packed.mean, lo: row.packed.min, hi: row.packed.max, tries: row.tried } : null;
}

/**
 * The text for one finished try. frozen: { job, inputs } as spec.js freeze made it (race plan: seed of the shown try); record: its trial record (engine.js
 * runJob, or the same read from the trial store); plan: lab/lib/race.js raceOf; answer: the answer's output; versions: { model, data } of this build.
 * Throws the sentence of yourDay.js makeDay when the try cannot be watched.
 */
function dayFrom({ frozen, record, plan, answer, versions }) {
  const { warehouse } = floor(frozen.job, frozen.inputs);
  return makeDay({ job: frozen.job, inputs: frozen.inputs, orders: ownOrders(frozen.job, frozen.inputs, warehouse), record, versions, origin: plan.origin,
    said: saidOf(answer, frozen.job.pickers, frozen.job.packers) });
}

/**
 * "Show me in 3D" of the third answer ("Why are we late?"): the try the answer's longest stretch is on (its seed, the crew the question gave), shown from the
 * minute inside the stretch at which most late orders wait (lab/lib/why.js peakOf, docs/design/why-late.md). why: the why tool's output (decision.stretch with
 * its peak, ctx.question); frozen: that try's job as spec.js freeze made it; record: its trial record. Throws a sentence when there is no moment to show.
 */
function whyDayFrom({ why, frozen, record, origin, versions }) {
  const st = why.decision && why.decision.stretch, kind = st && st.place && st.place.kind;
  if (!st || !st.peak || !["start", "packing", "aisle"].includes(kind)) throw Error("This answer names no place and moment that the 3D view can show.");
  const { warehouse } = floor(frozen.job, frozen.inputs);
  return makeDay({ job: frozen.job, orders: ownOrders(frozen.job, frozen.inputs, warehouse), record, versions, origin, said: null,
    moment: { tick: st.peak.tick, kind, place: kind === "aisle" ? st.place.id : null, deadline: why.ctx.question.deadlineMin ?? null } });
}

/**
 * The text for the last answer of the page. race: what the engine kept of the answer (people.js ctx.onRace: { plan, day, frozen }); null when the answer has
 * no crew to show or is of several days. runTrials: the engine's trials (trials.js), which finds the try again in the store when the answer ran it.
 * pickers: which crew of the plan; the answer's own when not given.
 */
async function watchDay({ race, answer, runTrials, versions, pickers }) {
  if (!race || !answer) throw Error("There is no answer on this page to watch yet.");
  const at = race.plan.crews.findIndex((c) => c.pickers === (pickers ?? race.plan.answer));
  if (at < 0) throw Error("That crew is not one the answer tried.");
  const frozen = race.frozen[at], { records } = await runTrials([frozen]);
  const record = records[0];
  if (!record || record.status !== "ok") throw Error("This try could not be run again, so there is no day to watch.");
  return dayFrom({ frozen, record, plan: race.plan, answer, versions });
}

/** Leaves the day for the 3D page. { ok: true } or { ok: false, why: "blocked" } (storage refused or full): the page says so, the button then does nothing. */
function keepDay(text, storage) {
  try { (storage || localStorage).setItem(KEY, text); return { ok: true }; } catch (e) { return { ok: false, why: "blocked" }; }
}

module.exports = { watchDay, dayFrom, whyDayFrom, keepDay, saidOf, KEY };
