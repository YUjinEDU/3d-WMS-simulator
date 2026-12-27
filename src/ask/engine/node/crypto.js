"use strict";
// node:crypto for the page's bundle: createHash("sha256") only, synchronous like Node's (the lab names trials and inputs by
// it, spec.js sha(); sim_clone.js digests the simulator's state). Strings are hashed as UTF-8, a lone surrogate as U+FFFD,
// as Node does. Checked against node:crypto by scripts/test_ask_engine.js.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const utf8 = new TextEncoder();

function sha256() {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64), block = new Uint8Array(64);
  let filled = 0, total = 0, done = false;
  function compress(b, at) {
    for (let i = 0; i < 16; i++) w[i] = (b[at + 4 * i] << 24) | (b[at + 4 * i + 1] << 16) | (b[at + 4 * i + 2] << 8) | b[at + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], c = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3), s1 = ((c >>> 17) | (c << 15)) ^ ((c >>> 19) | (c << 13)) ^ (c >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7)), ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10)), maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const hash = {
    update(data) {
      if (done) throw Error("Digest already called");
      const b = typeof data === "string" ? utf8.encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength);
      let i = 0;
      total += b.length;
      if (filled) {
        const n = Math.min(64 - filled, b.length);
        block.set(b.subarray(0, n), filled);
        filled += n; i = n;
        if (filled === 64) { compress(block, 0); filled = 0; }
      }
      for (; i + 64 <= b.length; i += 64) compress(b, i);
      if (i < b.length) { block.set(b.subarray(i), 0); filled = b.length - i; }
      return hash;
    },
    digest(enc) {
      if (done) throw Error("Digest already called");
      done = true;
      const bits = total * 8;
      block[filled++] = 0x80;
      if (filled > 56) { block.fill(0, filled); compress(block, 0); filled = 0; }
      block.fill(0, filled, 56);
      const hi = Math.floor(bits / 2 ** 32), lo = bits >>> 0;
      block[56] = hi >>> 24; block[57] = hi >>> 16; block[58] = hi >>> 8; block[59] = hi;
      block[60] = lo >>> 24; block[61] = lo >>> 16; block[62] = lo >>> 8; block[63] = lo;
      compress(block, 0);
      const out = new Uint8Array(32);
      for (let i = 0; i < 8; i++) { out[4 * i] = h[i] >>> 24; out[4 * i + 1] = h[i] >>> 16; out[4 * i + 2] = h[i] >>> 8; out[4 * i + 3] = h[i]; }
      if (enc === "hex") return Array.from(out, (x) => x.toString(16).padStart(2, "0")).join("");
      if (enc === undefined) return out;
      throw Error(`digest("${enc}") is not available on the page; use "hex"`);
    },
  };
  return hash;
}
function createHash(name) {
  if (String(name).toLowerCase() !== "sha256") throw Error(`hash ${name} is not available on the page; only sha256`);
  return sha256();
}
module.exports = { createHash };
