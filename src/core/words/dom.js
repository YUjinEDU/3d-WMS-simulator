"use strict";
// The words on the page itself (what the browser holds, not what a module builds): the static text of index.html, <html lang>, the
// title, and the switch of language. The only words file that touches the DOM.
const { t, getLang, LANGS } = require("./index");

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

module.exports = { applyStatic, applyDocument, switchButton };
