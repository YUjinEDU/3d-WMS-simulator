"use strict";
// M3, the learned waiting-time predictor of study 1 (docs/study1/experiment-design.md sec. 5; docs/study1/m3.md).
// Same interface as M1 and M2 (predictors.js): makeLearnedPredictor(params, model) -> forObservation(view) ->
// waitAt(visit) -> seconds >= 0, plugged into the shared engine (propagate.js). Pure: no simulator import, no
// random draws, no clock, no state kept between observations. Inference is plain float64 JavaScript; the model
// is a JSON file of weights trained by research/m3/train_m3.py on factual entry labels of the FIT role.
//
// What it reads (the L1 predictorView of observe.js, nothing else):
//   view.now, view.level (must carry neither scans nor ends: M3 is an L1 arm),
//   view.peers[].{dispatchTime, plannedEndTime}, view.peers[].visits[].{aisleId, mode, entryDir, arrivalTime,
//   plannedExitTime}; the focal visit's {aisleId, mode, entryDir, arrivalTime, insideSec}.
//   Peer selection is the stale rule M1 and M2 use at L1 (livePeers, staleSec 600).
//
// Features (FEATURE_VERSION; the training rows are built by this same code, scripts/research/m3_data.js):
//   query q (focal visit and context, QUERY_NAMES), plus a one-hot of the focal aisle over model.aisles;
//   set S: one row per live peer visit in the focal aisle (PEER_NAMES), at most MAX_SET, nearest in time first.
// Network (DeepSets): e_i = phi(norm(s_i)); pooled = sum_i e_i; y = softplus(rho([norm(q), onehot, pooled]))
//   * model.yScale * model.waitScale. phi and rho are dense layers with ReLU between them, linear last layer.
const { levelInfo, _internals } = require("./predictors");
const { livePeers, conflicts } = _internals;

const FEATURE_VERSION = 1;
const MAX_SET = 8;
const STALE_SEC = 600;
const QUERY_NAMES = Object.freeze(["horizon", "inside", "isReturn", "entryDir", "tShift", "nLive", "loadNear", "aisleRight", "aisleRow"]);
const PEER_NAMES = Object.freeze(["dStart", "dEnd", "dur", "conflict", "peerReturn", "age", "intoPlan", "overlap", "overdue"]);

const aisleSide = (id) => (String(id).startsWith("R:") ? 1 : 0);
const aisleRow = (id) => { const k = Number(String(id).split(":")[1]); return Number.isFinite(k) ? k / 16 : 0; };

// Peer-visit index of one observation: live peers' visits by aisle, with the peer's plan times attached.
function indexPeers(view) {
  const m = new Map();
  const all = [];
  for (const p of livePeers(view, STALE_SEC, "level")) {
    for (const u of p.visits) {
      const item = { u, dispatchTime: p.dispatchTime, plannedEndTime: p.plannedEndTime };
      all.push(item);
      if (!m.has(u.aisleId)) m.set(u.aisleId, []);
      m.get(u.aisleId).push(item);
    }
  }
  return { byAisle: m, all, nLive: livePeers(view, STALE_SEC, "level").length };
}

// Feature rows of one focal visit: { q: number[QUERY_NAMES], aisleId, set: number[PEER_NAMES][] }.
function featuresOf(view, index, v) {
  const now = view.now;
  const a = v.arrivalTime;
  const inside = Number.isFinite(v.insideSec) ? v.insideSec : Math.max(0, v.plannedExitTime - a);
  const b = a + inside;
  let loadNear = 0;
  for (const it of index.all) if (it.u.arrivalTime < b + 120 && it.u.plannedExitTime > a - 120) loadNear++;
  const q = [(a - now) / 600, inside / 120, v.mode === "return" ? 1 : 0, v.entryDir > 0 ? 1 : -1, now / 14400,
    index.nLive / 5, loadNear / 5, aisleSide(v.aisleId), aisleRow(v.aisleId)];
  const list = index.byAisle.get(v.aisleId) || [];
  const rows = list.map((it) => {
    const u = it.u;
    const overlap = Math.max(0, Math.min(u.plannedExitTime, b) - Math.max(u.arrivalTime, a));
    return [(u.arrivalTime - a) / 120, (u.plannedExitTime - a) / 120, (u.plannedExitTime - u.arrivalTime) / 120,
      conflicts(v, u) ? 1 : 0, u.mode === "return" ? 1 : 0, (now - it.dispatchTime) / 600,
      (u.arrivalTime - it.dispatchTime) / 600, overlap / 120, (now - it.plannedEndTime) / 600];
  });
  // Nearest in time first (gap between the two presences, then start), at most MAX_SET.
  const gap = (r) => Math.max(0, r[0] - inside / 120, -r[1]);
  rows.sort((x, y) => gap(x) - gap(y) || x[0] - y[0]);
  return { q, aisleId: v.aisleId, set: rows.slice(0, MAX_SET) };
}

// ---------------------------------------------------------------------------------------------- network
function dense(layer, x) {
  const { W, b } = layer; // W: out x in (row-major arrays), b: out
  const out = new Array(b.length);
  for (let o = 0; o < b.length; o++) {
    const row = W[o];
    let s = b[o];
    for (let i = 0; i < x.length; i++) s += row[i] * x[i];
    out[o] = s;
  }
  return out;
}
function mlp(layers, x) {
  let h = x;
  for (let k = 0; k < layers.length; k++) {
    h = dense(layers[k], h);
    if (k < layers.length - 1) for (let i = 0; i < h.length; i++) if (h[i] < 0) h[i] = 0;
  }
  return h;
}
const softplus = (z) => (z > 30 ? z : Math.log1p(Math.exp(z)));
const norm = (x, mu, sd) => x.map((v, i) => (v - mu[i]) / sd[i]);

function checkModel(model) {
  if (!model || model.kind !== "study1.m3" || model.featureVersion !== FEATURE_VERSION) {
    throw new Error(`M3: model must be kind study1.m3 with featureVersion ${FEATURE_VERSION}`);
  }
  for (const k of ["phi", "rho", "aisles", "qMean", "qSd", "sMean", "sSd"]) if (!Array.isArray(model[k])) throw new Error(`M3: model.${k} missing`);
  if (!(model.yScale > 0) || !(model.waitScale >= 0)) throw new Error("M3: yScale and waitScale must be set");
  if (model.qMean.length !== QUERY_NAMES.length || model.sMean.length !== PEER_NAMES.length) throw new Error("M3: feature sizes differ from this code");
}

// Expected wait (seconds) for one feature row under a model.
function predictRow(model, row) {
  const H = model.phi[model.phi.length - 1].b.length;
  const pooled = new Array(H).fill(0);
  for (const s of row.set) {
    const e = mlp(model.phi, norm(s, model.sMean, model.sSd));
    for (let i = 0; i < H; i++) pooled[i] += e[i];
  }
  const onehot = model.aisles.map((id) => (id === row.aisleId ? 1 : 0));
  const z = mlp(model.rho, [...norm(row.q, model.qMean, model.qSd), ...onehot, ...pooled])[0];
  return softplus(z) * model.yScale * model.waitScale;
}

function makeLearnedPredictor(params, model) {
  checkModel(model);
  return function forObservation(view) {
    const info = levelInfo(view.level);
    if (info.scans || info.ends) throw new Error(`M3 is an L1 predictor; got level ${view.level}`);
    const index = indexPeers(view);
    return function waitAt(v) {
      return predictRow(model, featuresOf(view, index, v));
    };
  };
}

// A small model with fixed pseudo-random weights, for tests that need an M3 arm before (or without) a trained model
// (scripts/test_observation_leak.js, scripts/test_m3.js). Never used by a study run.
function syntheticModel(seed = 1, hidden = 8) {
  let s = (seed >>> 0) || 1;
  const r = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return s / 4294967296 - 0.5; };
  const layer = (nIn, nOut) => ({ W: Array.from({ length: nOut }, () => Array.from({ length: nIn }, () => r())), b: Array.from({ length: nOut }, () => r() * 0.1) });
  const aisles = [...Array.from({ length: 17 }, (_, k) => `L:${k}`), ...Array.from({ length: 10 }, (_, k) => `R:${k}`)];
  const Q = QUERY_NAMES.length, P = PEER_NAMES.length;
  return { kind: "study1.m3", featureVersion: FEATURE_VERSION, synthetic: true, aisles,
    qMean: new Array(Q).fill(0), qSd: new Array(Q).fill(1), sMean: new Array(P).fill(0), sSd: new Array(P).fill(1),
    yScale: 60, waitScale: 1, phi: [layer(P, hidden), layer(hidden, hidden)], rho: [layer(Q + aisles.length + hidden, hidden), layer(hidden, 1)] };
}

module.exports = { syntheticModel, FEATURE_VERSION, MAX_SET, STALE_SEC, QUERY_NAMES, PEER_NAMES, indexPeers, featuresOf, predictRow, checkModel, makeLearnedPredictor };
