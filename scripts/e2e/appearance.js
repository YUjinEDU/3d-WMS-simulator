"use strict";
// What the page looks like, as files: screenshots of the list, the loading cover and the opened warehouse at two window
// sizes, and the computed style of every element (layout box included). Run against npm start; CI uploads the folder, and
// `node scripts/e2e/appearance_diff.js <before> <after>` says what differs between two runs, so a change of the
// stylesheets can be shown to leave the page as it was.   Env: BASE_URL, APPEARANCE_OUT (default scripts/e2e/out/appearance)
const fs = require("node:fs");
const path = require("node:path");
const { launch } = require("./cdp");

const out = process.env.APPEARANCE_OUT || path.join(__dirname, "out", "appearance");
const PROPS = ["display", "position", "top", "right", "bottom", "left", "z-index", "float", "width", "height", "min-width", "min-height",
  "max-width", "max-height", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom",
  "padding-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-top-color",
  "border-top-left-radius", "box-sizing", "overflow-x", "overflow-y", "opacity", "visibility", "color", "background-color", "background-image",
  "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-indent", "text-transform",
  "text-decoration-line", "white-space", "vertical-align", "cursor", "pointer-events", "user-select", "transition-duration",
  "transition-timing-function", "flex-direction", "flex-wrap", "justify-content", "align-items", "gap", "grid-template-columns", "box-shadow",
  "outline-style", "transform", "content", "list-style-type"];

// every element once, keyed by its path of tag#id.class, the pseudo-element ::after of the loading text included
const snapshot = `(() => {
  const props = ${JSON.stringify(PROPS)};
  const rows = {};
  const key = (el) => { const p = []; for (; el && el.nodeType === 1; el = el.parentElement) {
    const i = el.parentElement ? [...el.parentElement.children].indexOf(el) : 0;
    p.unshift(el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.classList.length ? "." + [...el.classList].join(".") : "") + "[" + i + "]"); } return p.join(">"); };
  for (const el of document.querySelectorAll("body, body *")) {
    if (/^(SCRIPT|STYLE|CANVAS|LINK|META)$/.test(el.tagName)) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(), row = {};
    for (const p of props) row[p] = cs.getPropertyValue(p);
    row.box = [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(",");
    rows[key(el)] = row;
  }
  return rows;
})()`;

async function run() {
  const url = new URL(process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug", "1");
  fs.mkdirSync(out, { recursive: true });
  const b = await launch({ bundleOrigin: url.origin, windowSize: "1280,800" });
  const { send, ev, waitFor, sleep } = b;
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(s.data, "base64")); };
  const styles = {};
  const keep = async (name) => { styles[name] = await ev(snapshot); };
  try {
    await size(1280, 800);
    await send("Page.navigate", { url: url.href });
    await waitFor("!!document.querySelector('#Depots li')");
    await sleep(500);
    await shot("list-1280"); await keep("list-1280");
    await size(390, 800); await sleep(300);
    await shot("list-390"); await keep("list-390");
    await size(1280, 800);
    // the loading cover, as Page.open shows it: the list gone, the scene on, the cover over the scene
    // shown the way the page shows it: by the class `closed` (before the stylesheet rewrite) or the attribute hidden (after)
    await ev("{ const c = document.getElementById('Loading'); c.hidden = false; c.classList.remove('closed'); document.getElementById('SceneDepotSelection').style.display = 'none'; document.getElementById('SceneSimulation').style.display = 'block'; }");
    await sleep(300);
    await keep("cover"); await shot("cover");
    await ev("{ const c = document.getElementById('Loading'); c.hidden = true; c.classList.add('closed'); document.getElementById('SceneSimulation').style.display = ''; document.getElementById('SceneDepotSelection').style.display = ''; }");
    // the opened warehouse, paused at a fixed moment
    await ev(`window.q=s=>document.querySelector(s);q('#DepotSearch').value='random';q('#DepotSearch').oninput()`);
    await ev("q('#Depots li:not([hidden]) button').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev("(() => { const w = __wms, t = w.timeline; q('[data-play]').click(); t.update(180); t.paused = true; t.display(); w.hoverDirty = true; })()");
    await sleep(2500);
    await shot("scene-1280"); await keep("scene-1280");
    await size(390, 800); await sleep(1500);
    await shot("scene-390"); await keep("scene-390");
    fs.writeFileSync(path.join(out, "styles.json"), JSON.stringify(styles));
    console.log("appearance:", Object.entries(styles).map(([k, v]) => k + " " + Object.keys(v).length + " elements").join(", "), "->", out);
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
