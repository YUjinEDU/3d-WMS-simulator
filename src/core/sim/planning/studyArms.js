"use strict";
// Study 1 arms (docs/experiment-design.md sec. 5, docs/study1-pilot.md). Every arm is a dispatch policy that
// chooses among the identical candidate list through the shared engine (scoreCandidates); arms differ only
// in the waiting-time predictor, except random-tie, which draws among the shortest candidates.
//
//   makeArm(id, opts) -> policy { name, level, fifoBatch: true, freezePlan: true, choose(input) }
//
// Arm ids: F0 | random-tie | M1-L1 | M1-L2 | M2-L1 | M2-L2 | static | shuffled | context-only.
// `shuffled` is the context-conditioned shuffle (docs/study1-harness2c.md sec. 4); the id is kept so existing
// records, tuning keys and tests stay valid.
// opts:
//   params        parameter map (sim config or buildDefaultParams()), for expectedHandlingSec
//   tuning        { M1: {...}, M2: {...} } predictor tuning (predictors.js defaults otherwise)
//   staticTable   for `static` and `context-only`: { binSec, aisles: { aisleId: [mean wait per bin] }, fallback: [per bin],
//                 cellN?: { aisleId: [n per bin] }, minN?, byOpen?: { maxOpen, aisles: { aisleId: [[wait|null per bin] per open] } } }
//                 (scripts/research/fit_controls.js; a null or missing byOpen cell falls back to the static cell)
//   donorBank     for `shuffled`: { version?, entries: [{ runId, roster?, tapeStart?, pickerCount?, open, now, walkSpeed, peers }],
//                 tapeStartOf?: { runId: first tape day }, target?: { runId, roster } }
//   runId         for `shuffled`: this run's id; donor entries from the same run are refused
//   roster        for `shuffled` (and `context-only`): staffed pickers of this run (a run setting, not state).
//                 Taken from opts.roster, else donorBank.target when its runId is this run. A version-2 bank refuses
//                 to run without it; a legacy bank (no version) runs without the roster match and says so in every
//                 decision record (donor.rosterEnforced false).
//   tapeStart     for `shuffled`: first tape day of this run, from opts.tapeStart or donorBank.tapeStartOf[runId];
//                 donors with the same tape start are refused (donor.tapeDisjointEnforced says whether it was known)
//   onDecision    optional callback(record) for the per-dispatch log (research logging only)
//
// What each arm reads (and nothing else): the candidate views, batch, now, planning (nominal speed, static
// geometry, mean pick and setup time), the observation of its level, and for:
//   random-tie  draw("randomTie"): the policy stream policy.randomTie keyed by picker and trip
//   static      its fitted table (aisle and time-of-shift bin); it ignores the peers entirely
//   shuffled    context-conditioned shuffle: the staffed roster (exact, never relaxed) and the observation's open
//               trip count (L2 peers without `ended`; exact, then +-1, +-2, unrestricted) select donor dispatches
//               from OTHER runs on OTHER tape starts, draw("shuffled") picks one, then M2 at L2 on the donor's
//               peers re-based to now. The true peer plans never reach the score; the true open count and the
//               donor's completion context (its peers' `ended`) do.
//   context-only  the static table stratified by the true open trip count at the dispatch (fitted under F0 like
//               static): context, no plans. static < context-only < shuffled < M2-L2 add information in that order.
// No arm keeps state between calls.

const { scoreCandidates, TIE_EPS } = require("./propagate");
const { makeRulePredictor, makeProjectionPredictor } = require("./predictors");

const ARM_IDS = ["F0", "random-tie", "M1-L1", "M1-L2", "M2-L1", "M2-L2", "static", "shuffled", "context-only"];
const MATCH_LEVELS = ["exact", "pm1", "pm2", "unrestricted"];
const DIST_TIE_M = 1e-6; // candidates within 1e-6 m of the shortest distance are ties for random-tie

const zeroWait = () => () => 0;

// ------------------------------------------------------------------------------------------- static
// Expected wait = historical entry wait for (aisle, time-of-shift bin), fitted under F0 on training tapes
// (scripts/research/fit_controls.js: restricted-mean Kaplan-Meier, censored waits kept). Unknown aisle, or a cell
// with fewer than minN attempts (table.cellN): the bin's all-aisle value. Past the last bin: last bin.
// `stats`, when given, counts lookups and fallbacks per arrival bin: { [bin]: [lookups, fallbacks] }.
const binOf = (table, t, n) => Math.max(0, Math.min(n - 1, Math.floor(t / table.binSec)));
function staticCell(table, aisleId, t) {
  const bins = table.aisles[aisleId];
  const nb = (bins || table.fallback).length;
  const b = binOf(table, t, nb);
  const thin = !bins || (table.cellN && table.cellN[aisleId] && table.minN > 0 && !(table.cellN[aisleId][b] >= table.minN));
  const w = thin ? table.fallback[b] : bins[b];
  return { b, w: Number.isFinite(w) && w > 0 ? w : 0, fallback: Boolean(thin) };
}
function staticPredictor(table, stats = null) {
  if (!table || !(table.binSec > 0) || !table.aisles) throw new Error("static arm needs a fitted table");
  return () => (visit) => {
    const c = staticCell(table, visit.aisleId, visit.arrivalTime);
    if (stats) { const r = stats[c.b] || (stats[c.b] = [0, 0]); r[0]++; if (c.fallback) r[1]++; }
    return c.w;
  };
}
// context-only: the static table's byOpen layer at the true open trip count (capped at byOpen.maxOpen); a missing
// or null cell falls back to the static cell (and that one to the bin value). stats: { [bin]: [lookups, open-cell
// hits, static-cell hits, bin fallbacks] }.
function contextPredictor(table, stats = null) {
  if (!table || !(table.binSec > 0) || !table.aisles) throw new Error("context-only arm needs a fitted table");
  const L = table.byOpen || null;
  return (obs) => {
    const open = obs.peers.filter((p) => !p.ended).length;
    const k = L ? Math.min(open, L.maxOpen) : 0;
    return (visit) => {
      const st = staticCell(table, visit.aisleId, visit.arrivalTime);
      const rows = L && L.aisles[visit.aisleId];
      const v = rows && rows[k] ? rows[k][st.b] : null;
      const hit = v !== null && v !== undefined && Number.isFinite(v);
      if (stats) { const r = stats[st.b] || (stats[st.b] = [0, 0, 0, 0]); r[0]++; r[hit ? 1 : st.fallback ? 3 : 2]++; }
      return hit ? Math.max(0, v) : st.w;
    };
  };
}

// ----------------------------------------------------------------------------------------- shuffled
// Context-conditioned shuffle. Context of a dispatch: open trips (L2 peers without `ended`), and the issued-plan
// count kept for the record only (it is NOT the roster: it counts pickers that have been dispatched at least once).
function contextOf(obs) {
  return { planned: obs.peers.length + 1, open: obs.peers.filter((p) => !p.ended).length };
}

// Donor peers re-based to `now`: every absolute time moves by (now - donor.now), so each donor plan keeps its
// age (time since dispatch, since scans, since its end) relative to the dispatch it is used at.
function rebasePeers(peers, shift) {
  const t = (x) => (Number.isFinite(x) ? x + shift : x);
  return peers.map((p) => ({
    ...p,
    dispatchTime: t(p.dispatchTime),
    plannedEndTime: t(p.plannedEndTime),
    visits: p.visits.map((v) => ({ ...v, arrivalTime: t(v.arrivalTime), plannedExitTime: t(v.plannedExitTime) })),
    scans: (p.scans || []).map((s) => ({ t: t(s.t), stopIndex: s.stopIndex })),
    ended: p.ended ? { t: t(p.ended.t), cancelled: p.ended.cancelled } : null,
  }));
}

// The bank's eligible pool for one target run: other runs, same staffed roster (when known), other tape start (when
// known). Built once per arm.
function donorPool(bank, { runId, roster, tapeStart }) {
  const rosterOf = (e) => (e.roster !== undefined ? e.roster : null);
  return bank.entries.filter((e) => e.runId !== runId
    && (roster === null || rosterOf(e) === roster)
    && (tapeStart === null || e.tapeStart === undefined || e.tapeStart !== tapeStart));
}

// Matched donors: open trips exact, then within +-1, then +-2, then unrestricted (the whole pool).
function matchDonors(pool, ctx) {
  for (const [i, tol] of [0, 1, 2].entries()) {
    const m = pool.filter((e) => Math.abs(e.open - ctx.open) <= tol);
    if (m.length) return { matches: m, tol, level: MATCH_LEVELS[i] };
  }
  return { matches: pool, tol: Infinity, level: MATCH_LEVELS[3] };
}

function shuffledObservation(obs, pool, draw, meta = {}) {
  const ctx = contextOf(obs);
  const { matches, tol, level } = matchDonors(pool, ctx);
  if (!matches.length) throw new Error(`shuffled: no donor dispatch for ${JSON.stringify(ctx)}`);
  const donor = matches[Math.min(matches.length - 1, Math.floor(draw("shuffled") * matches.length))];
  const swapped = { level: "L2", now: obs.now, walkSpeed: obs.walkSpeed, self: obs.self,
    peers: rebasePeers(donor.peers, obs.now - donor.now) };
  return { swapped, donor: { runId: donor.runId, tapeStart: donor.tapeStart === undefined ? null : donor.tapeStart, now: donor.now, open: donor.open,
    targetOpen: ctx.open, matches: matches.length, tol, level, rosterEnforced: Boolean(meta.rosterEnforced), tapeDisjointEnforced: Boolean(meta.tapeDisjointEnforced) } };
}

// ------------------------------------------------------------------------------------------- factory
function makeArm(id, opts = {}) {
  if (!ARM_IDS.includes(id)) throw new Error(`unknown arm ${id} (${ARM_IDS.join(", ")})`);
  const params = opts.params;
  const tuning = opts.tuning || {};
  let level = "L1", forObs = zeroWait;
  if (id === "M1-L1" || id === "M1-L2") { level = id.slice(3); forObs = makeRulePredictor(params, tuning.M1 || {}); }
  if (id === "M2-L1" || id === "M2-L2") { level = id.slice(3); forObs = makeProjectionPredictor(params, tuning.M2 || {}); }
  // Per-call lookup statistics of the table arms, reported in the decision record (then reset).
  let lookStats = null;
  const statsSink = { get current() { return lookStats; } };
  if (id === "static") { staticPredictor(opts.staticTable); forObs = (obs) => staticPredictor(opts.staticTable, statsSink.current)(obs); }
  if (id === "context-only") {
    level = "L2";
    if (opts.roster != null && opts.staticTable && opts.staticTable.byOpen && opts.staticTable.byOpen.roster != null && opts.staticTable.byOpen.roster !== opts.roster) {
      throw new Error(`context-only: table fitted for roster ${opts.staticTable.byOpen.roster}, run has ${opts.roster}`);
    }
    contextPredictor(opts.staticTable); // validates the table now
    forObs = (obs) => contextPredictor(opts.staticTable, statsSink.current)(obs);
  }
  let m2 = null, pool = null, poolMeta = null;
  if (id === "shuffled") {
    level = "L2";
    const bank = opts.donorBank;
    if (!bank || !bank.entries || !bank.entries.length) throw new Error("shuffled arm needs a donor bank");
    const target = bank.target && bank.target.runId === opts.runId ? bank.target : null;
    const roster = opts.roster != null ? opts.roster : target && target.roster != null ? target.roster : null;
    const tapeStart = opts.tapeStart != null ? opts.tapeStart : bank.tapeStartOf && bank.tapeStartOf[opts.runId] != null ? bank.tapeStartOf[opts.runId] : null;
    if (bank.version >= 2 && roster === null) {
      throw new Error("shuffled: the staffed roster of this run is unknown (pass opts.roster = the run's picker count; run_arm.js must pass cfg.pickers)");
    }
    pool = donorPool(bank, { runId: opts.runId, roster, tapeStart });
    if (!pool.length) throw new Error(`shuffled: no donor in the bank for roster ${roster}, tape start ${tapeStart}, other runs than ${opts.runId}`);
    poolMeta = { rosterEnforced: roster !== null, tapeDisjointEnforced: tapeStart !== null };
    m2 = makeProjectionPredictor(params, tuning.M2 || {});
  }
  const onDecision = typeof opts.onDecision === "function" ? opts.onDecision : null;

  function choose({ candidates, observation, batch, now, planning, draw }) {
    const t0 = performance.now();
    let waitObs = observation, donor = null, predictor = forObs;
    lookStats = id === "static" || id === "context-only" ? {} : null;
    if (id === "shuffled") {
      const s = shuffledObservation(observation, pool, draw, poolMeta);
      waitObs = s.swapped; donor = s.donor; predictor = m2;
    }
    const r = scoreCandidates(candidates, {
      startTime: now, setupSec: planning.setupSecFor(batch.stops.length), speed: planning.speed,
      classify: planning.classify, handlingTime: planning.handlingTime, waitAt: predictor(waitObs),
    });
    let choice = r.bestIndex;
    let minDist = Infinity;
    for (const c of candidates) minDist = Math.min(minDist, c.totalDistance);
    const shortest = [];
    candidates.forEach((c, i) => { if (c.totalDistance <= minDist + DIST_TIE_M) shortest.push(i); });
    if (id === "random-tie" && shortest.length > 1) choice = shortest[Math.min(shortest.length - 1, Math.floor(draw("randomTie") * shortest.length))];
    const inferMs = performance.now() - t0;
    if (onDecision) {
      const best = r.scores[r.bestIndex].totalSec;
      onDecision({
        t: now, arm: id, nCand: candidates.length, choice, chosenId: candidates[choice].id,
        nShortest: shortest.length, nTiedCost: r.scores.filter((s) => s.totalSec <= best + TIE_EPS).length,
        addedM: candidates[choice].totalDistance - minDist, inferMs,
        cands: r.scores.map((s, i) => ({ id: s.id, dist: candidates[i].totalDistance, travelSec: s.travelSec, pickSec: s.pickSec, waitSec: s.waitSec, totalSec: s.totalSec })),
        ...(donor ? { donor } : {}),
        ...(lookStats ? { lookups: lookStats } : {}),
      });
    }
    return choice;
  }
  return Object.freeze({ name: "study:" + id, arm: id, level, fifoBatch: true, freezePlan: true, choose });
}

module.exports = { ARM_IDS, MATCH_LEVELS, DIST_TIE_M, makeArm, staticPredictor, contextPredictor, staticCell, contextOf, rebasePeers, donorPool, matchDonors, shuffledObservation };
