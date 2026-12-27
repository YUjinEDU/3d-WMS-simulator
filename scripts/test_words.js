#!/usr/bin/env node
"use strict";
// The words of the page (src/core/words): both languages have the same keys and the same {placeholders}; English has no Korean
// letter; no Korean string literal is left in src/ outside ko.js (comments may stay) except in the files the model hash covers (src/core/sim,
// recording.js, scenario.js: their text may not change with the language, or every saved run would stop opening), whose sentences are all
// listed as "stored.*" keys and given in the language of the page at the screen (words.shown); the static text of index.html says what en.js says;
// every t("key") in src/ names a key that exists; which language a visitor gets.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const acorn = require("acorn");
const { shadowedCalls } = require("./lib/shadowedWords");

const root = path.join(__dirname, "..");
const { tables, resolveLang, setLang, t, has } = require("../src/core/words");
const { en, ko } = tables;
const KOREAN = /[\uac00-\ud7a3]/;
const placeholders = (v) => [...new Set([...(typeof v === "string" ? v : Object.values(v).join(" ")).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(",");
const texts = (v) => (typeof v === "string" ? [v] : Object.values(v));
let checks = 0;
const ok = (name) => { checks++; console.log("ok   " + name); };

// 1. the two tables
{
  const a = Object.keys(en).sort(), b = Object.keys(ko).sort();
  assert.deepEqual(a.filter((k) => !(k in ko)), [], "keys in en.js and not in ko.js");
  assert.deepEqual(b.filter((k) => !(k in en)), [], "keys in ko.js and not in en.js");
  const bad = a.filter((k) => placeholders(en[k]) !== placeholders(ko[k]));
  assert.deepEqual(bad, [], "different placeholders: " + bad.map((k) => `${k}: ${placeholders(en[k])} / ${placeholders(ko[k])}`).join("; "));
  const plural = a.filter((k) => typeof en[k] === "object" && !(typeof en[k].one === "string" && typeof en[k].other === "string"));
  assert.deepEqual(plural, [], "a plural needs one and other");
  // the name of a language is written in that language (the switch carries lang="ko"), so the one place a Korean letter may stand in English
  const korean = a.filter((k) => !k.startsWith("lang.name.") && texts(en[k]).some((x) => KOREAN.test(x)));
  assert.deepEqual(korean, [], "Korean letters in English text");
  const empty = a.filter((k) => texts(en[k]).concat(texts(ko[k])).some((x) => !x.trim()));
  assert.deepEqual(empty, [], "empty texts");
  ok(`${a.length} keys, same in both languages, same placeholders, no Korean in English`);
}

// 2. no Korean string literal outside ko.js; every t("key") has its key
const sources = [];
const model = new Set(require("./model_version").modelFiles().map((f) => path.relative(root, f).replace(/\\/g, "/")).filter((f) => f.startsWith("src/")));
(function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".js")) sources.push(p); } })(path.join(root, "src"));
{
  const found = [], unknown = [], pieces = [], wrong = [], hidden = [];
  const visit = (n, file) => {
    if (n.type === "Literal" && typeof n.value === "string" && KOREAN.test(n.value)) { found.push(`${file}:${n.loc.start.line}`); pieces.push([file, n.loc.start.line, n.value]); }
    if (n.type === "TemplateElement" && KOREAN.test(n.value.cooked)) { found.push(`${file}:${n.loc.start.line}`); pieces.push([file, n.loc.start.line, n.value.cooked]); }
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "t" && n.arguments[0]?.type === "Literal" && !has(n.arguments[0].value, "en")) unknown.push(`${file}:${n.loc.start.line} ${n.arguments[0].value}`);
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "t" && n.arguments[0]?.type === "Literal" && has(n.arguments[0].value, "en")) {
      // a call gives every {placeholder} of its message (and a plural message gets a count)
      const key = n.arguments[0].value, text = (m) => (typeof m === "string" ? m : Object.values(m).join(" "));
      const need = [...new Set([...text(tables.en[key]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))];
      const arg = n.arguments[1];
      if (!arg ? need.length : arg.type === "ObjectExpression" && !arg.properties.some((p) => p.type !== "Property")) {
        const given = (arg?.properties || []).map((p) => p.key.name ?? p.key.value);
        const lacking = need.filter((k) => !given.includes(k)), extra = given.filter((k) => !need.includes(k));
        if (lacking.length || extra.length) wrong.push(`${file}:${n.loc.start.line} ${key} lacks [${lacking}] extra [${extra}]`);
      }
    }
    for (const k in n) { const v = n[k]; if (v && typeof v === "object") { if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && visit(x, file)); else if (typeof v.type === "string") visit(v, file); } }
  };
  for (const f of sources) {
    const rel = path.relative(root, f).replace(/\\/g, "/");
    if (rel === "src/core/words/ko.js" || rel === "src/core/words/en.js" || /^src\/ask\/(race\.|room\.|times\.|take\.|watch\.)?words\.(en|ko)\.js$/.test(rel)) continue; // the Korean tables of this page and of the answer page (src/ask/, its own words; its test is test_ask_page.js); // en.js is checked above (only the name of a language is Korean there)
    const src = fs.readFileSync(f, "utf8");
    let ast;
    try { ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true }); } catch { ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "script", locations: true }); }
    for (const name of ["t", "shown", "num", "getLang", "stored"]) { // a file that has a word function: no variable of its own with that name may stand between it and a call
      const has = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"[^"]*words"|const\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*=\\s*require\\("[^"]*words"\\)`);
      if (has.test(src)) for (const h of shadowedCalls(ast, name)) hidden.push(`${rel}:${h.line} ${h.why}`);
    }
    if (model.has(rel)) { const before = found.length; visit(ast, rel); found.length = before; continue; } // the model keeps its sentences (see the header)
    visit(ast, rel);
    // The answer page's one sentence for words that did not load (page.js NO_WORDS): said in both languages, since neither table is there.
    if (rel === "src/ask/page.js") { const line = src.split("\n").findIndex((l) => /const NO_WORDS = /.test(l)) + 1; for (let i = found.length - 1; i >= 0; i--) if (found[i] === `${rel}:${line}`) found.splice(i, 1); }
  }
  assert.deepEqual(found, [], "Korean string literals outside ko.js:\n  " + found.join("\n  "));
  // every Korean piece of text in a model file is part of a "stored.*" sentence, so words.shown() can give it in the other language
  const storedKo = Object.keys(tables.ko).filter((k) => k.startsWith("stored.")).map((k) => tables.ko[k]).filter((x) => typeof x === "string");
  const unlisted = pieces.filter(([file, , text]) => model.has(file) && !storedKo.some((x) => x.includes(text.trim()))).map(([file, line, text]) => `${file}:${line} ${text}`);
  assert.deepEqual(unlisted, [], "Korean text in a model file that no stored.* key holds (add it, docs/glossary.md):\n  " + unlisted.join("\n  "));
  assert.deepEqual(unknown, [], "t() with a key that is not in en.js:\n  " + unknown.join("\n  "));
  assert.deepEqual(hidden, [], "t() that does not reach the words (a variable called t, or no import):\n  " + hidden.join("\n  "));
  assert.deepEqual(wrong, [], "t() whose values do not match the {placeholders} of its message:\n  " + wrong.join("\n  "));
  ok(`${sources.length} source files: no Korean string literal outside ko.js (the engine excepted), every t("key") exists`);
}

// 3. index.html says in English what en.js says
{
  const html = fs.readFileSync(path.join(root, "src/static/index.html"), "utf8");
  assert.match(html, /<html lang="en">/);
  const bad = [];
  for (const m of html.matchAll(/<(\w+)([^>]*?)\bdata-t="([^"]+)"[^>]*>([^<]*)</g)) if (!(m[3] in en) || m[4].trim() !== en[m[3]]) bad.push(m[3]);
  for (const m of html.matchAll(/(\w[\w-]*)="([^"]*)"[^>]*?\bdata-t-\1="([^"]+)"/g)) if (!(m[3] in en) || m[2] !== en[m[3]]) bad.push(m[3]);
  for (const m of html.matchAll(/\bdata-t-([\w-]+)="([^"]+)"/g)) if (!(m[2] in en)) bad.push(m[2]);
  assert.deepEqual(bad, [], "index.html and en.js differ");
  assert.ok(!KOREAN.test(html), "Korean letters in index.html");
  ok("index.html: English text equals en.js, no Korean letter");
}

// 4. which language
{
  const ask = (o) => resolveLang(o);
  assert.equal(ask({}), "en");
  assert.equal(ask({ browser: ["ko-KR", "en"] }), "ko");
  assert.equal(ask({ browser: "ko" }), "ko");
  assert.equal(ask({ browser: ["en-US", "ko"] }), "en", "the first language that the page has");
  assert.equal(ask({ browser: ["fr-FR", "ko-KR"] }), "ko");
  assert.equal(ask({ browser: ["fr-FR"] }), "en");
  assert.equal(ask({ search: "?lang=ko", stored: "en", browser: ["en"] }), "ko", "the address wins over the stored choice");
  assert.equal(ask({ search: "?lang=ko&x=1", browser: ["en"] }), "ko");
  assert.equal(ask({ search: "?lang=fr", stored: "ko", browser: ["en"] }), "ko", "an unknown ?lang is ignored");
  assert.equal(ask({ stored: "en", browser: ["ko"] }), "en", "the visitor's own choice wins over the browser");
  assert.equal(ask({ stored: "xx", browser: ["ko"] }), "ko");
  ok("which language: address, stored choice, browser, English");
}

// 5. t(): plurals, placeholders, a missing key
{
  const keep = tables.en["test.n"], keepKo = tables.ko["test.n"];
  tables.en["test.n"] = { one: "{count} picker", other: "{count} pickers" };
  tables.ko["test.n"] = "피커 {count}명";
  try {
    setLang("en");
    assert.equal(t("test.n", { count: 1 }), "1 picker");
    assert.equal(t("test.n", { count: 3 }), "3 pickers");
    assert.equal(t("test.n", { count: 0 }), "0 pickers");
    setLang("ko");
    assert.equal(t("test.n", { count: 1 }), "피커 1명");
    assert.equal(t("test.n", { count: 3 }), "피커 3명");
    assert.equal(t("test.missing"), "test.missing", "a key that does not exist comes back as itself");
    assert.equal(t("test.n"), "피커 {count}명", "a placeholder without a value stays visible");
  } finally { delete tables.en["test.n"]; delete tables.ko["test.n"]; setLang("ko"); void keep; void keepKo; }
  ok("t(): plural of each language, placeholders, a missing key is visible");
}
// 6. the Korean-only file the engine of the answer page is built with (webpack.config.js) answers as the words do in Korean, for every key
{
  const k = require("../src/core/words/korean");
  setLang("ko");
  const values = { count: 1234, n: 2, min: 3, max: 4, a: "x", b: "y", name: "z", picker: "P1", order: "O-1" };
  const different = Object.keys(ko).filter((key) => k.t(key, values) !== t(key, values) || k.t(key) !== t(key));
  assert.deepEqual(different, [], "korean.js and index.js differ in Korean for: " + different.slice(0, 5).join(", "));
  assert.equal(k.t("no.such.key"), "no.such.key");
  for (const key of Object.keys(ko).filter((x) => x.startsWith("stored."))) assert.equal(k.stored(key), require("../src/core/words").stored(key));
  assert.equal(k.num(1234567.5), require("../src/core/words").num(1234567.5));
  assert.equal(k.getLang(), "ko");
  ok("korean.js (the engine's words) equals index.js in Korean for all " + Object.keys(ko).length + " keys");
}
// 7. the labels of the model's parameters (sim/parameters.js, which stays English and untouched) have their words, keyed by parameter name; the English is the model's label
{
  const { PARAMETER_SPECS } = require("../src/core/sim/parameters");
  const missing = PARAMETER_SPECS.filter((s) => !(("param." + s.key) in en) || !(("param." + s.key) in ko)).map((s) => s.key);
  assert.deepEqual(missing, [], "parameters without param.* words: " + missing.join(", "));
  const differ = PARAMETER_SPECS.filter((s) => en["param." + s.key] !== s.label).map((s) => s.key);
  assert.deepEqual(differ, [], "param.* English differs from the label in parameters.js: " + differ.join(", "));
  const extra = Object.keys(en).filter((k) => k.startsWith("param.") && !PARAMETER_SPECS.some((s) => "param." + s.key === k));
  assert.deepEqual(extra, [], "param.* words for no parameter: " + extra.join(", "));
  ok(`${PARAMETER_SPECS.length} parameter labels in both languages`);
}
console.log(`words: all passed (${checks} checks)`);
