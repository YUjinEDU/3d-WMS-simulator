"use strict";
// What somebody who has never seen the simulator meets (CI; docs/design/static-site.md, "First sight of the simulator").
//   /              the day starts by itself, the camera looks at the packing benches, one card says what is shown and offers two ways on; the header has "My orders"
//   /?depot=X      that warehouse standing still at the start, no card (experts, the other browser checks)
//   /?list         the list of warehouses; an unknown name shows it too
//   3d/?depot=X    the old address: forwards to /?depot=X
//   reduced motion the same minute of the day standing still under a large Play
//   no WebGL       one sentence and the link to ask/
// Run: node scripts/e2e/welcome.js   Env: BASE_URL (default http://localhost:3001/, the simulator), CHROME_PATH
const assert = require("node:assert/strict");
const { launch } = require("./cdp");
const { simulator, oldThreeD } = require("./addresses");

async function run() {
  const base = simulator("http://localhost:3001/");
  const errors = [];
  const b = await launch({ bundleOrigin: base.origin, windowSize: "1366,900",
    onEvent: (m) => { if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); } });
  const { send, ev, waitFor, sleep } = b;
  const at = (query) => { const u = new URL(base); u.searchParams.set("debug", "1"); u.searchParams.set("lang", "en"); for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v); return u.href; };
  const go = async (href) => { await send("Page.navigate", { url: href }); await sleep(300); };
  const media = (reduce) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] });
  try {
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, mobile: false, deviceScaleFactor: 1 });
    await ev("try { localStorage.clear() } catch (e) {}");

    // 1. the welcome: moving by itself, the card, the two buttons
    await media(false);
    await go(at());
    await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
    const first = JSON.parse(await ev("JSON.stringify({ t: __wms.sim.tickCount, speed: document.querySelector('[data-speed]').value, paused: !!__wms.timeline.paused, line: document.querySelector('.fw_welcome .line').textContent })"));
    await sleep(2500);
    const later = JSON.parse(await ev("JSON.stringify({ t: __wms.sim.tickCount })"));
    assert.ok(later.t > first.t, `the day does not move by itself (tick ${first.t} -> ${later.t})`);
    assert.ok(later.t > 2000, `the day must start where work is going on, not at the first second (tick ${later.t})`);
    assert.equal(first.speed, "5", "the welcome plays at 5x");
    const waveCount = Number(await ev("__wms.timeline.data.waves.length"));
    assert.ok(waveCount > 0 && waveCount < 500, `the welcome plays the first day only (waves-first.json), not the whole dataset: ${waveCount} waves`);
    assert.equal(first.paused, false);
    assert.match(first.line, /One day of a shoe warehouse/);
    assert.match(first.line, /\d+ pickers, \d+ packers, \d+ orders/, `the line must say how much there is: ${first.line}`);
    assert.equal(await ev("!!document.querySelector('.fw_bigplay')"), false, "no large Play while it is moving");
    assert.equal(await ev("!!document.querySelector('[data-storage]')"), true, "the storage choice is in the tools");
    const marks = JSON.parse(await ev("JSON.stringify(performance.getEntriesByType('mark').filter((m) => m.name.startsWith('wms:')).map((m) => [m.name, Math.round(m.startTime)]))"));
    assert.ok(marks.some(([n]) => n === "wms:moving"), "the page does not mark the first moving picture");
    console.log("welcome: moving by itself, marks " + marks.map(([n, t]) => n.slice(4) + " " + t).join(", "));

    // 2. "Follow a picker" does the obvious next thing
    await ev("document.querySelector('.fw_welcome [data-follow]').click()");
    await sleep(600);
    assert.ok(await ev("!!__wms.nav.followAgent"), "Follow a picker follows nobody");
    // the way to the people page: the card's link and the header's entry, both ask/ in the language of the page
    for (const [where, sel] of [["the card", ".fw_welcome a"], ["the header", ".wm_header [data-orders]"]]) {
      assert.equal(await ev(`(() => { const u = new URL(document.querySelector(${JSON.stringify(sel)}).href); return u.pathname.endsWith('/ask/') && u.searchParams.get('lang') === 'en'; })()`), true, `${where} must open ask/ in English`);
    }
    assert.equal(await ev("document.querySelector('.wm_header [data-orders]').textContent"), "My orders", "the header's entry is called My orders");
    assert.equal(await ev("document.querySelector('.wm_monitor .wm_header b').innerText"), "3D WMS Simulator", "the wordmark is the name, where there is room (1366 px)");

    // 3. the storage choice: it names ways in words and moves to that warehouse's address
    const options = JSON.parse(await ev("JSON.stringify([...document.querySelector('[data-storage]').options].map((o) => [o.value, o.textContent]))"));
    assert.equal(options.length, 4, "four storage ways in one choice");
    for (const [, text] of options) assert.ok(/[a-z]{4}/.test(text) && !/^[A-Z-]+$/.test(text), `a code, not words: ${text}`);
    await ev("window.confirm = () => true"); // asked once the day has run for minutes; a dialog would stop the page here
    await ev("(() => { const s = document.querySelector('[data-storage]'); s.value = [...s.options].find((o) => o.value.includes('RANDOM')).value; s.dispatchEvent(new Event('change')); })()");
    await waitFor("new URL(location.href).searchParams.get('depot') === 'FOOTWEAR-RANDOM'");

    // 4. an address that names a warehouse stands still, with nothing in front
    await go(at({ depot: "RANDOM" }));
    await waitFor("!!window.__wms?.timeline");
    const t0 = Number(await ev("__wms.sim.tickCount"));
    await sleep(1500);
    assert.equal(Number(await ev("__wms.sim.tickCount")), t0, "a named warehouse must stand still at the start");
    assert.equal(await ev("!!document.querySelector('.fw_welcome')"), false, "a named warehouse opens without the card");
    assert.ok(Number(await ev("__wms.timeline.data.waves.length")) > 9000, "a named warehouse has the whole dataset");

    // 5. the list: ?list and an unknown name
    for (const query of [{ list: "1" }, { depot: "NO-SUCH-WAREHOUSE" }]) {
      await go(at(query));
      await waitFor("!!document.querySelector('#Depots li')");
      assert.equal(await ev("getComputedStyle(document.querySelector('#Depots')).display !== 'none' && document.querySelector('#Depots').getBoundingClientRect().height > 0"), true, "the list is not shown for " + JSON.stringify(query));
    }

    // 6. reduced motion: the same minute of the day, standing still, a large Play
    await media(true);
    await go(at());
    await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline");
    const still = Number(await ev("__wms.sim.tickCount"));
    await sleep(1500);
    assert.equal(Number(await ev("__wms.sim.tickCount")), still, "with reduced motion nothing moves until Play");
    assert.ok(still > 2000, "with reduced motion the day still starts where work is going on");
    assert.equal(await ev("!!document.querySelector('.fw_bigplay')"), true, "a large Play button");
    await ev("document.querySelector('.fw_bigplay').click()");
    await waitFor(`__wms.sim.tickCount > ${still}`, 10000).catch(async () => assert.fail("Play must start the day: " + await ev("JSON.stringify({ tick: __wms.sim.tickCount, paused: __wms.timeline.paused, running: __wms.timeline.running, big: !!document.querySelector('.fw_bigplay'), hidden: document.hidden })")));
    await media(false);

    // 7. the old address forwards, with the query and the hash kept
    await go(new URL("?depot=RANDOM&debug=1&lang=en#x", oldThreeD("http://localhost:3001/")).href);
    await waitFor("!!window.__wms?.timeline");
    assert.equal(await ev("location.pathname + location.search + location.hash"), base.pathname + "?depot=RANDOM&debug=1&lang=en#x", "3d/ forwards to the root with the query and the hash");
    // and a link with a room of the time when My orders was the root: on to ask/, the room and the language kept, the form open on it or one press away
    await go(at({}) + (at({}).includes("?") ? "&" : "?") + "lang=en&room=6-9.6-1.5-4-6-m-u");
    await waitFor("location.pathname.endsWith('/ask/') && !!document.getElementById('ask-app')");
    assert.ok(await ev("/lang=en/.test(location.search) && /[?#&]room=6-9\\.6/.test(location.search + location.hash)"), "a root link with a room arrives at My orders with the room: " + await ev("location.href"));

    // 8. a device with no WebGL: one sentence and the link to ask/, and no warehouse
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: "HTMLCanvasElement.prototype.getContext = function () { return null; };" });
    for (const lang of ["en", "ko"]) {
      await go(at({ lang }));
      await waitFor("!!document.getElementById('NoWebGL')");
      const seen = JSON.parse(await ev("JSON.stringify({ text: document.getElementById('NoWebGL').textContent, ask: new URL(document.querySelector('#NoWebGL a').href).pathname, lang: new URL(document.querySelector('#NoWebGL a').href).searchParams.get('lang'), scene: !!document.getElementById('SceneSimulation') })"));
      assert.ok(seen.ask.endsWith("/ask/") && seen.lang === lang && !seen.scene && seen.text.length > 20 && seen.text.length < 200, `no WebGL (${lang}): ${JSON.stringify(seen)}`);
      assert.equal(/[가-힣]/.test(seen.text), lang === "ko", `no WebGL (${lang}): the sentence is in the language of the page: ${seen.text}`);
    }
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

    for (const e of errors) assert.fail("exception: " + String(e).split("\n")[0]);
    console.log("welcome: the day starts by itself, My orders is in the header and on the card, a named warehouse stands still, the list is behind ?list, reduced motion waits for Play, 3d/ forwards, no WebGL says one sentence");
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
