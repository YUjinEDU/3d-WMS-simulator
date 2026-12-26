"use strict";
// The tables of the page, as the browser build has them (webpack.config.js swaps this file for ./tables): not inside the bundle but in the language
// file of the visit, words-en.js or words-ko.js, which words.js writes into the page before the page's own scripts (docs/design/languages.md).
// A worker (comparison.js?lang=en) was not given one, so it loads its own, the same file, by its own address.
const g = typeof self !== "undefined" ? self : globalThis;
if (!g.__wmsWords && typeof importScripts === "function") importScripts(new URL("words-" + require("./lang").detect() + ".js", g.location.href).href);
module.exports = g.__wmsWords || {};
