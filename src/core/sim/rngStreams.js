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
// Tracing: createStreams(seed, { onDraw(key, value) }) or setTraceHook(fn) for every instance created
// afterwards. Used by scripts/test_rng_isolation.js; costs one null check per draw when unset.
// setTraceHook is the one piece of module-level mutable state, deliberately: it lets a test observe the
// sim's streams without the sim exposing a hook. Production code never sets it.

const LCG_A = 1664525;
const LCG_C = 1013904223;
const TWO_32 = 4294967296;

let defaultTraceHook = null;

function setTraceHook(fn) {
  defaultTraceHook = typeof fn === "function" ? fn : null;
}

// The simulator's original single stream (copy of WarehouseSim.js makePrng; the test pins the equality).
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
function makeSfc32(a, b, c, d) {
  return () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / TWO_32;
  };
}

// Raw generator for one key, independent of any streams instance (handy for derived seeds and tests).
function makeIsolatedPrng(seed, name, entity) {
  const [a, b, c, d] = cyrb128(encodeForHash(seed, name, entity));
  const next = makeSfc32(a, b, c, d);
  for (let i = 0; i < 12; i++) next(); // warm-up: decorrelate the first outputs from the hash words
  return next;
}

// A 32-bit seed derived from (seed, name), e.g. a stock seed for createInventory's own generator.
function deriveSeed(seed, name) {
  return cyrb128(encodeForHash(seed, name))[0] || 1;
}

function createStreams(seed = 9173, { mode = "isolated", onDraw = null } = {}) {
  if (mode !== "isolated" && mode !== "legacy") throw new Error(`rngStreams: unknown mode "${mode}"`);
  const trace = onDraw || defaultTraceHook;
  const shared = mode === "legacy" ? makeLegacyPrng(seed) : null;
  const streams = new Map(); // key -> { next, count }

  function get(name, entity) {
    if (name === undefined || name === null || name === "") throw new Error("rngStreams.get: stream name required");
    const key = streamKey(name, entity);
    let rec = streams.get(key);
    if (!rec) {
      const source = shared || makeIsolatedPrng(seed, name, entity);
      rec = { count: 0, next: null };
      rec.next = trace
        ? () => { rec.count++; const v = source(); trace(key, v); return v; }
        : () => { rec.count++; return source(); };
      streams.set(key, rec);
    }
    return rec.next;
  }

  function counts() {
    const out = {};
    for (const [key, rec] of streams) out[key] = rec.count;
    return out;
  }

  return {
    seed,
    mode,
    get,
    counts,
    names: () => [...streams.keys()],
  };
}

module.exports = {
  createStreams,
  makeLegacyPrng,
  makeIsolatedPrng,
  makeSfc32,
  deriveSeed,
  streamKey,
  setTraceHook,
};
