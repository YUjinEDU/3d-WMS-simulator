"use strict";
// The words on the page itself (what the browser holds, not what a module builds): the static text of index.html, <html lang>, the
// title, and the switch of language. The only words file that touches the DOM.
const { t, getLang, LANGS, tables } = require("./index");

const ATTRS = ["placeholder", "alt", "title", "aria-label"];

/** Sets the text and the attributes that name a key: data-t="key" (text), data-t-placeholder="key", data-t-aria-label="key", ... */
function applyStatic(root = document) {
  for (const el of root.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const attr of ATTRS) for (const el of root.querySelectorAll(`[data-t-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-t-${attr}`)));
}

/** <html lang>, the title, and every static text, in the language of the page. */
function applyDocument() {
  document.documentElement.lang = getLang();
  document.title = t("page.title");
  applyStatic();
}

/** The other language: the switch shows its own name ("한국어" on an English page, "English" on a Korean one), so a visitor who cannot read the page finds it. */
function switchButton({ confirmText } = {}) {
  const other = LANGS.find((l) => l !== getLang()), b = document.createElement("button");
  b.type = "button";
  b.className = "lang_switch";
  b.lang = other;
  b.textContent = t("lang.name." + other);
  b.setAttribute("aria-label", t("lang.switch." + other));
  b.title = t("lang.switch." + other);
  b.onclick = () => {
    if (confirmText && !confirm(confirmText)) return;
    try { localStorage.setItem("wms-lang", other); } catch (e) { /* the address below carries the choice */ }
    const url = new URL(location.href);
    url.searchParams.set("lang", other);
    location.href = url.href;
  };
  return b;
}

/**
 * The page's font for the words painted on the signs of the scene, loaded before they are painted. A canvas does not wait for a web font: what was painted before
 * it came is in the computer's own, and Korean letters in it are boxes on a computer with no Korean font (the Chrome of CI), a sign that never repaints.
 * Resolves when the font is there, or after `ms` (the signs then use what the computer has, as before), and never fails.
 */
function signFonts(ms = 4000) {
  if (typeof document === "undefined" || !document.fonts || !document.fonts.load) return Promise.resolve();
  const text = Object.keys(tables[getLang()] || {}).filter((k) => k.startsWith("sign.")).map((k) => t(k)).join(" ");
  const load = Promise.all([document.fonts.load('bold 76px "Pretendard Variable"', text), document.fonts.load('700 20px "Pretendard Variable"', text)]).catch(() => {});
  return Promise.race([load, new Promise((resolve) => setTimeout(resolve, ms))]);
}

module.exports = { applyStatic, applyDocument, switchButton, signFonts };
