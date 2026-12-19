"use strict";
// Dispatch policies for the route decision at dispatch (docs/study1/experiment-design.md sec. 3 and 5).
// A policy is a stateless object:
//   { name, level, fifoBatch, freezePlan, choose({ candidates, observation, picker, batch, now, planning }) -> index }
// - candidates: allow-listed copies (planning/observe.js candidateViews), candidate 0 is the shortest
//   (planWaveRoute's choice). The returned integer indexes this list.
// - observation: observe(sim, level, picker.id) for the policy's level; never the live sim.
// - picker: { id, index } only. batch: { stops: [StopView] }.
// - planning: { speed, classify, handlingTime, setupSecFor } nominal planning helpers over static layout.
// fifoBatch / freezePlan declare what the policy needs; the sim ORs them with config.fifoBatch /
// config.freezePlan. The sim owns every random draw at dispatch; a policy draws nothing.

const { scoreCandidates } = require("./propagate");
const { LEVEL_INFO } = require("./predictors");

// The study's information levels (everything but `privileged`): L1, L1E, L1S, L2 (observe.js header).
const STUDY_LEVELS = Object.freeze(Object.keys(LEVEL_INFO).filter((l) => l !== "privileged"));

// Today's behaviour: candidate 0, the sim's contention-scored batch choice, re-sequencing on.
const shipped = Object.freeze({
  name: "shipped",
  level: "privileged",
  fifoBatch: false,
  freezePlan: false,
  choose: () => 0,
});

// F0: FIFO batch, candidate 0, plan frozen.
const frozenShortest = Object.freeze({
  name: "frozen-shortest",
  level: "L1",
  fifoBatch: true,
  freezePlan: true,
  choose: () => 0,
});

// Generic scored policy: argmin over the candidates of travel + pick + predicted waiting, with the shared
// engine (scoreCandidates). predictor(observation) -> waitAt(visit) -> seconds, or pass waitAt(visit, observation).
function makeScoredPolicy({ name = "scored", level = "L1", waitAt = null, predictor = null } = {}) {
  if (!waitAt && !predictor) throw new Error("makeScoredPolicy needs waitAt(visit, observation) or predictor(observation)");
  if (!STUDY_LEVELS.includes(level)) throw new Error(`a scored policy observes ${STUDY_LEVELS.join(", ")}, not ${level}`);
  return Object.freeze({
    name,
    level,
    fifoBatch: true,
    freezePlan: true,
    choose({ candidates, observation, batch, now, planning }) {
      const w = predictor ? predictor(observation) : (visit) => waitAt(visit, observation);
      // Same clock as the issued plans the peers are observed through: nominal setup, then the walk.
      const r = scoreCandidates(candidates, {
        startTime: now, setupSec: planning.setupSecFor(batch.stops.length), speed: planning.speed,
        classify: planning.classify, handlingTime: planning.handlingTime, waitAt: w,
      });
      return r.bestIndex;
    },
  });
}

const BUILT_IN = { shipped, "frozen-shortest": frozenShortest };

function resolvePolicy(p) {
  if (!p) return shipped;
  if (typeof p === "string") {
    if (!BUILT_IN[p]) throw new Error(`unknown dispatch policy "${p}" (built in: ${Object.keys(BUILT_IN).join(", ")}; scored: pass makeScoredPolicy(...))`);
    return BUILT_IN[p];
  }
  if (typeof p.choose !== "function" || !p.level) throw new Error("a dispatch policy needs choose() and level");
  if (p.level === "privileged" && p !== shipped) throw new Error(`only the shipped policy observes privileged state (${p.name})`);
  if (!STUDY_LEVELS.includes(p.level) && p.level !== "privileged") throw new Error(`unknown observation level ${p.level}`);
  return p;
}

module.exports = { shipped, frozenShortest, makeScoredPolicy, resolvePolicy, BUILT_IN, STUDY_LEVELS };
