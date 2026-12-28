"use strict";
// What the page looks like, as files: screenshots of the list, the loading cover and the opened warehouse at two window
// sizes, and the computed style of every element (layout box included). Run against npm start; CI uploads the folder, and
// `node scripts/e2e/appearance_diff.js <before> <after>` says what differs between two runs, so a change of the
// stylesheets can be shown to leave the page as it was.   Env: BASE_URL, APPEARANCE_OUT (default scripts/e2e/out/appearance)
const fs = require("node:fs");
const { simulator } = require("./addresses");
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

// Text that does not fit its box: an element that hides what overflows it (or cuts it with an ellipsis) and holds more text than it shows, or text
// that runs outside the window. English words are longer than Korean ones, so the page is shot in both languages at two widths (docs/design/languages.md).
const CLIPPED = `(() => {
  const rows = [], seen = new Set();
  const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.classList.length ? "." + [...el.classList].join(".") : "");
  for (const el of document.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|CANVAS|SVG|PATH)$/i.test(el.tagName) || !el.offsetParent) continue;
    const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!direct) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const hidden = /hidden|clip|auto|scroll/.test(cs.overflowX);
    const cut = el.scrollWidth > el.clientWidth + 1 && (hidden || cs.textOverflow === "ellipsis") && cs.display !== "inline";
    // what lies inside a scrolling box (a table, the row of camera buttons) is reached by scrolling it: only the box itself has to fit the window
    const scrolls = (() => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (/auto|scroll/.test(o) && p.scrollWidth > p.clientWidth + 1) return true; } return false; })();
    const out = !scrolls && (r.right > innerWidth + 1 || r.left < -1);
    // a cell of a table of the sheets is cut by design (an ellipsis, 300 px at most): the whole text is in the detail line under the table when its row is chosen
    if (cut && !out && /^(td|th)$/.test(el.tagName.toLowerCase()) && cs.textOverflow === "ellipsis" && el.closest(".wm_rows,.wm_lines")) continue;
    if (!cut && !out) continue;
    const text = el.textContent.trim().replace(/\\s+/g, " ").slice(0, 60), k = name(el) + "|" + text;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push({ kind: out ? "outside the window" : "cut", el: name(el), text, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, right: Math.round(r.right) });
  }
  return JSON.stringify(rows);
})()`;

// What the first pass above does not reach: the panels in use (role views, the manual pick and its replay, the comparison, repeat and disruption
// windows) and the signs painted on textures in the 3D scene, in the same two languages and widths. Each picture is its own try: a window that
// does not open is written to failed.json and the others are still taken. Opened from a fresh page each time, so one cannot leave the next in a state.
async function inUse(b, url, tag, width, shot, clipped, failed) {
  const { send, ev, waitFor, sleep } = b;
  const fresh = async (play) => {
    await ev("try { localStorage.clear() } catch (e) {}");
    await send("Page.navigate", { url: url.href });
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("window.q=s=>document.querySelector(s);q('#DepotSearch').value='random';q('#DepotSearch').oninput()");
    await ev("q('#Depots li:not([hidden]) button').click()");
    await waitFor("!!window.__wms?.timeline");
    if (play) await ev("(() => { const w = __wms, t = w.timeline; t.setPickerCount(6); q('[data-play]').click(); t.update(900); t.paused = true; t.display(); w.hoverDirty = true; })()");
    await sleep(1200);
  };
  const part = async (name, fn) => {
    try { await fn(); } catch (e) { failed.push({ tag, name, error: String((e && e.message) || e).slice(0, 300) }); console.log("appearance:", tag, name, "did not open:", String((e && e.message) || e).slice(0, 120)); }
  };
  const take = async (name) => { await sleep(500); await shot(name); await clipped(name); };
  await part("roles", async () => {
    await fresh(true);
    await ev("window.role=(r)=>{q('[data-role]').value=r;q('[data-role]').onchange();}");
    for (const role of ["picker", "operator", "supervisor"]) {
      await ev(`role(${JSON.stringify(role)})`);
      await sleep(600);
      await take("role-" + role);
      const tabs = await ev("[...document.querySelectorAll('[data-role-tab]')].map((x) => x.dataset.roleTab)");
      if (tabs.length > 1) { await ev(`q('[data-role-tab=${JSON.stringify(tabs[tabs.length - 1])}]').click()`); await take("role-" + role + "-last"); }
    }
  });
  await part("picking", async () => {
    await fresh(false);
    await ev("(() => { const f = document.querySelector('.fw_tools form'); f.querySelector('input').value = 'H-10-13'; f.requestSubmit(); })()");
    await sleep(2000);
    await ev("q('[data-pick]').click()");
    await take("pick-armed");
    await ev("(() => { const w = __wms, loc = w.locs.find((l) => l.id === 'H-10-13'); w.timeline.manual({ loc, slot: loc.cartons[0] }); })()");
    await sleep(1500);
    await take("picking");
    await ev("q('[data-replay]').click()");
    await sleep(1500);
    await take("picking-replay");
  });
  await part("compare", async () => {
    await fresh(true);
    await ev("q('[data-sessions]').click()");
    await sleep(500);
    await ev("q('.wh_session [data-compare]').click()");
    await waitFor("!!document.querySelector('.wm_compare [data-calc]')");
    await take("compare-form");
    if (width < 1000) return;
    await ev("q('.wm_compare [data-calc]').click()");
    await waitFor("!document.querySelector('.wm_compare [data-output]').hidden", 150000);
    await take("compare-result");
  });
  await part("repeat", async () => {
    await fresh(true);
    await ev("q('[data-sessions]').click()");
    await sleep(500);
    await ev("q('.wh_session [data-repeat]').click()");
    await sleep(800);
    await take("repeat-form");
  });
  await part("disruptions", async () => {
    await fresh(true);
    await ev("q('[data-disruptions]').click()");
    await waitFor("!!document.querySelector('.wm_disrupt [data-kind]')");
    await take("disrupt-form");
    await ev("(() => { const set = (s, v) => { const e = q('.wm_disrupt ' + s); e.value = v; e.onchange && e.onchange(); }; set('[data-kind]', 'aisle'); const o = q('.wm_disrupt [data-target]').options; if (o.length) set('[data-target]', o[0].value); set('[data-after]', 1); set('[data-length]', 5); q('.wm_disrupt [data-apply]').click(); })()");
    await sleep(600);
    await take("disrupt-applied");
  });
  await part("signs", async () => {
    await fresh(false);
    // every picture painted on a canvas texture of the scene, as the canvas holds it, and the camera in front of the largest few
    const found = JSON.parse(await ev(`(() => {
      const w = __wms, V = w.camera.position.constructor, canvases = new Map(), meshes = [];
      w.scene.traverse((m) => {
        const mats = m.isMesh ? [].concat(m.material) : [];
        for (const mat of mats) { const map = mat && mat.map; if (!map || !map.isCanvasTexture || !map.image) continue;
          if (!canvases.has(map.image)) canvases.set(map.image, canvases.size);
          m.geometry.computeBoundingBox(); m.updateWorldMatrix(true, false);
          const box = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld), size = box.getSize(new V()), at = box.getCenter(new V());
          meshes.push({ m, size, at, wide: map.image.width / map.image.height, canvas: canvases.get(map.image) }); }
      });
      // a sign is wide and of a size a person reads: not the ground, not the whole facade; the five largest of those, apart from each other, seen from the side the overview camera is on
      const eye = w.camera.position.clone(), chosen = [], tan = Math.tan(w.camera.fov * Math.PI / 360);
      for (const c of meshes.filter((x) => x.wide >= 1.8 && Math.max(x.size.x, x.size.z) > 1.5 && Math.max(x.size.x, x.size.z) < 40 && x.size.y < 20).sort((a, b) => Math.max(b.size.x, b.size.z) - Math.max(a.size.x, a.size.z))) {
        if (!chosen.every((o) => Math.hypot(o.x - c.at.x, o.z - c.at.z) > 6)) continue;
        let n = c.m.getWorldDirection(new V()); n.y = 0; n.normalize();
        if (n.dot(eye.clone().sub(c.at)) < 0) n.negate();
        const width = Math.max(c.size.x, c.size.z), d = Math.max((c.size.y / 2) / tan, (width / 2) / (tan * w.camera.aspect)) * 1.3 + 1.5;
        chosen.push({ x: c.at.x, y: c.at.y, z: c.at.z, d, n, size: width });
        if (chosen.length >= 5) break;
      }
      window.__signs = chosen;
      // every picture painted on a canvas, on one sheet (grey behind, so a transparent sign shows), 5 across
      const list = [...canvases.keys()], cell = 330, sheet = document.createElement("canvas"), g = sheet.getContext("2d");
      sheet.width = 5 * cell; sheet.height = Math.ceil(list.length / 5) * cell;
      g.fillStyle = "#777"; g.fillRect(0, 0, sheet.width, sheet.height);
      list.forEach((c, i) => { const k = Math.min((cell - 10) / c.width, (cell - 24) / c.height), x = (i % 5) * cell + 5, y = Math.floor(i / 5) * cell + 20; g.drawImage(c, x, y, c.width * k, c.height * k); g.fillStyle = "#fff"; g.font = "13px sans-serif"; g.fillText(i + " " + c.width + "x" + c.height, x, y - 6); });
      return JSON.stringify({ images: [sheet.toDataURL("image/png")], places: chosen.map((c) => ({ x: c.x, y: c.y, z: c.z, size: c.size })) });
    })()`));
    const dir = path.join(out, "words");
    found.images.forEach((d) => fs.writeFileSync(path.join(dir, tag + "-sign-textures.png"), Buffer.from(d.split(",")[1], "base64")));
    for (let i = 0; i < found.places.length; i++) {
      await ev(`(() => { const w = __wms, c = window.__signs[${i}], V = w.camera.position.constructor, d = c.d;
        const target = new V(c.x, c.y, c.z), pos = target.clone().add(c.n.clone().multiplyScalar(d)); pos.y = Math.max(1.6, c.y);
        w.nav.goTo(pos, target); w.hoverDirty = true; })()`);
      await sleep(900);
      await take("sign-" + i);
    }
    if (!found.places.length) failed.push({ tag, name: "signs", error: "no canvas texture in the scene" });
  });
}

async function words(b, base) {
  const { send, ev, waitFor, sleep } = b;
  const dir = path.join(out, "words");
  fs.mkdirSync(dir, { recursive: true });
  const report = {}, failed = [];
  for (const lang of ["en", "ko"]) {
    const url = new URL(base);
    url.searchParams.set("debug", "1");
    url.searchParams.set("list", "1"); // the passes below start in the list of warehouses; the welcome is shot first, without it
    url.searchParams.set("lang", lang);
    for (const width of [1440, 390]) {
      const height = width === 1440 ? 900 : 844, tag = lang + "-" + width;
      await send("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
      const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(dir, tag + "-" + name + ".png"), Buffer.from(s.data, "base64")); };
      const clipped = async (name) => { const rows = JSON.parse(await ev(CLIPPED)); if (rows.length) (report[tag] = report[tag] || {})[name] = rows; };
      await ev("try { localStorage.clear() } catch (e) {}"); // the windows the last pass opened are remembered by the page
      // what a visitor lands in: the day running (a few seconds in), and with reduced motion the same day standing still under a large Play
      const landing = new URL(url);
      landing.searchParams.delete("list");
      for (const [name, reduced] of [["welcome", false], ["welcome-still", true]]) {
        try {
          await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
          await send("Page.navigate", { url: landing.href });
          await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
          await sleep(reduced ? 800 : 3500);
          await shot(name); await clipped(name);
        } catch (e) { (report.failed = report.failed || []).push(tag + " " + name + ": " + e.message.split("\n")[0]); }
      }
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
      await send("Page.navigate", { url: url.href });
      await waitFor("!!document.querySelector('#Depots li')");
      await sleep(400);
      await shot("list"); await clipped("list");
      await ev(`window.q=s=>document.querySelector(s);q('#DepotSearch').value='random';q('#DepotSearch').oninput()`);
      await ev("q('#Depots li:not([hidden]) button').click()");
      await waitFor("!!window.__wms?.timeline");
      await ev("(() => { const w = __wms, t = w.timeline; q('[data-play]').click(); t.update(180); t.paused = true; t.display(); w.hoverDirty = true; })()");
      await sleep(1500);
      await shot("scene"); await clipped("scene");
      // every section of the side panel open, in a window tall enough to show them (they are closed by default)
      await ev("document.querySelectorAll('.fw_tools details').forEach((d) => { d.open = true; })");
      await send("Emulation.setDeviceMetricsOverride", { width, height: 2400, mobile: false, deviceScaleFactor: 1 });
      await sleep(500);
      await shot("panels"); await clipped("panels");
      await ev("document.querySelectorAll('.fw_tools details').forEach((d) => { d.open = false; })");
      await send("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
      await sleep(300);
      for (const tab of await ev("[...document.querySelectorAll('[data-tab]')].map(x => x.dataset.tab)")) {
        await ev(`q('[data-tab="${tab}"]')?.click()`);
        await sleep(500);
        await shot("tab-" + tab); await clipped("tab-" + tab);
      }
      for (const [name, sel] of [["session", "[data-sessions]"], ["pda", "[data-terminal]"]]) {
        if (!(await ev(`!!q(${JSON.stringify(sel)})`))) continue;
        await ev(`q(${JSON.stringify(sel)}).click()`); await sleep(600); await shot(name); await clipped(name);
        if (name === "session") { // the other panes of the record and experiment window
          for (const pane of await ev("[...document.querySelectorAll('[data-pane-tab]')].map((x) => x.dataset.paneTab)")) {
            await ev(`q('[data-pane-tab="${pane}"]')?.click()`);
            await sleep(500);
            await shot("session-" + pane); await clipped("session-" + pane);
          }
        }
      }
      await inUse(b, url, tag, width, shot, clipped, failed);
    }
  }
  fs.writeFileSync(path.join(dir, "clipped.json"), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(dir, "failed.json"), JSON.stringify(failed, null, 1));
  if (failed.length) console.log("appearance:", failed.length, "pictures not taken:", failed.map((f) => f.tag + " " + f.name).join(", "));
  console.log("words:", Object.entries(report).map(([tag, screens]) => tag + " " + Object.values(screens).reduce((n, r) => n + r.length, 0) + " cut or outside").join(", ") || "nothing cut", "->", dir);
}

// The people of the picture projected through the camera the page has, in px of the window, with the canvas and the card of the welcome (what the people's heads, hands and feet are at)
const CROWD = `JSON.stringify((() => {
  const w = window.__wms, cam = w.nav.activeCamera, box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  cam.updateMatrixWorld();
  const view = box(w.renderer.domElement), card = box(document.querySelector('.fw_welcome'));
  const at = (a, y) => { const p = cam.position.clone().set(a.pos.x, y, a.pos.z).project(cam); return p.z > 1 || p.z < -1 ? null : { x: Math.round(view.left + (p.x + 1) / 2 * (view.right - view.left)), y: Math.round(view.top + (1 - p.y) / 2 * (view.bottom - view.top)) }; };
  return { view, card, people: w.timeline.getAgents().filter((a) => (a.kind === 'picker' || a.kind === 'packer') && a.visible !== false && a.pos).map((a) => ({ id: a.id, head: at(a, 1.75), hands: at(a, 1.0), feet: at(a, 0) })) };
})())`;
// who is large in the free part of the picture: head and hands in the canvas and not under the card, a quarter of the canvas's height from head to feet
function freeOf(c) {
  const inView = (p) => p && p.x >= c.view.left && p.x <= c.view.right && p.y >= c.view.top && p.y <= c.view.bottom;
  const underCard = (p) => p.x >= c.card.left && p.x <= c.card.right && p.y >= c.card.top && p.y <= c.card.bottom;
  return c.people.filter((p) => p.head && p.hands && p.feet && inView(p.head) && inView(p.hands) && !underCard(p.head) && !underCard(p.hands) && (p.feet.y - p.head.y) >= 0.25 * (c.view.bottom - c.view.top));
}

// The front page, the simulator at /, as a visitor lands in it (the day running, the card): a picture in both languages at five widths (front/<lang>-<width>.png) and one fact each, which
// fails the job: the header keeps its entries inside the window, on one row (the wordmark, "My orders", Enlarge on a phone too), with the name it should have at that width
// and the role choice as wide as its longest name needs
// (the whole name from 1280 px and from 800 to 1100 px, "3D WMS" between and below, the mark alone on a phone: docs/design/static-site.md).
async function front(b, base) {
  const { send, ev, waitFor, sleep } = b, dir = path.join(out, "front"), rows = [], problems = [];
  fs.mkdirSync(dir, { recursive: true });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  for (const lang of ["en", "ko"]) for (const width of [1440, 1280, 1024, 768, 390]) {
    const url = new URL(base);
    url.searchParams.set("debug", "1"); url.searchParams.set("lang", lang);
    await send("Emulation.setDeviceMetricsOverride", { width, height: width >= 1024 ? 900 : 844, mobile: false, deviceScaleFactor: 1 });
    await ev("try { localStorage.clear() } catch (e) {}");
    await send("Page.navigate", { url: url.href });
    await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
    // the first picture, the moment the card is there (the day is the same for everybody up to here: ten minutes played), and the one three seconds later (the people have moved)
    const first = JSON.parse(await ev(CROWD));
    const f = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(dir, `first-${lang}-${width}.png`), Buffer.from(f.data, "base64"));
    await sleep(3000);
    const s = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(dir, `${lang}-${width}.png`), Buffer.from(s.data, "base64"));
    const seen = JSON.parse(await ev(`JSON.stringify((() => {
      const h = document.querySelector('.wm_monitor .wm_header'), box = h.getBoundingClientRect(), mark = h.querySelector('b'), at = (e) => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
      const shown = (e) => e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
      // the role choice beside a copy as wide as its longest name needs: narrower, and a name is cut ("Researc")
      const role = h.querySelector('select[data-role]'), copy = role.cloneNode(true);
      copy.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none'; h.append(copy);
      const roles = { has: +role.getBoundingClientRect().width.toFixed(1), needs: +copy.getBoundingClientRect().width.toFixed(1) }; copy.remove();
      return { window: document.documentElement.clientWidth, height: Math.round(box.height), scroll: h.scrollWidth, name: mark.innerText.trim(), roles, markShown: getComputedStyle(mark, '::before').display !== 'none',
        items: [...h.children].filter(shown).map((e) => ({ text: (e.innerText || e.textContent || e.tagName).trim().slice(0, 20), ...at(e) })),
        orders: shown(h.querySelector('[data-orders]')), enlarge: shown(h.querySelector('[data-view-all]')) };
    })())`));
    const crowd = JSON.parse(await ev(CROWD)), free = freeOf(crowd), freeFirst = freeOf(first);
    const whole = width >= 1280 || (width >= 800 && width <= 1100); // the tabs take the room between 1101 and 1279 px
    const want = whole ? (lang === "en" ? "3D WMS Simulator" : "3D WMS 시뮬레이터") : width > 480 ? "3D WMS" : "";
    const bad = [];
    if (seen.name !== want) bad.push(`the wordmark says "${seen.name}", not "${want}"`);
    if (!seen.markShown) bad.push("the mark of the wordmark is not there");
    if (!seen.orders) bad.push("no My orders in the header");
    if (!seen.enlarge) bad.push("no Enlarge in the header");
    if (seen.roles.has < seen.roles.needs - 0.5) bad.push(`the role choice is ${seen.roles.has} px wide, its longest name needs ${seen.roles.needs}`);
    if (seen.scroll > seen.window + 1) bad.push(`the header is ${seen.scroll} px wide in a ${seen.window} px window`);
    if (seen.height > 60) bad.push(`the header is ${seen.height} px high: an entry is on a second row`);
    for (const it of seen.items) if (it.right > seen.window + 1 || it.left < -1) bad.push(`"${it.text}" is outside the window (${it.left}..${it.right})`);
    const portrait = crowd.view.right - crowd.view.left < crowd.view.bottom - crowd.view.top; // the canvas has a view of its own (src/core/openingView.js); a wide one keeps the view of the wide screen, listed in front.json
    for (const [when, c, who] of [["the first picture", first, freeFirst], ["the picture three seconds later", crowd, free]]) {
      if (portrait && !who.length) bad.push(`nobody is large in the free part of ${when} (${c.people.length} people, the canvas ${Math.round(c.view.right - c.view.left)}x${Math.round(c.view.bottom - c.view.top)}, the card to y ${Math.round(c.card.bottom)})`);
    }
    rows.push({ lang, width, ...seen, portrait, first, freeFirst: freeFirst.map((p) => p.id), crowd, free: free.map((p) => p.id), bad });
    for (const m of bad) problems.push(`${lang}-${width}: ${m}`);
  }
  problems.push(...await turned(b, base));
  fs.writeFileSync(path.join(dir, "front.json"), JSON.stringify(rows, null, 1));
  console.log("front:", rows.map((r) => `${r.lang}-${r.width} "${r.name}"${r.bad.length ? " BAD" : ""}`).join(", "), "->", dir);
  if (problems.length) throw Error("the header of the front page:\n  " + problems.join("\n  "));
}

// The phone turned (docs/design/static-site.md, First sight): the camera the page opened with follows the shape of the canvas as long as nobody has moved it; one that was dragged stays.
async function turned(b, base) {
  const { send, ev, waitFor, sleep } = b, problems = [];
  const url = new URL(base);
  url.searchParams.set("debug", "1"); url.searchParams.set("lang", "en");
  const camera = async () => JSON.parse(await ev("JSON.stringify([...__wms.nav.camera.position.toArray(), ...__wms.nav.target.toArray()].map((v) => Math.round(v * 1000) / 1000))"));
  const apart = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  // a turned phone fires `resize`; the emulation of a window size does not always: when it did not, the event is sent by hand (and said)
  const size = async (width, height) => {
    const before = await ev("window.__resizes ?? -1");
    await send("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
    await sleep(700);
    if (before >= 0 && (await ev("window.__resizes")) === before) { console.log(`front: no resize event came with ${width}x${height}, sent by hand`); await ev("dispatchEvent(new Event('resize'))"); await sleep(300); }
  };
  await size(390, 844);
  await send("Page.navigate", { url: url.href });
  await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
  await sleep(1500);
  await ev("window.__resizes = 0; addEventListener('resize', () => { window.__resizes++; })");
  const state = async () => ev(`JSON.stringify((() => { const w = __wms, o = w.opening, c = w.container; return { resizes: window.__resizes, container: [c.clientWidth, c.clientHeight], aspect: w.nav.camera.aspect, opening: o && [...o.position.toArray(), ...o.target.toArray()].map((v) => Math.round(v * 1000) / 1000), mode: w.nav.mode, follow: !!w.nav.followAgent, flight: !!w.flight }; })())`);
  const upright = await camera();
  await size(844, 390);
  const flat = await camera();
  if (apart(flat, [22.8, 2.7, 10.6, 17, 1.05, 5]) > 0.01) problems.push(`turned to wide the camera is ${flat}, not the view of the wide screen (${await state()})`);
  await size(390, 844);
  if (apart(await camera(), upright) > 0.01) problems.push(`turned back the camera is ${await camera()}, not ${upright}`);
  // dragged with the mouse, as a finger does: the camera moves, and a turn does not move it again
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  await mouse("mousePressed", 200, 500); for (const x of [215, 230, 250, 270]) { await mouse("mouseMoved", x, 500); await sleep(60); } await mouse("mouseReleased", 270, 500);
  await sleep(300);
  const dragged = await camera();
  if (apart(dragged, upright) < 0.05) problems.push("the drag did not move the camera: the check below proves nothing");
  await size(844, 390);
  if (apart(await camera(), dragged) > 0.01) problems.push(`a camera that was dragged moved when the phone was turned: ${dragged} -> ${await camera()}`);
  await size(390, 844);
  if (apart(await camera(), dragged) > 0.01) problems.push(`a camera that was dragged moved when the phone was turned back: ${dragged} -> ${await camera()}`);
  console.log("front: the phone turned:", problems.length ? "BAD" : "the camera follows the shape of the canvas until it is dragged");
  return problems;
}

async function run() {
  const url = simulator("http://localhost:3001/");
  url.searchParams.set("debug", "1");
  url.searchParams.set("list", "1");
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
    await words(b, simulator("http://localhost:3001/").href);
    await front(b, simulator("http://localhost:3001/").href);
    console.log("appearance:", Object.entries(styles).map(([k, v]) => k + " " + Object.keys(v).length + " elements").join(", "), "->", out);
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
