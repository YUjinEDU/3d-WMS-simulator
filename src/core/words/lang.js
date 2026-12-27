"use strict";
// Which language a place speaks (see index.js for the order); no tables here, so the small script that loads the language file of the page can use it.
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

module.exports = { LANGS, resolveLang, detect };
