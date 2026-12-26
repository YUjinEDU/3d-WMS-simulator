"use strict";
// node:path for the page's bundle (docs/design/screen.md, "The engine on the page"): POSIX only, the working folder is "/".
const norm = (p) => {
  const out = [];
  for (const s of p.split("/")) {
    if (s === "" || s === ".") continue;
    if (s === "..") out.pop(); else out.push(s);
  }
  return "/" + out.join("/");
};
const resolve = (...parts) => {
  let p = "";
  for (const s of parts) if (s !== undefined && s !== "") p = s.startsWith("/") ? s : p + "/" + s;
  return norm(p.startsWith("/") ? p : "/" + p);
};
const join = (...parts) => {
  const p = parts.filter((s) => s !== "").join("/");
  if (p === "") return ".";
  const n = norm(p);
  return p.startsWith("/") ? n : n.slice(1) || ".";
};
const dirname = (p) => { const n = norm(p), i = n.lastIndexOf("/"); return i <= 0 ? "/" : n.slice(0, i); };
const basename = (p, ext) => { const b = p.replace(/\/+$/, "").split("/").pop(); return ext && b.endsWith(ext) && b !== ext ? b.slice(0, -ext.length) : b; };
const extname = (p) => { const b = basename(p), i = b.lastIndexOf("."); return i <= 0 ? "" : b.slice(i); };
const isAbsolute = (p) => p.startsWith("/");
const relative = (from, to) => {
  const a = resolve(from).split("/").filter(Boolean), b = resolve(to).split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
};
const path = { resolve, join, dirname, basename, extname, isAbsolute, relative, normalize: norm, sep: "/", delimiter: ":" };
path.posix = path;
module.exports = path;
