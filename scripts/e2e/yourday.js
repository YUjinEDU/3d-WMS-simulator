"use strict";
// "Watch this day in 3D", the whole way, in a real Chrome (CI; docs/design/see-your-day.md), by the visitor's own steps: the answer page, its button
// "Watch this day in 3D" (a click, never the key set by hand), the 3D page playing the answer's try, the jump to its end, and the finish equal to the
// payload's. Then the visitor's own file (the example's orders through the page's engine, the same button), five visits in one run that each must see the
// day move and keep moving, the keyboard, Reset and Replay, a day that cannot be read, reduced motion, and pictures in both languages at 1440 and 390 px
// (the folder APPEARANCE_OUT/yourday, or scripts/e2e/out/yourday).
//   answer page  ask/              the example answer shows its button; the click leaves days/example.json under the key and opens /?lang=
//   simulator    /                  the card says whose day it is, the crew is the answer's, what changes the run is locked, nothing about it in the address
//   moving       tick counts         waited for up to 30 s, and said how long it took; when it does not, what the page thinks is printed (paused, stopAt, frames, ...)
//   the end      timeline.update     jumps; at the try's last tick it pauses, the card says "Done", matched (the checkpoint is the answer's try) and the clock
// The 3D page is opened with ?debug added by a script that runs before the page's own (Page.addScriptToEvaluateOnNewDocument), so window.__wms can be read
// although the visitor's address has no such word; that script also counts the page's animation frames from its first moment (window.__probe).
// Run: node scripts/e2e/yourday.js   Env: BASE_URL (default http://localhost:3001/, the simulator; the people page is its ask/), CHROME_PATH, APPEARANCE_OUT
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { launch } = require("./cdp");
const { simulator, people, ON_SIMULATOR } = require("./addresses");
const { make: makeWhyDays } = require("./why_days");

const OUT = path.join(process.env.APPEARANCE_OUT || path.join(__dirname, "out"), "yourday");
const EXAMPLE_ORDERS = path.join(__dirname, "../../src/ask/examples/footwear-2023-01-12.csv");
const MOVE_LIMIT_MS = 30000; // a first picture that is slow gets this long to start moving
const VISITS = 5; // the same visit again, in one run: a day that stands still once in five is a fault to find, not a luck of the draw
// What the keyboard of the 3D page does (src/core/FootwearSimulator.js, footwear/NavigationControls.js): the camera, the follow, the heat map and the help.
// None of it steps, releases or changes the run; the check presses every one and sees that the run stays as it was.
const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ShiftLeft", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyF", "KeyT", "KeyV", "KeyC", "KeyM", "KeyH",
  "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Escape", "Space", "Enter", "KeyP", "KeyR", "KeyN", "KeyB", "KeyX"];

async function run() {
  const front = people("http://localhost:3001/"), base = simulator("http://localhost:3001/");
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  const b = await launch({ bundleOrigin: base.origin, windowSize: "1440,900",
    onEvent: (m) => {
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").split("\n").slice(0, 4).join(" | "));
    } });
  const { send, ev, waitFor, sleep } = b;
  const answerAt = (lang) => { const u = new URL(front.href); u.searchParams.set("lang", lang); return u.href; };
  const dayAt = (lang) => { const u = new URL(base); u.searchParams.set("debug", "1"); u.searchParams.set("lang", lang); return u.href; };
  const go = async (href) => { await send("Page.navigate", { url: href }); await sleep(300); };
  const media = (reduce) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] });
  const size = (w) => send("Emulation.setDeviceMetricsOverride", { width: w, height: w === 1440 ? 900 : 844, mobile: false, deviceScaleFactor: 1 });
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(s.data, "base64")); };
  const read = async (expr) => JSON.parse(await ev(`JSON.stringify(${expr})`));
  const jump = async () => { for (let i = 0; i < 60 && !(await ev("__wms.timeline.dayEnded")); i++) await ev("__wms.timeline.update(100)"); };
  const tick = async () => Number(await ev("__wms.timeline.sim.tickCount"));
  const log = [];
  // the day shown from a moment: the card says what waits there once the sim stands at the tick (progress "43 %" before that)
  const SEE = "(() => { const s = document.querySelector('.fw_day .see'); return !!s && !s.hidden && /\\d/.test(s.textContent) && !/%/.test(s.textContent); })()";
  const WAITING = { // what the card's count must be, counted again in the page from the sim at the moment's tick
    start: "(() => { const s = __wms.timeline.sim, ids = new Set(); for (const w of s.waves.slice(s.waveCursor)) for (const [id] of w[3] || []) ids.add(String(id)); for (const b of s.pendingBatches) for (const st of b.stops) ids.add(String(st.orderId)); return ids.size; })()",
    packing: "(() => { const s = __wms.timeline.sim, active = new Set(s.packStations.filter((x) => x.activeJob).map((x) => String(x.activeJob.orderId))); let n = 0; for (const [id, o] of s.wms.salesOrders) if (o.status === 'PICKED' && !active.has(String(id)) && (o.packedAt === null || o.packedAt === undefined)) n++; return n; })()",
    aisle: (place) => `(() => { let n = 0; for (const w of __wms.timeline.log.current.values()) if (w.reason !== 'packing queue' && w.zone === ${JSON.stringify(place)}) n++; return n; })()`,
  };
  const READY = "!!document.getElementById('ask-app') && !!document.getElementById('ask-app').getAttribute('data-ready')";
  const BUTTON = "(() => { const b = document.getElementById('ask-watch-day'); return !!b && !b.hidden; })()";

  // Before every page of the run: the 3D page gets ?debug (window.__wms), every page counts its frames, and what the page keeps under the day's key is copied to
  // the tab's session storage, to be read on the 3D page (the key itself is taken out there).
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    if (${ON_SIMULATOR} && !/[?&]debug/.test(location.search)) history.replaceState(null, '', location.pathname + (location.search ? location.search + '&' : '?') + 'debug=1');
    window.__probe = { frames: 0, last: 0 };
    (function c() { window.__probe.frames++; window.__probe.last = performance.now(); requestAnimationFrame(c); })();
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'warehouse-day') sessionStorage.setItem('__lastday', v); return set.apply(this, arguments); };
  })()` });

  // What the page thinks, for the message of a failure.
  const stall = () => ev(`JSON.stringify((() => { const t = window.__wms && window.__wms.timeline, p = window.__probe || {};
    return { now: Math.round(performance.now()), hidden: document.hidden, visibility: document.visibilityState, readyState: document.readyState, frames: p.frames, lastFrameAgoMs: Math.round(performance.now() - (p.last || 0)),
      openLoads: performance.getEntriesByType('resource').filter((r) => !r.responseEnd).length, upd: window.__upd || null,
      timeline: t ? { tick: t.sim.tickCount, simTime: t.sim.simTime, paused: t.paused, running: t.running, busy: t.busy, manual: t.manualActive, speed: t.speed, dayEnded: t.dayEnded, stopAt: t.recording.stopAt,
        endTick: t.day && t.day.file && t.day.file.endTick, waves: t.sim.waves.length, background: t.recording.background } : 'no timeline' }; })())`).catch((e) => "unreadable: " + e.message);

  // The 3D page for the day on the answer page: its own button, clicked. Returns how long it took from the click to the card.
  const openDay = async (lang) => {
    await go(answerAt(lang));
    await waitFor(READY, 120000);
    await waitFor(BUTTON, 30000);
    const at = Date.now();
    await ev("document.getElementById('ask-watch-day').click()");
    await waitFor(`${ON_SIMULATOR} && !!document.querySelector('.fw_day') && !!window.__wms?.timeline`, 120000);
    return Date.now() - at;
  };
  // The day moves, and keeps moving: `steps` times the tick is higher than before, each within the limit. Said: how long the first took.
  const moving = async (tag, steps = 3) => {
    const t = []; let at = Date.now(), last = await tick();
    for (let i = 0; i < steps; i++) {
      let now = last;
      while (!(now > last)) {
        if (Date.now() - at > MOVE_LIMIT_MS) { console.error(`${tag}: the day stands still at tick ${last} after ${MOVE_LIMIT_MS / 1000} s (move ${i + 1} of ${steps}); the page thinks: ${await stall()}`); assert.fail(`${tag}: the day does not move (${last} -> ${now}) within ${MOVE_LIMIT_MS / 1000} s`); }
        await sleep(100); now = await tick();
      }
      t.push(Date.now() - at); last = now; at = Date.now();
    }
    return t;
  };

  try {
    await media(false);
    await size(1440);
    // the payload the answer page has for its example, read here to know what the end must be
    await go(answerAt("en"));
    await waitFor(READY, 120000);
    const text = await ev(`fetch(${JSON.stringify(new URL("days/example.json", front).href)}).then((r) => r.text())`); // front: the people page, ask/
    const payload = JSON.parse(text), wantMin = payload.trial.minute, origin = payload.trial.origin;
    const clockOf = (min, o) => { const m = Math.round(o + min); return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
    const wantClock = clockOf(wantMin, origin);

    // an answer with no day to play (a question about a column) shows no button and no empty line, as the visitor sees it: hidden is hidden, not drawn
    { const u = new URL(answerAt("en")); u.searchParams.set("state", "columns"); await go(u.href); await waitFor(READY, 120000);
      const none = await read("({ button: !!document.getElementById('ask-watch-day') && document.getElementById('ask-watch-day').offsetParent !== null, note: !!document.getElementById('ask-watch-note') && document.getElementById('ask-watch-note').offsetParent !== null, link: !!document.querySelector('#ask-watch-day ~ a, .watch a.button') })");
      assert.deepEqual([none.button, none.note], [false, false], "no day to watch: no button, no empty line: " + JSON.stringify(none)); }

    for (const lang of ["en", "ko"]) {
      for (const width of [1440, 390]) {
        const tag = `${lang}-${width}`;
        await size(width);
        const took = await openDay(lang);
        log.push(`${tag}: the button took ${took} ms to the card`);

        // 1. whose day, what the answer said, nothing in the address, the key taken
        const card = await read("({ line: document.querySelector('.fw_day .line').textContent, note: document.querySelector('.fw_day .note').textContent, key: localStorage.getItem('warehouse-day'), href: location.href, lang: document.documentElement.lang })");
        if (lang === "en") {
          assert.match(card.line, /^Your day: 3 pickers and 2 packers, \d[\d,]* orders\.$/, card.line);
          assert.ok(card.note.includes(wantClock), `the note must say the try's last order, ${wantClock}: ${card.note}`);
          assert.match(card.note, /12:24/); assert.match(card.note, /3 tries/);
        } else {
          assert.match(card.line, /피커 3명/); assert.match(card.note, new RegExp(wantClock)); assert.match(card.note, /12:24/);
        }
        assert.equal(card.lang, lang, "the language of the answer page goes with the visitor");
        assert.equal(card.key, null, "the key is read once and removed");
        assert.ok(!/warehouse-day|day=|payload/i.test(card.href), "nothing about the day in the address: " + card.href);
        // 2. the crew of the answer, the day's waves, locked
        const state = await read("({ pickers: __wms.timeline.sim.pickerCount, packers: __wms.timeline.sim.packStationCount, waves: __wms.timeline.data.waves.length, speed: document.querySelector('[data-speed]').value, locked: ['[data-pickers]', '[data-packers]', '[data-step]', '[data-release]'].map((s) => document.querySelector(s).disabled), lab: document.querySelector(\".wh_session [data-pane-tab='lab']\").hidden, disrupt: document.querySelector('[data-disruptions]').hidden })");
        assert.deepEqual([state.pickers, state.packers], [payload.scenario.pickers, payload.scenario.packers]);
        assert.equal(state.waves, payload.day.waves.length, "the sim plays the visitor's waves, not the dataset's");
        assert.equal(state.speed, "20");
        assert.deepEqual(state.locked, [true, true, true, true]);
        assert.equal(state.lab, true); assert.equal(state.disrupt, true);
        // 3. it moves, and keeps moving (a slow first picture is waited for and said); a picture of the start
        const ms = await moving(tag, 3);
        log.push(`${tag}: moves, then ${ms.join(", ")} ms between ticks that rise`);
        await shot(`${tag}-start`);
        // the day opens behind the first picker, and says how to see the whole floor; the shelves are full (scenery where no order goes), two tiles say nothing and are gone
        const look = await read("({ follows: !!__wms.nav.followAgent, who: __wms.nav.followAgent && __wms.nav.followAgent.id, note: document.querySelector('.fw_day .note').textContent, tiles: ['short', 'ira'].map((k) => getComputedStyle(document.querySelector(`[data-tile=${k}]`)).display), full: __wms.locs.filter((l) => l.cartons.length > 0).length / __wms.locs.length, scenery: Array.from(__wms.inventory.locations.values()).flat().filter((c) => __wms.stock.isScenery(c)).length, ordered: Array.from(__wms.inventory.locations.values()).flat().filter((c) => c.initial > 0).length })");
        assert.equal(look.follows, true, "the day opens following a picker: " + JSON.stringify(look));
        assert.match(look.note, lang === "en" ? /press 1 for the whole floor/ : /1번 키/, look.note);
        assert.deepEqual(look.tiles, ["none", "none"], "stock accuracy and short pick lines say nothing on this day");
        assert.ok(look.full > 0.9, `the shelves are full in the picture (${look.full} of the places hold boxes): ${JSON.stringify(look)}`);
        assert.ok(look.scenery > 0 && look.ordered > 0, "places the orders use are real, the others scenery: " + JSON.stringify(look));
        log.push(`${tag}: follows ${look.who}, ${Math.round(look.full * 100)} % of the places hold boxes (${look.ordered} cells from orders, ${look.scenery} scenery), the two tiles are gone`);
        if (lang === "en" && width === 1440) {
          // the camera: behind a picker five minutes in too (compared with the overview on 2026-12-27 at the start, 5 minutes and an hour: in every overview picture the floor
          // is bare and far, in every follow picture somebody is working), and 1 (Overview) leaves the picker
          for (let i = 0; i < 100 && (await tick()) < 1200; i++) await ev("__wms.timeline.update(1)");
          await sleep(600);
          await shot("cam-follow-5min");
          await ev("__wms.goPreset(1)"); await sleep(1500);
          assert.equal(await ev("!!__wms.nav.followAgent"), false, "1 (Overview) leaves the picker");
          await shot("cam-overview-5min");
          await ev("__wms.followFirstPicker()");
        }

        if (width === 1440) {
          // 4. the jump to the end, and what the end says
          await jump();
          const end = await read("({ ended: __wms.timeline.dayEnded, tick: __wms.timeline.sim.tickCount, paused: __wms.timeline.paused, endTick: __wms.timeline.day.file.endTick, end: document.querySelector('.fw_day').dataset.end, line: document.querySelector('.fw_day .line').textContent, note: document.querySelector('.fw_day .note').textContent, again: !document.querySelector('[data-day-again]').hidden })");
          assert.equal(end.ended, true, "the day never reached its end");
          assert.equal(end.tick, end.endTick); assert.equal(end.tick, payload.trial.endTick);
          assert.equal(end.paused, true);
          assert.equal(end.end, "matched", `the 3D warehouse did not end where the answer's try ended: ${end.line}`);
          assert.ok(end.line.includes(wantClock), `the finish says ${wantClock}: ${end.line}`);
          assert.equal(end.again, true);
          await ev("__wms.timeline.update(100)");
          assert.equal(await tick(), end.endTick, "advance must not pass the try's end");
          await sleep(300);
          await shot(`${tag}-end`);
          log.push(`${tag}: end at tick ${end.tick}, ${wantClock}, matched`);
          if (lang === "en") {
            // 5. Reset and Replay load the day again
            await ev("document.querySelector('[data-reset]').click()");
            await sleep(300);
            const reset = await read("({ tick: __wms.timeline.sim.tickCount, paused: __wms.timeline.paused, ended: __wms.timeline.dayEnded, end: document.querySelector('.fw_day').dataset.end || null, again: document.querySelector('[data-day-again]').hidden, waves: __wms.timeline.data.waves.length })");
            assert.deepEqual([reset.tick, reset.paused, reset.ended, reset.end, reset.again], [0, true, false, null, true], JSON.stringify(reset));
            await ev("document.querySelector('[data-replay]').click()");
            await moving("en-1440 replay", 1);
            await jump();
            assert.equal(await ev("document.querySelector('.fw_day').dataset.end"), "matched", "the second time round ends the same");
            await ev("document.querySelector('[data-play]').click()"); // Play after the end plays it again
            await moving("en-1440 play after the end", 1);
            assert.equal(await ev("__wms.timeline.dayEnded"), false);
            log.push("en: Reset, Replay and Play after the end each start the day again, and it ends matched again");
          }
        }
      }
    }

    // 6. the same visit again and again in one run: each time the day must start moving within the limit and keep moving; what it took is said
    await size(1440);
    const firsts = [];
    for (let i = 1; i <= VISITS; i++) {
      await openDay("en");
      const ms = await moving(`visit ${i} of ${VISITS}`, 4);
      firsts.push(ms[0]);
      const p = await read("window.__probe");
      log.push(`visit ${i} of ${VISITS}: first rise after ${ms[0]} ms, then ${ms.slice(1).join(", ")} ms; ${p.frames} frames so far`);
      if (i === 1) {
        // 7. the keyboard: paused, every key of the page pressed; the run, the day and the locks stay as they were
        await ev("window.__keep = __wms.timeline.sim; __wms.timeline.paused = true");
        const before = await tick();
        for (const code of KEYS) await ev(`(() => { const o = { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code.replace(/^Key|^Digit/, ""))}, bubbles: true }; document.body.dispatchEvent(new KeyboardEvent('keydown', o)); document.body.dispatchEvent(new KeyboardEvent('keyup', o)); })()`);
        await sleep(300);
        const after = await read("({ same: __wms.timeline.sim === window.__keep, tick: __wms.timeline.sim.tickCount, ended: __wms.timeline.dayEnded, card: !!document.querySelector('.fw_day'), locked: ['[data-pickers]', '[data-packers]', '[data-step]', '[data-release]'].map((s) => document.querySelector(s).disabled), waves: __wms.timeline.data.waves.length })");
        assert.equal(after.same, true, "a key replaced the run");
        assert.equal(after.tick, before, "a key stepped the run");
        assert.equal(after.ended, false); assert.equal(after.card, true); assert.deepEqual(after.locked, [true, true, true, true]);
        assert.equal(after.waves, payload.day.waves.length);
        await ev("__wms.timeline.paused = false");
        await moving("after the keys", 1);
        log.push(`the keyboard: ${KEYS.length} keys pressed, none changed the run`);
      }
    }
    log.push(`${VISITS} visits: the day moved on each, the first rise after ${firsts.join(", ")} ms`);

    // 8. the visitor's own file: the example's orders through the page's engine, then the same button; the day it makes is the example's day
    await go(answerAt("en"));
    await waitFor(READY, 120000);
    const { root } = await send("DOM.getDocument", { depth: -1 }), { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#ask-file" });
    await send("DOM.setFileInputFiles", { nodeId, files: [EXAMPLE_ORDERS] });
    await waitFor("!!window.AskEngine && !" + BUTTON, 60000); // the example's button goes while the file runs
    const ownAt = Date.now();
    await waitFor(BUTTON, 600000); // and comes back with the answer
    const ranFor = Date.now() - ownAt;
    assert.equal(await ev("window.AskEngine.canWatch()"), true);
    await ev("document.getElementById('ask-watch-day').click()");
    await waitFor(`${ON_SIMULATOR} && !!document.querySelector('.fw_day') && !!window.__wms?.timeline`, 120000);
    const own = JSON.parse(await ev("sessionStorage.getItem('__lastday')"));
    assert.equal(own.trial.endTick, payload.trial.endTick, "the visitor's own run of the example's orders has another end than the example's day");
    assert.equal(own.trial.minute, payload.trial.minute);
    assert.match(await ev("document.querySelector('.fw_day .line').textContent"), /^Your day: 3 pickers and 2 packers/);
    await moving("own file", 2);
    await jump();
    assert.equal(await ev("document.querySelector('.fw_day').dataset.end"), "matched", "the visitor's own day ended elsewhere than its payload");
    assert.equal(await tick(), own.trial.endTick);
    log.push(`own file: answered in ${Math.round(ranFor / 1000)} s, its day (${own.trial.endTick} ticks, ${clockOf(own.trial.minute, own.trial.origin)}) played to its end and matched`);

    // 8b. the third answer's own 3D view: "Show me in 3D" opens the day at the moment most of the late orders wait, then goes on at 5 times life
    const whyText = await ev(`fetch(${JSON.stringify(new URL("days/why.json", front).href)}).then((r) => r.text())`), why = JSON.parse(whyText);
    const seeMoment = async (tag, payload, lang, shotName) => {
      const m = payload.moment, started = Date.now();
      await waitFor(SEE, 180000);
      const got = await read("({ line: document.querySelector('.fw_day .line').textContent, note: document.querySelector('.fw_day .note').textContent, see: document.querySelector('.fw_day .see').textContent, speed: document.querySelector('[data-speed]').value, key: localStorage.getItem('warehouse-day') })");
      log.push(`${tag}: at the moment after ${Date.now() - started} ms (tick ${m.tick}): ${got.see}`);
      assert.equal(got.speed, "5", "a day from a moment plays at 5 times life");
      assert.equal(got.key, null);
      const found = { start: [/^Your day, from /, /waiting for a free picker/, /orders? waits? for a free picker\. (All \d+ pickers are|The only picker is) out on trips\.$/, /빈 피커를 기다리는 주문 \d+건/],
        packing: [/^Your day, from /, /waiting at the packing benches/, /picked orders? waits? for a packing bench\./, /포장대를 기다리는 피킹 완료 주문 \d+건/],
        aisle: [/^Your day, from /, new RegExp(`waiting in aisle ${m.place}`), new RegExp(`pickers? waits? in aisle ${m.place}`), new RegExp(`${m.place} 통로에서 기다리는 피커 \\d+명`)] }[m.kind];
      if (lang === "en") { assert.match(got.line, found[0]); assert.match(got.note, found[1]); assert.match(got.see, found[2]); } else { assert.match(got.line, /부터/); assert.match(got.see, found[3]); }
      if (m.deadline !== null) assert.ok(got.note.includes(clockOf(m.deadline, payload.trial.origin)), "the note says the deadline: " + got.note);
      // Reset stands at the moment again, paused: the count of the card is the sim's, counted here again at that very tick
      await ev("document.querySelector('[data-reset]').click()");
      await sleep(200);
      await waitFor(SEE, 180000);
      const back = await read("({ tick: __wms.timeline.sim.tickCount, paused: __wms.timeline.paused, see: document.querySelector('.fw_day .see').textContent })");
      assert.equal(back.tick, m.tick, "Reset stands at the moment"); assert.equal(back.paused, true);
      // where pickers are waited for, the camera stands behind one that is out (and the card says how to see the whole floor); the other causes look at their place
      assert.equal(await ev("!!__wms.nav.followAgent"), m.kind === "start", `${tag}: the camera of a ${m.kind} moment`);
      if (m.kind === "start") assert.match(got.note, lang === "en" ? /press 1 for the whole floor/ : /1번 키/, got.note);
      const want = await ev(m.kind === "aisle" ? WAITING.aisle(m.place) : WAITING[m.kind]);
      assert.ok(want > 0, `${tag}: nothing waits in the sim at the moment the answer points at`);
      assert.ok(back.see.includes(String(want)), `${tag}: the card says "${back.see}", the sim has ${want} waiting`);
      await sleep(400);
      await shot(shotName);
      // goes on from there, and ends where the answer's try ended
      await ev("document.querySelector('[data-play]').click()");
      await moving(tag, 2);
      await jump();
      assert.equal(await ev("document.querySelector('.fw_day').dataset.end"), "matched", `${tag}: the day from the moment ended elsewhere than the answer's try`);
      assert.equal(await tick(), payload.trial.endTick);
    };
    for (const [lang, width] of [["en", 1440], ["ko", 1440], ["en", 390], ["ko", 390]]) {
      await size(width);
      await go(answerAt(lang));
      await waitFor(READY, 120000);
      await waitFor("!!document.querySelector('.why button.primary')", 30000);
      assert.equal(await ev("document.querySelector('.why button.primary').offsetParent !== null"), true, "Show me in 3D is on the page");
      await ev("document.querySelector('.why button.primary').click()");
      await waitFor(`${ON_SIMULATOR} && !!document.querySelector('.fw_day') && !!window.__wms?.timeline`, 120000);
      await seeMoment(`why ${lang}-${width}`, why, lang, `why-start-${lang}-${width}`);
    }
    // the other causes the lab can make small files for: the packing benches and an aisle (the day left by hand: the page's own why answer is the example's)
    await size(1440);
    const others = makeWhyDays();
    for (const cause of ["packing", "aisle"]) {
      const payload = JSON.parse(others[cause].text);
      for (const lang of ["en", "ko"]) {
        await go(answerAt(lang));
        await ev(`localStorage.setItem('warehouse-day', ${JSON.stringify(others[cause].text)})`);
        await go(dayAt(lang));
        await waitFor("!!document.querySelector('.fw_day') && !!window.__wms?.timeline", 120000);
        await seeMoment(`why ${cause} ${lang}`, payload, lang, `why-${cause}-${lang}-1440`);
      }
    }

    // 9. a day that cannot be read: the welcome day, with one sentence why
    for (const [why, value, expect] of [["damaged", "{not a day", /damaged/], ["other version", JSON.stringify({ ...payload, model: "0000" }), /another version/]]) {
      await go(answerAt("en"));
      await ev(`localStorage.setItem('warehouse-day', ${JSON.stringify(value)})`);
      await go(dayAt("en"));
      await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline", 120000);
      const w = await read("({ warn: document.querySelector('.fw_welcome .warn')?.textContent || '', line: document.querySelector('.fw_welcome .line').textContent, day: !!document.querySelector('.fw_day'), key: localStorage.getItem('warehouse-day') })");
      assert.match(w.warn, expect, `a day that is ${why} must say so: ${w.warn}`);
      assert.match(w.line, /One day of a shoe warehouse/); assert.equal(w.day, false); assert.equal(w.key, null);
      if (why === "damaged") await shot("en-1440-cannot");
    }
    // no key at all: the welcome as before, no warning
    await go(dayAt("en"));
    await waitFor("!!document.querySelector('.fw_welcome') && !!window.__wms?.timeline", 120000);
    assert.equal(await ev("!!document.querySelector('.fw_welcome .warn')"), false, "no day handed over is no warning");

    // 10. reduced motion: the day stands at its first minute under a large Play
    await media(true);
    await openDay("en");
    const still = await tick();
    await sleep(1200);
    assert.equal(await tick(), still, "reduced motion: standing still");
    assert.equal(await ev("!!document.querySelector('.fw_bigplay')"), true);
    await shot("en-1440-still");
    await media(false);

    for (const e of errors) assert.fail("exception: " + String(e).split("\n")[0]);
    console.log(log.join("\n"));
    console.log("your day: the example's answer, its button, the 3D page playing the answer's try, the end equal to the payload's, the visitor's own file, five visits, the keyboard, Reset and Replay, a day that cannot be read, reduced motion");
  } catch (e) {
    // what the page said before it failed: the reason is usually there
    console.error("page errors before the failure:\n" + [...new Set(errors)].slice(0, 12).join("\n"));
    console.error("what the page thinks: " + await stall());
    console.error(log.join("\n"));
    throw e;
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
