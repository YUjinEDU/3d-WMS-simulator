"use strict";
// node:zlib for the page's bundle: inflateRawSync only (lab/lib/xlsx.js inflate()), answered from parts unpacked beforehand.
// The browser unpacks with DecompressionStream("deflate-raw"), which is asynchronous, and the lab's decode() is not. So the
// engine calls prepare(() => decode(bytes)) first: each pass records the parts decode() asked for and could not have, unpacks
// them, and runs again until a pass asks for nothing new. Then decode() inside the lab finds every part here at once.
// A part is known by its place in the file's bytes (the same Uint8Array, src/ask/engine/node/fs.js) and the bound it was
// asked with. Past the bound it throws a RangeError, as Node's maxOutputLength does; a damaged part throws an Error.
const done = new WeakMap(); // ArrayBuffer -> Map("offset:length:max" -> { out } | { tooBig } | { error })
let wanted = null;
const keyOf = (bytes, max) => `${bytes.byteOffset}:${bytes.byteLength}:${max}`;

function inflateRawSync(bytes, options) {
  const max = options && options.maxOutputLength !== undefined ? options.maxOutputLength : Infinity, key = keyOf(bytes, max);
  const known = done.get(bytes.buffer) && done.get(bytes.buffer).get(key);
  if (known) {
    if (known.tooBig) throw Object.assign(new RangeError(`Cannot create a Buffer larger than ${max} bytes`), { code: "ERR_BUFFER_TOO_LARGE" });
    if (known.error) throw Error(known.error);
    return known.out;
  }
  if (wanted) wanted.push({ bytes, max, key });
  throw Error("this part of the workbook is not unpacked yet");
}

async function unpack({ bytes, max, key }) {
  if (typeof DecompressionStream === "undefined") throw Object.assign(new Error("this browser has no DecompressionStream"), { kind: "unsupported", missing: "DecompressionStream (to read an Excel file)" });
  let result;
  try {
    const stream = new DecompressionStream("deflate-raw"), writer = stream.writable.getWriter(), reader = stream.readable.getReader();
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const chunks = [];
    let size = 0;
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      size += value.length;
      if (size > max) { reader.cancel().catch(() => {}); result = { tooBig: true }; break; }
      chunks.push(value);
    }
    if (!result) {
      const out = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { out.set(c, at); at += c.length; }
      result = { out };
    }
  } catch (e) { result = { error: "invalid deflate data: " + (e && e.message) }; }
  if (!done.has(bytes.buffer)) done.set(bytes.buffer, new Map());
  done.get(bytes.buffer).set(key, result);
}

/** Runs read() until every part it asks for is unpacked. read() may throw; its last error is not this file's business. */
async function prepare(read) {
  for (let pass = 0; pass < 100; pass++) {
    wanted = [];
    let error = null;
    try { read(); } catch (e) { error = e; } // the lab says so again, in its own words, when it reads the file for real
    const now = wanted;
    wanted = null;
    if (!now.length && (error instanceof TypeError || error instanceof ReferenceError)) throw error; // a fault of the code, not of the file
    if (!now.length) return;
    await Promise.all(now.map(unpack));
  }
  throw Error("this workbook asks for too many parts");
}
module.exports = { inflateRawSync, prepare };
