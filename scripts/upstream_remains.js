#!/usr/bin/env node
"use strict";
// What of the upstream project (git tag upstream-confxsd) is still in the working tree?  Run: node scripts/upstream_remains.js
//
// 1. Every file of the tag: is the path still there, is the file byte-identical, and how many of its lines (trimmed,
//    spaces collapsed, at least 15 characters, so `}` and `return x;` do not count) are still found in the same file.
// 2. Every tracked file of the working tree, upstream path or not: how many of those lines of the upstream project it
//    holds. This finds upstream code that moved into another file.
// Prints counts only, never the lines: some upstream lines are request keys that must not be printed anywhere.
// Exit 0 when nothing that can be called a copy is left, 1 otherwise. What counts as a copy, and why (the limits were written
// before this version was run against the tree, and none of them is a number tuned to a result):
//   a. a file of the tag byte-identical to the file of the same path now: a copy by definition;
//   b. three consecutive lines (60 characters together, blanks skipped, spaces collapsed) of a tracked file that are also three
//      consecutive lines of an upstream file: two people write a single line like `module.exports = {` alone, but not the same
//      three lines in a row, so this is where copying shows. The count is of such windows, 0 is the limit;
//   c. a CSS selector + declaration pair equal to one of the upstream stylesheet, however ordinary (`body { margin: 0 }`): the owner's
//      rule is that equal text is not acceptable in an MIT repository without upstream's licence, and a stylesheet has no unit
//      smaller than this pair to compare. 0 is the limit.
// Not a limit but a report: single lines of 15+ characters found in both (idiom: `} from "three";`, `e.preventDefault();`).
// They are counted and listed by file, never printed, and judged in docs/design/upstream-inventory.md; a single line is no
// expression of anyone. package.json is exempt from (b): dependency names and versions are facts, not expression.
// What the script cannot see: renaming and reordering (a copied function with other names, a rule with another selector), and
// anything not text (images, the data). Those are answered by the history of the files, not by this comparison.
//   --list   also list the files that share lines, with counts      --tag=<tag>  another tag
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const tag = (process.argv.find((a) => a.startsWith("--tag=")) || "--tag=upstream-confxsd").slice(6);
const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 1 << 30 });
const norm = (l) => l.trim().replace(/\s+/g, " ");
const MIN = 15;
const GENERATED = /(^|\/)package-lock\.json$/;      // written by npm; compared by package name and version below
const NOT_TEXT = /\.(obj|png|jpg|jpeg|gif|woff2?|ttf|ico|pdf|zip)$/i;

const lines = (buf) => buf.toString("utf8").split(/\r?\n/).map(norm).filter((l) => l.length >= MIN);
const upstreamFiles = git("ls-tree", "-r", "--name-only", tag).toString().trim().split("\n");
const all = new Set();
const perFile = new Map();
for (const f of upstreamFiles) {
  if (GENERATED.test(f) || NOT_TEXT.test(f)) continue;
  const ls = lines(git("show", `${tag}:${f}`));
  perFile.set(f, ls);
  for (const l of ls) all.add(l);
}

let left = 0, tooMuch = 0; // tooMuch: byte-identical files
console.log(`Files of ${tag} (${upstreamFiles.length}):`);
console.log("  " + "path".padEnd(40) + "at HEAD".padEnd(10) + "identical".padEnd(11) + "lines kept");
// the working tree, not the last commit: this is what is about to be committed
const blob = (f) => git("hash-object", "--path", f, path.join(root, f)).toString().trim();
for (const f of upstreamFiles) {
  const there = fs.existsSync(path.join(root, f));
  const same = there && blob(f) === git("rev-parse", `${tag}:${f}`).toString().trim();
  let kept = "-";
  if (there && perFile.has(f)) {
    const now = new Set(lines(fs.readFileSync(path.join(root, f))));
    const up = perFile.get(f);
    const n = up.filter((l) => now.has(l)).length;
    kept = `${n} of ${up.length}`;
    left += n;
  } else if (there) kept = "(not compared line by line)";
  if (same) { left += 1; tooMuch++; }
  console.log("  " + f.padEnd(40) + (there ? "yes" : "no").padEnd(10) + (same ? "yes" : "no").padEnd(11) + kept);
}

// the lock file is written by npm from the dependencies (a different format today); it holds no code and is not compared
const lockUp = upstreamFiles.find((f) => GENERATED.test(f));
if (lockUp) console.log(`\n${lockUp}: written by npm (not code), not compared.`);

// three consecutive lines, blanks skipped, 60+ characters together (limit b)
const shingles = (buf) => {
  const ls = buf.toString("utf8").split(/\r?\n/).map(norm).filter(Boolean), out = [];
  for (let i = 0; i + 2 < ls.length; i++) { const w = ls[i] + "\n" + ls[i + 1] + "\n" + ls[i + 2]; if (w.length >= 60) out.push(w); }
  return out;
};
const upShingles = new Set();
for (const f of upstreamFiles) if (!GENERATED.test(f) && !NOT_TEXT.test(f)) for (const w of shingles(git("show", `${tag}:${f}`))) upShingles.add(w);
const windows = [];
const shared = [];
for (const f of git("ls-files").toString().trim().split("\n")) {
  if (GENERATED.test(f) || NOT_TEXT.test(f) || f.startsWith("data/") || f.startsWith("research/") || f.startsWith("scripts/golden/")) continue;
  let buf; try { buf = fs.readFileSync(path.join(root, f)); } catch (e) { continue; }
  if (buf.length > 3e6) continue;
  const n = lines(buf).filter((l) => all.has(l)).length;
  if (n) shared.push([f, n]);
  const w = shingles(buf).filter((x) => upShingles.has(x)).length;
  if (w && f !== "package.json") windows.push([f, w]);
}
shared.sort((a, b) => b[1] - a[1]);
console.log(`\nTracked files that hold ${MIN}+ character lines of upstream files: ${shared.length}` + (shared.length ? `, ${shared.reduce((s, [, n]) => s + n, 0)} lines` : ""));
if (process.argv.includes("--list") || shared.length < 40) for (const [f, n] of shared) console.log("  " + f.padEnd(60) + n);
// limit c: CSS is compared by selector + declaration pair, a rule written on one line or in another order is the same rule.
// Blind spots, known: a selector list inside parentheses (`:is(th, td)`) is split at its comma; @-rules are read only through the
// plain rules inside them; a pair with another selector but the same meaning is another pair.
const cssPairs = (text) => {
  const out = new Set();
  for (const m of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const decls = m[2].split(";").map((d) => norm(d).replace(/\s*:\s*/, ":")).filter(Boolean);
    for (const sel of m[1].split(",").map(norm).filter(Boolean)) for (const d of decls) out.add(sel + "|" + d);
  }
  return out;
};
const upCss = upstreamFiles.filter((f) => f.endsWith(".css")).map((f) => cssPairs(git("show", `${tag}:${f}`).toString()));
let cssShared = 0;
if (upCss.length) {
  const upPairs = new Set(upCss.flatMap((s) => [...s]));
  for (const f of git("ls-files", "*.css").toString().trim().split("\n").filter(Boolean)) {
    const mine = cssPairs(fs.readFileSync(path.join(root, f), "utf8"));
    const n = [...mine].filter((x) => upPairs.has(x)).length;
    cssShared += n;
    console.log(`\nCSS ${f}: ${n} of its ${mine.size} selector+declaration pairs are also in the upstream stylesheet (${upPairs.size} pairs)`);
  }
}
console.log(`\nWindows of three consecutive lines (60+ characters) also in an upstream file: ${windows.reduce((s, [, n]) => s + n, 0)} in ${windows.length} file(s)`);
for (const [f, n] of windows) console.log("  " + f.padEnd(60) + n);

const problems = [];
if (tooMuch) problems.push(`${tooMuch} upstream file(s) byte-identical (a)`);
if (windows.length) problems.push(`${windows.reduce((s, [, n]) => s + n, 0)} window(s) of three consecutive lines (b)`);
if (cssShared) problems.push(`${cssShared} CSS pair(s) (c)`);
if (problems.length) {
  console.log(`\nUpstream material remains: ${problems.join(", ")}.`);
  process.exit(1);
}
console.log(shared.length ? `\nNothing that counts as a copy remains (limits a, b, c); ${shared.reduce((s, [, n]) => s + n, 0)} single coincident line(s) in ${shared.length} file(s) are reported, not limited; see docs/design/upstream-inventory.md.` : "\nNo upstream file or line remains.");
