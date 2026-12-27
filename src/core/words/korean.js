"use strict";
// The words for the engine of the answer page (webpack.config.js, `ask` build): the same calls as index.js, in Korean only, with no English
// table, no language choice and no reverse lookup. What the engine says is what it says on the command line (Korean: no page, no WMS_LANG), and a
// trial's record holds those sentences, so the page must not make them in its own language (scripts/test_ask_engine.js compares the records,
// state digests included). index.js stays the one the 3D page and Node use; scripts/test_words.js checks that this file answers as index.js does in Korean.
const ko = require("./ko");

const getLang = () => "ko";
const num = (n, options) => new Intl.NumberFormat("ko", options).format(n);
const fill = (text, values) => (values ? text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? (k === "count" && typeof values[k] === "number" ? num(values[k]) : String(values[k])) : m)) : text);
function t(key, values) {
  const message = ko[key];
  if (message === undefined) return key;
  return fill(typeof message === "object" && message !== null ? message.other : message, values);
}
const stored = (key) => { if (!key.startsWith("stored.")) throw Error(`stored text ${key}: a stored sentence is a "stored.*" key`); const m = ko[key]; if (typeof m !== "string") throw Error(`stored text ${key}`); return m; };
const shown = (text) => text; // Korean is what is stored
const has = (key) => ko[key] !== undefined;

module.exports = { t, stored, shown, has, num, getLang };
