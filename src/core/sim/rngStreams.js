// Named, independent, reproducible random streams derived from one run seed (pure, no dependencies).
//
//   const streams = createStreams(9173);
//   const u = streams.get("pick.time", "P3")();   // number in [0, 1)
//
// Isolated mode (default): each (seed, name, entity) key gets its own sfc32 generator whose 128-bit
// state is a hash of the unambiguously encoded key. Streams are not slices of one generator, so
// requesting a new name, or drawing one stream more, never moves another stream.
//
// Legacy mode ({ mode: "legacy" }): every key returns a view of ONE shared generator that reproduces
// WarehouseSim's makePrng exactly (LCG 1664525 / 1013904223, state (seed >>> 0) || 1). Call sites can
// then be switched to named streams one subsystem at a time while results stay byte-identical; per-key
// draw counts still work, which gives a per-subsystem draw audit on the legacy stream.
//
// Event-keyed draws: streams.event(name, entity, eventKey) returns a generator whose state is a hash of
// (seed, name, entity, eventKey) and nothing else. In isolated mode the values for one event therefore do
// not depend on how many draws any stream (this one included) made before it: a forked run that issues
// the same pick task to the same picker at a different moment gives it the same pick time. stockEvent()
// is the same derivation under the stock seed (phantom stock, decision D3). Legacy mode ignores the event
// key and returns the shared view, so byte-identity during conversion holds.
//
// Cloneable state: every generator's state is plain data on the instance (Uint32Array words per key, the
// legacy LCG word in an object, counts as numbers), and the methods live on the prototype. A deep clone
// of the instance (scripts/research/sim_clone.js) therefore gets its own copy of every stream. Callers
// must not keep the closures that get()/event() return beyond the current computation, because a
// closure is bound to the instance it was taken from.
//
// Tracing: createStreams(seed, { onDraw(key, value, eventKey) }) or setTraceHook(fn) for every instance
// created afterwards. Used by scripts/test_rng_isolation.js; costs one null check per draw when unset.
// setTraceHook is the one piece of module-level mutable state, deliberately: it lets a test observe the
// sim's streams without the sim exposing a hook. Production code never sets it.

const LCG_A = 1664525;
const LCG_C = 1013904223;
const TWO_32 = 4294967296;

let defaultTraceHook = null;

function setTraceHook(fn) {
  defaultTraceHook = typeof fn === "function" ? fn : null;
}

// The simulator's original single stream (the former WarehouseSim.js makePrng; the test pins the equality
// against a literal copy). Legacy-mode instances run the same LCG on a data word (legacyNext) so they clone.
function makeLegacyPrng(seed = 9173) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, LCG_A) + LCG_C) >>> 0;
    return s / TWO_32;
  };
}

// Stream key (for counts and caching): "name" or "name#entity". Names may not contain "#", so the
// first "#" always splits name from entity and ("pick", "P3") never meets ("pickP", "3"). The hash input
// is length-prefixed as well, so the generators differ even if this rule were bypassed.
function streamKey(name, entity) {
  const n = String(name);
  if (n.includes("#")) throw new Error(`rngStreams: stream name may not contain "#": ${n}`);
  if (entity === undefined || entity === null) return n;
  const e = String(entity);
  return `${n}#${e}`;
}

function encodeForHash(seed, name, entity) {
  const s = String(seed);
  const n = String(name);
  const parts = [`${s.length}:${s}`, `${n.length}:${n}`];
  if (entity !== undefined && entity !== null) {
    const e = String(entity);
    parts.push(`${e.length}:${e}`);
  }
  return parts.join("|");
}

// Event keys add a fourth, length-prefixed part. The entity part is always present here ("~" when there
// is none; a length-prefixed part never starts with "~"), so (name, -, k) never meets (name, k).
function encodeEventForHash(seed, name, entity, eventKey) {
  const s = String(seed);
  const n = String(name);
  const e = entity === undefined || entity === null ? "~" : `${String(entity).length}:${String(entity)}`;
  const k = String(eventKey);
  return [`${s.length}:${s}`, `${n.length}:${n}`, e, `${k.length}:${k}`, "event"].join("|");
}

// cyrb128: 128-bit string hash, four 32-bit words with good avalanche, enough to seed sfc32.
function cyrb128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

// sfc32 (Small Fast Counting, Doty-Humphrey, PractRand reference order: t = a + b + counter, then
// counter++): 128-bit state with a counter, so no short cycles. Outputs are pinned by golden values in
// scripts/test_rng_streams.js; changing the hash, warm-up, key encoding or this step changes every run.
// The state is a Uint32Array(4) that the step reads and writes, so it can be cloned as data.
function sfc32Step(st) {
  const a = st[0] | 0, b = st[1] | 0, c = st[2] | 0, d = st[3] | 0;
  const t = (((a + b) | 0) + d) | 0;
  st[3] = (d + 1) | 0;
  st[0] = b ^ (b >>> 9);
  st[1] = (c + (c << 3)) | 0;
  st[2] = (((c << 21) | (c >>> 11)) + t) | 0;
  return (t >>> 0) / TWO_32;
}

function makeSfc32(a, b, c, d) {
  const st = Uint32Array.of(a, b, c, d);
  return () => sfc32Step(st);
}

const WARM_UP = 12; // decorrelate the first outputs from the hash words

function isolatedState(encoded) {
  const st = Uint32Array.from(cyrb128(encoded));
  for (let i = 0; i < WARM_UP; i++) sfc32Step(st);
  return st;
}

// Raw generator for one key, independent of any streams instance (handy for derived seeds and tests).
function makeIsolatedPrng(seed, name, entity) {
  const st = isolatedState(encodeForHash(seed, name, entity));
  return () => sfc32Step(st);
}

// Counter-free generator for one event: its state depends on (seed, name, entity, eventKey) only.
function makeEventPrng(seed, name, entity, eventKey) {
  const st = isolatedState(encodeEventForHash(seed, name, entity, eventKey));
  return () => sfc32Step(st);
}

// A 32-bit seed derived from (seed, name), e.g. a stock seed for createInventory's own generator.
function deriveSeed(seed, name) {
  return cyrb128(encodeForHash(seed, name))[0] || 1;
}

function requireEventKey(name, eventKey) {
  if (eventKey === undefined || eventKey === null || eventKey === "") {
    throw new Error(`rngStreams.event: event key required for "${name}"`);
  }
}

class RngStreams {
  constructor(seed = 9173, { mode = "isolated", onDraw = null, stockSeed } = {}) {
    if (mode !== "isolated" && mode !== "legacy") throw new Error(`rngStreams: unknown mode "${mode}"`);
    this.seed = seed;
    this.stockSeed = stockSeed === undefined || stockSeed === null ? seed : stockSeed;
    this.mode = mode;
    this.trace = onDraw || defaultTraceHook; // stateless observer, shared by reference on clone
    this.legacyState = mode === "legacy" ? { s: (seed >>> 0) || 1 } : null; // the one LCG word
    this.records = new Map(); // key -> { count, state: Uint32Array(4) | null (legacy or event-only) }
  }

  record(key, name, entity) {
    let rec = this.records.get(key);
    if (!rec) {
      rec = { count: 0, state: null };
      this.records.set(key, rec);
    }
    if (!rec.state && !this.legacyState && name !== undefined) rec.state = isolatedState(encodeForHash(this.seed, name, entity));
    return rec;
  }

  legacyNext() {
    const sh = this.legacyState;
    sh.s = (Math.imul(sh.s, LCG_A) + LCG_C) >>> 0;
    return sh.s / TWO_32;
  }

  // Next value of the counter stream (name, entity).
  draw(name, entity) {
    if (name === undefined || name === null || name === "") throw new Error("rngStreams.get: stream name required");
    const key = streamKey(name, entity);
    const rec = this.record(key, name, entity);
    rec.count++;
    const v = this.legacyState ? this.legacyNext() : sfc32Step(rec.state);
    if (this.trace) this.trace(key, v);
    return v;
  }

  // A generator over the counter stream (name, entity). Validates eagerly so a bad name fails at get().
  get(name, entity) {
    if (name === undefined || name === null || name === "") throw new Error("rngStreams.get: stream name required");
    this.record(streamKey(name, entity), name, entity);
    return () => this.draw(name, entity);
  }

  // Counter-free generator for one event of (name, entity), under the run seed. See the header.
  event(name, entity, eventKey) {
    return this.keyed(this.seed, name, entity, eventKey);
  }

  // As event(), under the stock seed: draws that belong to the initial stock, not to the run.
  stockEvent(name, entity, eventKey) {
    return this.keyed(this.stockSeed, name, entity, eventKey);
  }

  keyed(seed, name, entity, eventKey) {
    if (name === undefined || name === null || name === "") throw new Error("rngStreams.get: stream name required");
    if (this.legacyState) return this.get(name, entity);
    requireEventKey(name, eventKey);
    const key = streamKey(name, entity);
    const rec = this.records.get(key) || this.record(key);
    const st = isolatedState(encodeEventForHash(seed, name, entity, eventKey));
    const trace = this.trace;
    const ev = String(eventKey);
    return () => {
      rec.count++;
      const v = sfc32Step(st);
      if (trace) trace(key, v, ev);
      return v;
    };
  }

  counts() {
    const out = {};
    for (const [key, rec] of this.records) out[key] = rec.count;
    return out;
  }

  names() {
    return [...this.records.keys()];
  }
}

function createStreams(seed = 9173, options = {}) {
  return new RngStreams(seed, options);
}

module.exports = {
  createStreams,
  RngStreams,
  makeEventPrng,
  makeLegacyPrng,
  makeIsolatedPrng,
  makeSfc32,
  deriveSeed,
  streamKey,
  setTraceHook,
};
