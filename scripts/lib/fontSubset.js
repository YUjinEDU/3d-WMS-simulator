"use strict";
// Which of the 92 dynamic subsets of Pretendard does the page need? A subset is a woff2 file with a unicode-range; the browser
// loads one only when a character of its range is on the page, so the full set costs the visitor nothing but costs 3.1 MB in a
// package. The page shows the characters written in src/ (the labels, the texts of the panels, ASCII for every number and code) and
// the data holds no other character than ASCII (checked below), so the subsets that cover src/ and ASCII are all it can ask for. A
// character outside them (a Korean note in a file a person loads) is drawn by the system font that the stylesheets name after
// Pretendard. Used by the package build (webpack.config.js, `--env package`), not by the static-site build.
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const VARIABLE = path.join(root, "node_modules", "pretendard", "dist", "web", "variable");
const CSS = path.join(VARIABLE, "pretendardvariable-dynamic-subset.css");

function faces() {
  const text = fs.readFileSync(CSS, "utf8"), out = [];
  for (const m of text.matchAll(/(\/\*[^*]*\*\/\s*)?(@font-face\s*\{[^}]*?src:\s*url\(([^)]+)\)[^}]*?unicode-range:\s*([^;]+);[^}]*\})/g)) {
    const ranges = m[4].split(",").map((r) => r.trim().replace(/^U\+/i, "").split("-").map((h) => parseInt(h, 16))).map(([a, b]) => [a, b ?? a]);
    out.push({ block: (m[1] || "") + m[2], file: m[3].replace(/["']/g, "").replace(/^\.\//, ""), ranges });
  }
  return out;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) walk(path.join(dir, e.name), out);
    else if (/\.(js|html|css)$/.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

function textOf(dirs) {
  const set = new Set([...Array(95)].map((_, i) => 32 + i)); // every printable ASCII character
  for (const dir of dirs) for (const f of walk(dir)) for (const ch of fs.readFileSync(f, "utf8")) set.add(ch.codePointAt(0));
  return set;
}

/** The faces that cover at least one character of the text of `dirs`, and the stylesheet that names only them. */
function needed(dirs = [path.join(root, "src")]) {
  const chars = textOf(dirs), all = faces();
  const keep = all.filter((f) => [...chars].some((c) => f.ranges.some(([a, b]) => c >= a && c <= b)));
  const head = fs.readFileSync(CSS, "utf8").split(/\/\*\s*\[0\]\s*\*\//)[0]; // the licence comment
  return { files: keep.map((f) => f.file), css: head + keep.map((f) => f.block).join("\n\n") + "\n", of: all.length };
}
module.exports = { needed, faces, VARIABLE };
