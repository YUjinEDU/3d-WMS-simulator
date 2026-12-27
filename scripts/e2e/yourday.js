"use strict";
// "Watch this day in 3D", the whole way, in a real Chrome (CI; docs/design/see-your-day.md): the example's answer, its day left for the 3D page, the 3D page
// playing it, the jump to its end, and the finish equal to the payload's. Then Reset and Replay, a day that cannot be read, reduced motion, and
// pictures in both languages at 1440 and 390 px (the folder APPEARANCE_OUT/yourday, or scripts/e2e/out/yourday).
//   answer page  /                  the example answer shows
//   the button   [data-watch-day] if the page has it; otherwise what the button does is done here: days/example.json under the key warehouse-day, then 3d/
//   3D page      3d/                the card says whose day it is, the crew is the answer's, what changes the run is locked, nothing about it in the address
//   the end      timeline.update     jumps; at the try's last tick it pauses, the card says "Done", matched (the checkpoint is the answer's try) and the clock
// Run: node scripts/e2e/yourday.js   Env: BASE_URL (default http://localhost:3001/; the 3D page is its 3d/), CHROME_PATH, APPEARANCE_OUT
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { launch } = require("./cdp");

const OUT = path.join(process.env.APPEARANCE_OUT || path.join(__dirname, "out"), "yourday");

async function run() {
  const front = new URL(process.env.BASE_URL || "http://localhost:3001/"), base = new URL("3d/", front.href.endsWith("/") ? front : front.href + "/");
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  const b = await launch({ bundleOrigin: base.origin, windowSize: "1440,900",
    onEvent: (m) => {
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").split("\n").slice(0, 4).join(" | "));
    } });
  const { send, ev, waitFor, sleep } = b;
  const answerAt = (lang) => { const u = new URL(front.href); u.searchParams.set("lang", lang); return u.href; };
  const dayAt = (lang, extra = {}) => { const u = new URL(base); u.searchParams.set("debug", "1"); u.searchParams.set("lang", lang); for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v); return u.href; };
  const go = async (href) => { await send("Page.navigate", { url: href }); await sleep(300); };
  const media = (reduce) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] });
  const size = (w) => send("Emulation.setDeviceMetricsOverride", { width: w, height: w === 1440 ? 900 : 844, mobile: false, deviceScaleFactor: 1 });
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(s.data, "base64")); };
  const read = async (expr) => JSON.parse(await ev(`JSON.stringify(${expr})`));
  const jump = async () => { for (let i = 0; i < 60 && !(await ev("__wms.timeline.dayEnded")); i++) await ev("__wms.timeline.update(100)"); };
  const log = [];
  try {
    await media(false);
    await size(1440);
    // the payload the answer page has for its example, read here to know what the end must be
    await go(answerAt("en"));
    await waitFor("!!document.getElementById('ask-app') && !!document.getElementById('ask-app').getAttribute('data-ready')", 120000);
    const text = await ev("fetch('ask/days/example.json').then((r) => r.text())");
    const payload = JSON.parse(text), wantMin = payload.trial.minute, origin = payload.trial.origin;
    const wantClock = (() => { const m = Math.round(origin + wantMin); return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); })();

    for (const lang of ["en", "ko"]) {
      for (const width of [1440, 390]) {
        const tag = `${lang}-${width}`;
        await size(width);
        await go(answerAt(lang));
        await waitFor("!!document.getElementById('ask-app') && !!document.getElementById('ask-app').getAttribute('data-ready')", 120000);
        // the page's own button, when it has one: one click ends in the 3D page with the card (read without ?debug, so by what a visitor sees)
        if (await ev("!!document.querySelector('[data-watch-day]')")) {
          await ev("document.querySelector('[data-watch-day]').click()");
          await waitFor("location.pathname.endsWith('/3d/') && !!document.querySelector('.fw_day')", 120000);
          assert.match(await ev("document.querySelector('.fw_day .line').textContent"), lang === "en" ? /^Your day: 3 pickers and 2 packers/ : /피커 3명/);
          log.push(`${tag}: the page's own button took the day to the 3D page`);
          await go(answerAt(lang));
        } else log.push(`${tag}: the page has no [data-watch-day] yet: the hand-over below is what its button will do (days/example.json under the key, then 3d/)`);
        // the same two steps by hand, with ?debug, to read the page through window.__wms
        await ev(`localStorage.setItem('warehouse-day', ${JSON.stringify(text)})`);
        await go(dayAt(lang));
        await waitFor("!!document.querySelector('.fw_day') && !!window.__wms?.timeline", 120000);

        // 1. whose day, what the answer said, nothing in the address, the key taken
        const card = await read("({ line: document.querySelector('.fw_day .line').textContent, note: document.querySelector('.fw_day .note').textContent, key: localStorage.getItem('warehouse-day'), href: location.href })");
        if (lang === "en") {
          assert.match(card.line, /^Your day: 3 pickers and 2 packers, \d[\d,]* orders\.$/, card.line);
          assert.ok(card.note.includes(wantClock), `the note must say the try's last order, ${wantClock}: ${card.note}`);
          assert.match(card.note, /12:24/); assert.match(card.note, /3 tries/);
        } else {
          assert.match(card.line, /피커 3명/); assert.match(card.note, new RegExp(wantClock)); assert.match(card.note, /12:24/);
        }
        assert.equal(card.key, null, "the key is read once and removed");
        assert.ok(!/warehouse-day|day=|payload/i.test(card.href), "nothing about the day in the address: " + card.href);
        // 2. the crew of the answer, the day's waves, locked
        const state = await read("({ pickers: __wms.timeline.sim.pickerCount, packers: __wms.timeline.sim.packStationCount, waves: __wms.timeline.data.waves.length, speed: document.querySelector('[data-speed]').value, locked: ['[data-pickers]', '[data-packers]', '[data-step]', '[data-release]'].map((s) => document.querySelector(s).disabled), lab: document.querySelector(\".wh_session [data-pane-tab='lab']\").hidden, disrupt: document.querySelector('[data-disruptions]').hidden })");
        assert.deepEqual([state.pickers, state.packers], [payload.scenario.pickers, payload.scenario.packers]);
        assert.equal(state.waves, payload.day.waves.length, "the sim plays the visitor's waves, not the dataset's");
        assert.equal(state.speed, "20");
        assert.deepEqual(state.locked, [true, true, true, true]);
        assert.equal(state.lab, true); assert.equal(state.disrupt, true);
        // 3. it moves; a picture of the start
        // a probe on the page's own loop: how many frames, how many updates, and what update threw
        await ev(`(() => { const t = __wms.timeline, u = t.update.bind(t); window.__upd = { calls: 0, err: null }; window.__frames = 0;
          t.update = (dt) => { window.__upd.calls++; try { return u(dt); } catch (e) { window.__upd.err = String((e && e.stack) || e).split("\\n").slice(0, 6).join(" | "); throw e; } };
          (function c() { window.__frames++; requestAnimationFrame(c); })(); })()`);
        const t0 = Number(await ev("__wms.timeline.sim.tickCount"));
        await sleep(3500);
        const t1 = Number(await ev("__wms.timeline.sim.tickCount"));
        if (!(t1 > t0)) console.error("probe: " + await ev("JSON.stringify({ upd: window.__upd, frames: window.__frames, speed: __wms.timeline.speed, paused: __wms.timeline.paused, running: __wms.timeline.running, busy: __wms.timeline.busy, manual: __wms.timeline.manualActive, hidden: document.hidden, waves: __wms.timeline.sim.waves.length, simTime: __wms.timeline.sim.simTime, note: __wms.timeline.watchNote.textContent, watch: __wms.timeline.watch.value, stopAt: __wms.timeline.recording.stopAt })"));
        assert.ok(t1 > t0, `the day does not move (${t0} -> ${t1})`);
        await shot(`${tag}-start`);
        if (width === 390 && lang === "ko") { /* both phones in the folder; the end checks run once below */ }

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
          assert.equal(Number(await ev("__wms.timeline.sim.tickCount")), end.endTick, "advance must not pass the try's end");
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
            await sleep(1500);
            assert.ok(Number(await ev("__wms.timeline.sim.tickCount")) > 0, "Replay must play the day again");
            await jump();
            assert.equal(await ev("document.querySelector('.fw_day').dataset.end"), "matched", "the second time round ends the same");
            await ev("document.querySelector('[data-play]').click()"); // Play after the end plays it again
            await sleep(800);
            assert.equal(await ev("__wms.timeline.dayEnded"), false);
            log.push("en: Reset, Replay and Play after the end each start the day again, and it ends matched again");
          }
        }
      }
    }

    // 6. a day that cannot be read: the welcome day, with one sentence why
    await size(1440);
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

    // 7. reduced motion: the day stands at its first minute under a large Play
    await media(true);
    await go(answerAt("en"));
    await ev(`localStorage.setItem('warehouse-day', ${JSON.stringify(text)})`);
    await go(dayAt("en"));
    await waitFor("!!document.querySelector('.fw_day') && !!window.__wms?.timeline", 120000);
    const still = Number(await ev("__wms.timeline.sim.tickCount"));
    await sleep(1200);
    assert.equal(Number(await ev("__wms.timeline.sim.tickCount")), still, "reduced motion: standing still");
    assert.equal(await ev("!!document.querySelector('.fw_bigplay')"), true);
    await shot("en-1440-still");
    await media(false);

    for (const e of errors) assert.fail("exception: " + String(e).split("\n")[0]);
    console.log(log.join("\n"));
    console.log("your day: the example's answer, the button, the 3D page playing the answer's try, the end equal to the payload's, Reset and Replay, a day that cannot be read, reduced motion");
  } catch (e) {
    // what the page said before it failed: the reason is usually there
    console.error("page errors before the failure:\n" + [...new Set(errors)].slice(0, 12).join("\n"));
    console.error("state: " + await ev("window.__wms ? JSON.stringify({ tick: __wms.timeline.sim.tickCount, paused: __wms.timeline.paused, running: __wms.timeline.running, ended: __wms.timeline.dayEnded }) : 'no __wms'").catch(() => "unreadable"));
    throw e;
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
