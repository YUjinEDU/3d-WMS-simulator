"use strict";
// The page in both languages, in a real Chrome (CI; docs/design/languages.md).
//   ?lang=en: no Korean letter anywhere a visitor can read, except in an element that says what language it is in (the switch to "한국어").
//   ?lang=ko: no key name (monitor.tab.x) where a sentence should be.
// It reads the text of the whole page (visible or not), the title, aria-label, placeholder, alt and title attributes, after the home page, the opened
// warehouse and every tab of the monitor. What it cannot see: the textures painted on signs in the 3D scene and the text of a panel that only
// exists after a click this script does not make; scripts/test_words.js reads the source for those.
// Run: node scripts/e2e/words.js   Env: BASE_URL (default http://localhost:3001/, the simulator; the people page is its ask/), CHROME_PATH
const assert = require("node:assert/strict");
const { simulator, people, oldThreeD } = require("./addresses");
const { launch } = require("./cdp");
const { tables } = require("../../src/core/words");

const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
const KEYS = new Set(Object.keys(tables.ko));
const FIRST = new Set([...KEYS].map((k) => k.split(".")[0]));
const FILE = /\.(json|js|css|csv|md|html|png|jpg|txt|svg)$/i;

// Every piece of text a visitor can read or hear: text nodes, a few attributes, the title. Elements marked with their own lang (the switch) are left out.
const SNAPSHOT = `(() => {
  const out = [document.title], own = ":not(html)";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const p = n.parentElement;
    if (!p || p.closest("script,style,template,noscript,[lang]" + own)) continue;
    const s = n.nodeValue.trim();
    if (s) out.push(s);
  }
  for (const el of document.body.querySelectorAll("[title],[aria-label],[placeholder],[alt]")) {
    if (el.closest("[lang]" + own)) continue;
    for (const a of ["title", "aria-label", "placeholder", "alt"]) { const v = el.getAttribute(a); if (v && v.trim()) out.push(v.trim()); }
  }
  return JSON.stringify({ lang: document.documentElement.lang, texts: out });
})()`;

// words in a text that look like a key of the table
function keyNames(text) {
  const found = [];
  for (const m of text.matchAll(/[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9-]+)+/g)) {
    const w = m[0];
    if (KEYS.has(w) || (FIRST.has(w.split(".")[0]) && !FILE.test(w) && /^[a-z]+\.[a-z]/.test(w) && [...KEYS].some((k) => k.startsWith(w.split(".").slice(0, 2).join("."))))) found.push(w);
  }
  return found;
}

async function run() {
  const base = simulator("http://localhost:3001/").href; // the simulator; the people page is ask/ under it
  const errors = [];
  const b = await launch({ bundleOrigin: new URL(base).origin, windowSize: "1366,900",
    onEvent: (m) => { if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); } });
  const { send, ev, waitFor, sleep } = b;
  const problems = [];
  try {
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, mobile: false, deviceScaleFactor: 1 });
    for (const lang of ["en", "ko"]) {
      const url = new URL(base);
      url.searchParams.set("debug", "1");
      url.searchParams.set("lang", lang);
      const seen = [];
      const look = async (screen) => {
        const { lang: htmlLang, texts } = JSON.parse(await ev(SNAPSHOT));
        if (htmlLang !== lang) problems.push(`${lang} ${screen}: <html lang="${htmlLang}">`);
        seen.push(screen);
        for (const text of new Set(texts)) {
          if (lang === "en" && HANGUL.test(text)) problems.push(`en ${screen}: Korean text "${text.slice(0, 80)}"`);
          if (lang === "ko") for (const k of keyNames(text)) problems.push(`ko ${screen}: key name ${k} in "${text.slice(0, 80)}"`);
        }
      };
      await ev("try { localStorage.clear() } catch (e) {}");
      // the people page ("My orders") and the old address of the 3D page, which forwards with the query string kept
      const door = people("http://localhost:3001/");
      door.searchParams.set("lang", lang);
      const before = errors.length; // what the people page throws is ask:screen's to judge (docs/design/screen.md), not this check's
      await send("Page.navigate", { url: door.href });
      await waitFor("document.body && document.body.innerText.trim().length > 40");
      await look("people page");
      const old = oldThreeD("http://localhost:3001/");
      old.searchParams.set("lang", lang);
      await send("Page.navigate", { url: old.href });
      await waitFor("!location.pathname.endsWith('/3d/')");
      if (new URL(await ev("location.href")).searchParams.get("lang") !== lang) problems.push(`${lang}: 3d/ did not keep the query string`);
      for (const e of errors.splice(before)) console.log(`note: the people page threw (not counted here): ${String(e).split("\n")[0]}`);
      // what a visitor lands in (the welcome: the note and its two buttons, the day moving), then the list of warehouses, then one warehouse
      await send("Page.navigate", { url: url.href });
      await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
      await sleep(800);
      await look("welcome");
      const listUrl = new URL(url);
      listUrl.searchParams.set("list", "1");
      await send("Page.navigate", { url: listUrl.href });
      await waitFor("!!document.querySelector('#Depots li')");
      await look("home");
      await ev("window.q=s=>document.querySelector(s); q('#DepotSearch').value='random'; q('#DepotSearch').oninput()");
      await ev("q('#Depots li:not([hidden]) button').click()");
      await waitFor("!!window.__wms?.timeline");
      await ev("(() => { const w = __wms, t = w.timeline; q('[data-play]').click(); t.update(180); t.paused = true; t.display(); w.hoverDirty = true; })()");
      await sleep(1500);
      await look("warehouse");
      for (const tab of await ev("[...document.querySelectorAll('[data-tab]')].map(x => x.dataset.tab)")) {
        await ev(`q('[data-tab="${tab}"]')?.click()`);
        await sleep(400);
        await look("tab " + tab);
      }
      // the panels of the header and the tools, as far as they open by one click
      for (const sel of ["[data-sessions]", "[data-terminal]", "[data-mobile]"]) {
        if (await ev(`!!q(${JSON.stringify(sel)})`)) { await ev(`q(${JSON.stringify(sel)}).click()`); await sleep(500); await look("click " + sel); }
      }
      for (const pane of await ev("[...document.querySelectorAll('[data-pane-tab]')].map((x) => x.dataset.paneTab)")) { // the panes of the record and experiment window
        await ev(`q('[data-pane-tab="${pane}"]')?.click()`);
        await sleep(300);
        await look("session pane " + pane);
      }
      console.log(lang + ": " + seen.length + " screens read (" + seen.join(", ") + ")");
    }
    for (const e of errors) if (e) problems.push("exception: " + e.split("\n")[0]);
    if (problems.length) {
      console.error(problems.slice(0, 60).join("\n") + (problems.length > 60 ? `\n… and ${problems.length - 60} more` : ""));
      assert.fail(problems.length + " problems with the words of the page");
    }
    console.log("words (browser): English has no Korean letter, Korean has no key name");
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
