#!/usr/bin/env node
// Documentation link check. Scans README.md, README.ko.md and every *.md under docs/ for
//   1. Markdown links  [text](relative/path.md#anchor)   (resolved against the file's own folder),
//   2. backticked repository paths  `docs/...`           (resolved against the repository root),
//   3. backticked document names    `name.md`, `../x/y.md` (resolved against the file's folder, then docs/, then the root).
// Exits 1 and lists every target that does not exist. Run: node scripts/check_doc_links.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

const files = [path.join(ROOT, 'README.md'), path.join(ROOT, 'README.ko.md'), ...walk(DOCS, [])].filter(f => fs.existsSync(f));
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');
const exists = p => fs.existsSync(p);

// Strip line suffixes (:12, :12-14), anchors, trailing punctuation.
function clean(t) {
  return t.replace(/#.*$/, '').replace(/:\d+(?:[-–]\d+)?$/, '').replace(/[.,;)]+$/, '');
}
const skip = t => /[<>*{}$|\s]|^https?:|^mailto:|^#/.test(t) || t === '';

const errors = [];
let checked = 0;

for (const file of files) {
  const dir = path.dirname(file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) return;
    const fail = (kind, target) => errors.push(`${rel(file)}:${i + 1}  ${kind}  ${target}`);

    for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      const t = m[1];
      if (skip(t)) continue;
      checked++;
      const c = clean(t);
      if (c && !exists(path.resolve(dir, c))) fail('link', t);
    }

    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const raw = m[1];
      if (skip(raw)) continue;
      const c = clean(raw);
      if (/^docs\//.test(c)) {
        checked++;
        if (!exists(path.join(ROOT, c))) fail('path', raw);
      } else if (/^(\.\.\/)*[\w./-]+\.md$/.test(c) && /\.md$/.test(c)) {
        checked++;
        const ok = [path.resolve(dir, c), path.join(DOCS, c), path.join(ROOT, c)].some(exists);
        if (!ok) fail('name', raw);
      } else if (/^\.\.\//.test(c)) {
        checked++;
        if (!exists(path.resolve(dir, c))) fail('path', raw);
      }
    }
  });
}

if (errors.length) {
  console.error(`doc link check: ${errors.length} broken reference(s) in ${files.length} files`);
  for (const e of errors) console.error('  ' + e);
  process.exit(1);
}
console.log(`doc link check: ok (${checked} references in ${files.length} files)`);
