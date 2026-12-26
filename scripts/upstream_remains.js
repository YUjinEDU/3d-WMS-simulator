#!/usr/bin/env node
"use strict";
// What of the upstream project (git tag upstream-confxsd) is still in the working tree?  Run: node scripts/upstream_remains.js
//
// 1. Every file of the tag: is the path still there, is the file byte-identical, and how many of its lines (trimmed,
//    spaces collapsed, at least 15 characters, so `}` and `return x;` do not count) are still found in the same file.
// 2. Every tracked file of the working tree, upstream path or not: how many of those lines of the upstream project it
//    holds. This finds upstream code that moved into another file.
// Prints counts only, never the lines: some upstream lines are request keys that must not be printed anywhere.
// Exit 0 when nothing of the upstream project is left but coincidences, 1 otherwise. Coincidence means: no file of the tag is
// byte-identical, none keeps more than 25% of its upstream lines (package.json is exempt: dependency names and versions are
// facts, not expression), and no tracked file shares more than 20 lines with the upstream files. What is left under these limits
// is single lines of the platform's own idiom (`module.exports = {`, `} from "three";`, `e.preventDefault();`, one CSS
// declaration such as `position: absolute;`) and is listed and explained in docs/design/upstream-inventory.md.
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

let left = 0, tooMuch = 0;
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
    if (f !== "package.json" && n > 0.25 * up.length) tooMuch++;
  } else if (there) kept = "(not compared line by line)";
  if (same) { left += 1; tooMuch++; }
  console.log("  " + f.padEnd(40) + (there ? "yes" : "no").padEnd(10) + (same ? "yes" : "no").padEnd(11) + kept);
}

// the lock file is written by npm from the dependencies (a different format today); it holds no code and is not compared
const lockUp = upstreamFiles.find((f) => GENERATED.test(f));
if (lockUp) console.log(`\n${lockUp}: written by npm (not code), not compared.`);

const shared = [];
for (const f of git("ls-files").toString().trim().split("\n")) {
  if (GENERATED.test(f) || NOT_TEXT.test(f) || f.startsWith("data/") || f.startsWith("research/") || f.startsWith("scripts/golden/")) continue;
  let buf; try { buf = fs.readFileSync(path.join(root, f)); } catch (e) { continue; }
  if (buf.length > 3e6) continue;
  const n = lines(buf).filter((l) => all.has(l)).length;
  if (n) shared.push([f, n]);
}
shared.sort((a, b) => b[1] - a[1]);
console.log(`\nTracked files that hold ${MIN}+ character lines of upstream files: ${shared.length}` + (shared.length ? `, ${shared.reduce((s, [, n]) => s + n, 0)} lines` : ""));
if (process.argv.includes("--list") || shared.length < 40) for (const [f, n] of shared) console.log("  " + f.padEnd(60) + n);
// CSS is compared a second way: a rule written on one line or in another order is the same rule. selector + declaration pairs.
// Informational (not part of the exit code): the line count above cannot see these.
const cssPairs = (text) => {
  const out = new Set();
  for (const m of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const decls = m[2].split(";").map((d) => norm(d).replace(/\s*:\s*/, ":")).filter(Boolean);
    for (const sel of m[1].split(",").map(norm).filter(Boolean)) for (const d of decls) out.add(sel + "|" + d);
  }
  return out;
};
const upCss = upstreamFiles.filter((f) => f.endsWith(".css")).map((f) => cssPairs(git("show", `${tag}:${f}`).toString()));
if (upCss.length) {
  const upPairs = new Set(upCss.flatMap((s) => [...s]));
  for (const f of git("ls-files", "*.css").toString().trim().split("\n").filter(Boolean)) {
    const mine = cssPairs(fs.readFileSync(path.join(root, f), "utf8"));
    const n = [...mine].filter((x) => upPairs.has(x)).length;
    console.log(`\nCSS ${f}: ${n} of its ${mine.size} selector+declaration pairs are also in the upstream stylesheet (${upPairs.size} pairs)`);
  }
}

const heavy = shared.filter(([, n]) => n > 20).length + tooMuch;
console.log(heavy ? `\nUpstream material remains (${heavy} file(s) over the limits).` : left || shared.length ? `\nNothing of the upstream project remains but ${shared.reduce((s, [, n]) => s + n, 0)} coincident line(s) in ${shared.length} file(s); see docs/design/upstream-inventory.md.` : "\nNo upstream file or line remains.");
process.exit(heavy ? 1 : 0);
