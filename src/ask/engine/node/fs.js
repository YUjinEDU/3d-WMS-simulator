"use strict";
// node:fs for the page's bundle: files in memory only, gone when the page closes. The engine puts the warehouse data in
// /data, the visitor's file in /visitor; the lab's store keeps trials and results in /out as it does on disk. Bytes are
// Uint8Array, read back as the same object (src/ask/engine/node/zlib.js recognises a workbook's parts by it).
const path = require("./path");
const files = new Map(), dirs = new Set(["/"]);
const missing = (p, op) => Object.assign(new Error(`ENOENT: no such file or directory, ${op} '${p}'`), { code: "ENOENT" });
const utf8 = new TextEncoder(), fromUtf8 = new TextDecoder("utf-8", { ignoreBOM: true });
const encoding = (o) => (typeof o === "string" ? o : o && o.encoding) || null;
function addDirs(p) { for (let d = path.dirname(p); !dirs.has(d); d = path.dirname(d)) dirs.add(d); }

function readFileSync(p, options) {
  const full = path.resolve(String(p));
  if (!files.has(full)) throw missing(full, "open");
  const v = files.get(full), enc = encoding(options);
  if (enc) return typeof v === "string" ? v : fromUtf8.decode(v);
  if (typeof v === "string") { const b = utf8.encode(v); files.set(full, b); return b; }
  return v;
}
function writeFileSync(p, data) {
  const full = path.resolve(String(p));
  if (!dirs.has(path.dirname(full))) throw missing(full, "open");
  files.set(full, typeof data === "string" ? data : data instanceof Uint8Array ? data : new Uint8Array(data));
}
function renameSync(a, b) {
  const from = path.resolve(String(a)), to = path.resolve(String(b));
  if (!files.has(from)) throw missing(from, "rename");
  files.set(to, files.get(from));
  files.delete(from);
}
function mkdirSync(p, options) {
  const full = path.resolve(String(p));
  if (!(options && options.recursive) && !dirs.has(path.dirname(full))) throw missing(full, "mkdir");
  dirs.add(full);
  addDirs(full);
}
const existsSync = (p) => { const full = path.resolve(String(p)); return files.has(full) || dirs.has(full); };
function accessSync(p) { if (!existsSync(p)) throw missing(path.resolve(String(p)), "access"); }
function readdirSync(p) {
  const full = path.resolve(String(p)), prefix = full === "/" ? "/" : full + "/";
  if (!dirs.has(full)) throw missing(full, "scandir");
  const names = new Set();
  for (const k of [...files.keys(), ...dirs]) if (k !== full && k.startsWith(prefix)) names.add(k.slice(prefix.length).split("/")[0]);
  return [...names].sort();
}
/** For the engine: a file put in place without the lab's own write path. */
function put(p, data) { const full = path.resolve(p); addDirs(full); dirs.add(path.dirname(full)); files.set(full, data); }
/** For the engine: a visitor's file it no longer needs, let go. */
function drop(p) { files.delete(path.resolve(p)); }
module.exports = { drop, readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, accessSync, readdirSync, put, constants: { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 } };
