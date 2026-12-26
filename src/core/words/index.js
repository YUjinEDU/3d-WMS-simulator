"use strict";
// The words of the page, in one place: en.js and ko.js hold one plain object each (same keys, same {placeholders}), and t() looks a key up in
// the language of the page. No dependency. The language is fixed when this file is first loaded (the switch on the page reloads it), so a
// text made at the top of a module is in the right language too.
//
//   t("monitor.picker.count", { count: 3 })     "3 pickers" / "피커 3명"   a message may be a string or { one, other } (plural of the language)
//   t("monitor.tab.orders")                      a plain text
//
// Which language: ?lang=en|ko, else the visitor's own choice (localStorage "wms-lang", set by the switch), else the first of the
// browser's languages that is Korean or English, else English. Code that has no page (Node, the lab, a worker, a context a test builds) is Korean as it always was, WMS_LANG=en for English, or what the address of the worker says (?lang=).
const tables = { en: require("./en"), ko: require("./ko") };
const LANGS = Object.freeze(["en", "ko"]);

/** The language for a given place: pure, so a test can ask it about any URL, stored choice and browser setting. */
function resolveLang({ search = "", stored = null, browser = [] } = {}) {
  const asked = (/[?&]lang=([^&#]*)/.exec(search) || [])[1]; // no URLSearchParams: a worker or a test context may not have it
  if (LANGS.includes(asked)) return asked;
  if (LANGS.includes(stored)) return stored;
  for (const l of Array.isArray(browser) ? browser : [browser]) { // the first language the browser asks for that the page has
    if (/^ko\b/i.test(String(l))) return "ko";
    if (/^en\b/i.test(String(l))) return "en";
  }
  return "en";
}

function detect() {
  const search = typeof location !== "undefined" && location ? String(location.search || "") : "";
  if (typeof document === "undefined") { // Node, a worker, a context a test builds: Korean as it always was, unless the address says otherwise (the comparison worker's does)
    const asked = resolveLang({ search, browser: [] });
    const fixed = (/[?&]lang=([^&#]*)/.exec(search) || [])[1];
    if (LANGS.includes(fixed)) return asked;
    return typeof process !== "undefined" && process.env && process.env.WMS_LANG === "en" ? "en" : "ko";
  }
  let stored = null;
  try { stored = localStorage.getItem("wms-lang"); } catch (e) { /* no storage: private window */ }
  const nav = typeof navigator !== "undefined" ? navigator : {};
  return resolveLang({ search, stored, browser: nav.languages && nav.languages.length ? nav.languages : nav.language });
}

let lang = detect();
const getLang = () => lang;
/** For tests and the worker only: a page never changes language without reloading. */
const setLang = (l) => { if (!LANGS.includes(l)) throw Error(`language ${l}`); lang = l; };

const fill = (text, values) => (values ? text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? (k === "count" && typeof values[k] === "number" ? num(values[k]) : String(values[k])) : m)) : text);
function pick(message, values) {
  if (typeof message !== "object" || message === null) return message;
  const n = values && typeof values.count === "number" ? values.count : 0;
  return message[new Intl.PluralRules(lang).select(n)] ?? message.other;
}
/** The text of `key` in the page's language; the other language if this one lacks it; the key itself if neither has it (a test finds that). */
function t(key, values) {
  const message = tables[lang][key] ?? tables[lang === "en" ? "ko" : "en"][key];
  return message === undefined ? key : fill(pick(message, values), values);
}
// Sentences the engine and the run log store in Korean (keys "stored.*", the Korean text exactly as stored): src/core/sim, recording.js and scenario.js are
// what the model hash covers, so their text may not change with the language. shown() gives such a sentence in the language of the page at the
// screen; anything else comes back unchanged. The list is in docs/glossary.md.
let reverse = null;
function buildReverse() {
  reverse = { exact: new Map(), patterns: [] };
  for (const [key, text] of Object.entries(tables.ko)) {
    if (!key.startsWith("stored.") || typeof text !== "string") continue;
    if (!/\{\w+\}/.test(text)) { reverse.exact.set(text, key); continue; }
    const names = [];
    const source = text.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, (_, n) => { names.push(n); return /^(min|max|count|n)$/.test(n) ? "(-?[\\d.,]+)" : "(.*?)"; }); // a number is a number: two placeholders side by side stay apart
    reverse.patterns.push({ key, names, re: new RegExp("^" + source + "$") });
  }
}
function shown(text) {
  if (lang === "ko" || typeof text !== "string") return text;
  if (!reverse) buildReverse();
  const key = reverse.exact.get(text);
  if (key) return t(key);
  for (const { key: k, names, re } of reverse.patterns) {
    const m = re.exec(text);
    if (m) return t(k, Object.fromEntries(names.map((n, i) => [n, shown(m[i + 1])])));
  }
  return text;
}
/** The text of `key` in Korean, whatever the language of the page is: for what the engine and the run log store (see docs/glossary.md, "Stored sentences"). */
const stored = (key) => { const m = tables.ko[key]; if (typeof m !== "string") throw Error(`stored text ${key}`); return m; };
const has = (key, l = lang) => tables[l][key] !== undefined;
/** A number as the language writes it (1,574 / 1.574 is not used: both write 1,574). */
const num = (n, options) => new Intl.NumberFormat(lang, options).format(n);

module.exports = { t, stored, shown, has, num, getLang, setLang, resolveLang, LANGS, tables };
