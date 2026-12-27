"use strict";
// The visitor's own room in 3D, the whole way, in a real Chrome (CI, browser job room3d; docs/design/room-in-3d.md):
//   1. the answer page: a room from the form (a garage of 2 aisles and 12 aisles from the address, the form's own first guess for the
//      example), its people button, the answer in that room; the same answer in Node (lab/tools/people.js) must be the page's, and its
//      text for the 3D page is src/ask/engine/watchDay.js's, as the page's button makes it;
//   2. the button "Watch this day in 3D" ([data-watch-day]), which the page shows in a room: one press to the 3D page (the other
//      languages and sizes by hand: the text under the key warehouse-day, then 3d/);
//   3. the 3D page: the room's own scene, the answer's crew, the card; it moves; pictures from above, following a person and walking an
//      aisle, at 1440 and 390 px in English and Korean; then the jump to the end, which must be the payload's: the try's last tick, its
//      checkpoint (endOf matched) and the card's finish;
//   4. packing at an end of the front wall (packing=left; the form has no place for it): the answer made in Node, the 3D room with its
//      tables in the left third, played to the payload's end;
//   5. the largest room the form takes (20 aisles of 30 m, 6 shelves, 40 to a shelf): what drawing it costs (draw calls, triangles, ms a frame).
// Pictures and facts.json into APPEARANCE_OUT/room3d (or scripts/e2e/out/room3d).
// Run: node scripts/e2e/room3d.js   Env: BASE_URL (default http://localhost:3001/), CHROME_PATH, APPEARANCE_OUT, LAB_TEST_JOBS (Node's trials, default 2)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { launch } = require("./cdp");
const { simulator, people, ON_SIMULATOR } = require("./addresses");

const ROOT = path.join(__dirname, "../..");
const OUT = path.join(process.env.APPEARANCE_OUT || path.join(__dirname, "out"), "room3d");
const EXAMPLE = "src/ask/examples/footwear-2023-01-12.csv";
const [PEOPLE] = require("../../lab/tools/people");
const { watchDay } = require("../../src/ask/engine/watchDay");
const { runJob, floor } = require("../../lab/lib/engine");
const { open } = require("../../lab/lib/question");
const { freeze, readTextInfo } = require("../../lab/lib/spec");
const { ownOrders } = require("../../lab/lib/orders");
const { makeDay } = require("../../src/core/session/yourDay");
const versions = (({ model, data }) => ({ model, data }))(require("../model_version"));
const JOBS = Number(process.env.LAB_TEST_JOBS || 2);

// The three rooms: in the address as the form writes it (aisles-length-width-shelves-per shelf[-unit][-where][-c carry]), or none (the form's guess).
const ROOMS = [
  { name: "garage", address: "2-4.8-1.2-4-12-m" },
  { name: "default", address: null },
  { name: "12aisles", address: "12-14.4-1.5-5-6-m-c24" },
];
// Packing at the left end of the front wall: the film's room (scripts/e2e/film_room3d.js), which holds 6 pickers and 8 packers so.
const END_ROOM = { name: "packing-left", address: "6-9.6-1.5-4-6-m", packing: "left" };
// The room the answer was asked for (ctx.room: the rooms tool's values, lab/lib/rooms.js readRoom), as the form's address writes it.
function addressOf(ctx) {
  const f = ctx.form, where = { "beside-packing": "b", fronts: "f", scattered: "s", "closed-up": "c" }[f.products];
  return [f.aisles, f.length, f.width, f.shelves, f.perShelf, ctx.unit || "m", ...(where ? [where] : []), ...(ctx.carryGiven && f.carry ? [`c${f.carry}`] : [])].join("-");
}
// The address back to the room people takes (src/ask/page.js peopleRoom, room.js decode).
function roomOf(address) {
  const x = /^(\d+)-([\d.]+)-([\d.]+)-(\d+)-(\d+)(?:-(m|ft))?(?:-([bfsuc]))?(?:-c(\d+))?$/.exec(address);
  assert.ok(x, "not a room address: " + address);
  const where = { b: "beside-packing", f: "fronts", s: "scattered", c: "closed-up" }[x[7]];
  return { aisles: +x[1], aisleLengthM: +x[2], aisleWidthM: +x[3], levels: +x[4], productsPerShelf: +x[5], ...(x[8] && { carry: +x[8] }), ...(where && { products: where }) };
}

async function run() {
  const front = people("http://localhost:3001/"), base = simulator("http://localhost:3001/");
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [], facts = { rooms: {}, largest: null, notes: [] };
  const b = await launch({ bundleOrigin: base.origin, windowSize: "1440,900",
    onEvent: (m) => { if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); } });
  const { send, ev, waitFor, sleep } = b;
  const answerAt = (lang, room) => { const u = new URL(front.href); u.searchParams.set("lang", lang); if (room) u.searchParams.set("room", room); return u.href; };
  const dayAt = (lang) => { const u = new URL(base); u.searchParams.set("lang", lang); return u.href; };
  const go = async (href) => { await send("Page.navigate", { url: href }); await sleep(300); };
  const size = (w) => send("Emulation.setDeviceMetricsOverride", { width: w, height: w === 1440 ? 900 : 844, mobile: false, deviceScaleFactor: 1 });
  const shot = async (name) => { await sleep(250); const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(s.data, "base64")); };
  const read = async (expr) => JSON.parse(await ev(`JSON.stringify(${expr})`));
  // The answer as the page's engine gives it: window.__answer, kept by a wrapper round AskEngine.ask (as scripts/e2e/ask.js keeps it).
  const done = "window.__done === true || /^(Error|This file|Something)/.test(document.getElementById('ask-head').textContent)";
  const keepAnswers = () => ev(`(() => { const e = window.AskEngine; if (e.__kept) return true; const ask = e.ask; e.__kept = true;
    e.ask = (f, o, p) => { window.__done = false; return ask(f, o, p).then((a) => { window.__answer = a; window.__done = true; return a; }, (x) => { window.__done = true; throw x; }); }; return true; })()`);
  const log = [];
  const handOver = async (lang, text) => {
    await go(answerAt(lang));
    await ev(`localStorage.setItem('warehouse-day', ${JSON.stringify(text)})`);
    await go(dayAt(lang));
    await waitFor("!!window.__room && window.__room.ready", 120000);
  };
  try {
    await size(1440);
    for (const r of ROOMS) {
      // 1. the answer page: the form's room, its people button, the answer in the room (at 1440: the room before ended at 390)
      await size(1440);
      await go(answerAt("en", r.address));
      await waitFor("!!document.getElementById('ask-app') && !!document.getElementById('ask-app').getAttribute('data-ready')", 120000);
      await waitFor("!!window.AskEngine", 60000);
      await keepAnswers();
      await ev("document.getElementById('ask-room-open').click(), true");
      await waitFor("!!document.querySelector('#ask-room .rm-people')", 60000);
      await ev("(window.__done = false, window.__answer = null, true)");
      const asked = Date.now();
      await ev("document.querySelector('#ask-room .rm-people').click(), true");
      try { await waitFor(done, 480000); } catch (e) { await shot(`${r.name}-answer-timeout`); throw e; }
      const answerSec = Math.round((Date.now() - asked) / 1000);
      const page = await read("({ decision: window.__answer && window.__answer.decision, room: window.__answer && window.__answer.ctx && window.__answer.ctx.room, head: document.getElementById('ask-head').textContent, button: !!document.querySelector('[data-watch-day]:not([hidden])'), not: document.getElementById('ask-watch-room').textContent })");
      assert.ok(page.room && page.decision, `${r.name}: no answer in the room (${page.head})`);
      page.address = addressOf(page.room); // the room the page asked, as the form writes it
      await shot(`${r.name}-answer-en-1440`);
      // the same answer in Node, and the text the page's button makes of it
      const races = [], room = roomOf(page.address);
      const answer = await PEOPLE.run({ file: EXAMPLE, room }, { baseDir: ROOT, jobs: JOBS, onRace: (i, x) => { races[i] = x; } });
      assert.equal(JSON.stringify(answer.decision), JSON.stringify(page.decision), `${r.name}: the answer in Node is not the page's`);
      const text = await watchDay({ race: races[0], answer, versions, runTrials: async (list) => ({ records: list.map((f) => runJob(f.job, f.inputs)) }) });
      const payload = JSON.parse(text);
      log.push(`${r.name}: room ${page.address}, answer in Chrome ${answerSec} s: ${page.head}; payload ${(text.length / 1000).toFixed(1)} kB, crew ${payload.scenario.pickers}+${payload.scenario.packers}, end tick ${payload.trial.endTick}`);

      // 2. the page's button in the room: one press from the answer to the 3D page, where the room is (step 3 at en 1440 checks its aisles)
      assert.ok(page.button, `${r.name}: no "Watch this day in 3D" under the answer in the room (${page.not})`);
      const left = new URL(await ev("location.href")); // the answer page's address, the room behind its #
      await ev("document.querySelector('[data-watch-day]').click()");
      await waitFor(`${ON_SIMULATOR} && !!window.__room && window.__room.ready`, 120000);
      log.push(`${r.name}: the page's own button took the day to the 3D room`);
      // "Back to the answer" is that address again, the room still behind the # (src/core/people.js; the answer page leaves it in the tab's session storage)
      const back = new URL(await ev("document.querySelector('[data-day-back]').href"));
      assert.deepEqual([back.pathname, back.hash], [left.pathname, left.hash], `${r.name}: "Back to the answer" is not the answer page's address (${back.href}, left ${left.href})`);

      const room3d = { address: page.address, answer: page.head, crew: [payload.scenario.pickers, payload.scenario.packers], endTick: payload.trial.endTick, minute: payload.trial.minute, shots: [] };
      // the first visit as the button makes it: ms from the navigation to the first picture and to the first one that moved, bytes fetched
      await waitFor("window.__room.timing && window.__room.timing.firstMoveMs !== null", 60000);
      room3d.firstVisit = await read("__room.timing");
      room3d.drawMs = await read("__room.drawMs(10)"); // a picture drawn to the end in CI's software WebGL, from above
      log.push(`${r.name}: first picture ${room3d.firstVisit.firstPictureMs} ms, first move ${room3d.firstVisit.firstMoveMs} ms, ${(room3d.firstVisit.bytes / 1000).toFixed(0)} kB fetched`);
      for (const lang of ["en", "ko"]) for (const width of [1440, 390]) {
        const tag = `${r.name}-${lang}-${width}`;
        await size(width);
        if (!(lang === "en" && width === 1440)) await handOver(lang, text);
        // 3. its own scene, the answer's crew, the card, nothing of the hall
        const seen = await read("({ facts: __room.facts(), line: document.querySelector('.fw_day .line').textContent, note: document.querySelector('.fw_day .note').textContent, key: localStorage.getItem('warehouse-day'), hall: !!document.querySelector('[data-storage], [data-pickers], .wh_session'), bar: document.querySelector('.room_bar').textContent })");
        assert.equal(seen.key, null, "the key is read once and removed");
        assert.equal(seen.hall, false, "nothing of the hall's controls in a room");
        assert.deepEqual([seen.facts.crew.pickers, seen.facts.crew.packers], room3d.crew);
        assert.equal(seen.facts.room.aisles, roomOf(page.address).aisles);
        assert.equal(seen.facts.numbers, seen.facts.room.aisles, "every aisle has its number");
        assert.ok(seen.facts.boxes > 0, "boxes on the shelves");
        assert.equal(seen.facts.lang, lang);
        if (lang === "en") assert.match(seen.line, new RegExp(`^Your day: ${room3d.crew[0]} pickers? and ${room3d.crew[1]} packers?`), seen.line);
        else assert.match(seen.line, new RegExp(`피커 ${room3d.crew[0]}명`));
        const t0 = seen.facts.tick;
        await sleep(2500);
        // it moves: CI's Chrome draws in software, a picture can take a second there, so a slow start is waited for (and written down)
        const still = Date.now();
        try { await waitFor(`__room.player.sim.tickCount > ${t0}`, 15000); } catch (e) { /* the assert says it */ }
        if (Date.now() - still > 500) log.push(`${tag}: the first move after 2.5 s and ${((Date.now() - still) / 1000).toFixed(1)} s more`);
        const t1 = Number(await ev("__room.player.sim.tickCount"));
        assert.ok(t1 > t0, `${tag}: the day does not move (${t0} -> ${t1}); the page threw: ${errors.map((e) => String(e).split("\n").slice(0, 3).join(" / ")).join(" | ") || "nothing"}`);
        await ev("__room.jump(1200), true"); // twenty minutes in: people out in the aisles
        await shot(`${tag}-over`); room3d.shots.push(`${tag}-over`);
        const over = await read("__room.facts()");
        room3d.fill = room3d.fill || {}; room3d.fill[tag] = over.fill; room3d.wider = over.wider;
        assert.ok(over.fill && (over.fill[0] >= 0.7 || over.fill[1] >= 0.8), `${tag}: from above the room takes only ${JSON.stringify(over.fill)} of the picture`);
        // following a person (docs/design/room-in-3d.md): one picture with somebody at the packing tables, one in the cross way in front of
        // the shelves, one inside an aisle; the day stands still for the picture, so the person is still there when it is taken
        room3d.follow = room3d.follow || {};
        for (const zone of ["table", "cross", "aisle"]) {
          let k = -1;
          for (let i = 0; i < 120 && k < 0; i++) { k = (await read("__room.zones()")).indexOf(zone); if (k < 0) await ev("__room.jump(6), true"); }
          if (k < 0) { log.push(`${tag}: nobody ${zone === "table" ? "at the tables" : zone === "cross" ? "in the cross way" : "in an aisle"} for 12 minutes of the day`); continue; }
          await ev(`__room.pause(true), __room.view('follow', ${k}), true`); await sleep(400);
          await shot(`${tag}-follow-${zone}`); room3d.shots.push(`${tag}-follow-${zone}`);
          const fol = await read("__room.facts()");
          room3d.follow[`${tag}-${zone}`] = { who: k, gap: fol.followGap, clear: fol.followClear, zone: fol.followZone };
          // near enough to see the hands, and the person and the label over the head below the header and the card (at 390 px the card covered them, run 52080260045)
          assert.ok(fol.followGap !== null && fol.followGap < 6, `${tag}: following, the camera is ${fol.followGap} m from the person`);
          assert.ok(fol.followClear !== null && fol.followClear > 0, `${tag}: following, the label over the person is ${fol.followClear} px under the header or the card`);
          await ev("__room.pause(false), true");
        }
        // the camera keeps up with the person it follows while the day plays at 20 times (8 % a frame left it metres behind)
        await ev("__room.view('follow', 0), true"); await sleep(600);
        const gap = await read("__room.facts().followGap");
        assert.ok(gap !== null && gap < 6, `${tag}: following while the day plays, the camera is ${gap} m from the person`);
        await ev(`__room.view('aisle', ${Math.floor(seen.facts.room.aisles / 2)}), true`); await sleep(1500);
        await shot(`${tag}-aisle`);
        await ev("__room.view('over'), true");
        if (width === 1440) {
          // the jump to the end: the payload's last tick, its checkpoint, the card's finish
          for (let i = 0; i < 200 && !(await ev("!!__room.end")); i++) await ev("__room.jump(1800), true");
          const end = await read("({ end: __room.end, tick: __room.player.sim.tickCount, card: document.querySelector('.fw_day').dataset.end, line: document.querySelector('.fw_day .line').textContent, facts: __room.facts() })");
          assert.ok(end.end, `${tag}: the day never reached its end`);
          assert.equal(end.tick, payload.trial.endTick, `${tag}: the end tick`);
          assert.equal(end.end.matched, true, `${tag}: the 3D room did not end where the answer's try ended: ${end.line}`);
          assert.equal(end.card, "matched");
          assert.equal(end.end.minute, payload.trial.minute);
          if (end.end.clock) assert.ok(end.line.includes(end.end.clock), `the finish says ${end.end.clock}: ${end.line}`);
          await ev("__room.jump(600), true");
          assert.equal(Number(await ev("__room.player.sim.tickCount")), payload.trial.endTick, "the player must not pass the try's end");
          await shot(`${tag}-end`);
          room3d[`end-${lang}`] = { tick: end.tick, clock: end.end.clock, minute: end.end.minute, boxesLeft: end.facts.boxes, drawCalls: end.facts.drawCalls, triangles: end.facts.triangles };
          log.push(`${tag}: end at tick ${end.tick} (${end.end.clock || "minute " + end.end.minute}), matched`);
        }
        await ev("__room.stop(), true");
      }
      facts.rooms[r.name] = room3d;
    }

    // 4. packing at an end of the front wall (command line only: the form draws it in the middle), the answer made in Node as the page's
    //    button makes it, then the 3D room: the tables in the left third, the answer's crew, the end equal to the payload's
    await size(1440);
    {
      const races = [], room = { ...roomOf(END_ROOM.address), packing: END_ROOM.packing };
      const answer = await PEOPLE.run({ file: EXAMPLE, room }, { baseDir: ROOT, jobs: JOBS, onRace: (i, x) => { races[i] = x; } });
      const text = await watchDay({ race: races[0], answer, versions, runTrials: async (list) => ({ records: list.map((f) => runJob(f.job, f.inputs)) }) });
      const payload = JSON.parse(text), crew = [payload.scenario.pickers, payload.scenario.packers];
      assert.equal(payload.floor.packing, "front-" + END_ROOM.packing, "the payload says where packing stands");
      await handOver("en", text);
      const seen = await read("__room.facts()");
      assert.equal(seen.room.packing, "front-" + END_ROOM.packing);
      assert.deepEqual([seen.crew.pickers, seen.crew.packers], crew);
      assert.equal(seen.tables.length, crew[1], "one table for each packer");
      assert.ok(seen.tables.every((z) => z < 1 / 3), `packing at the left: the tables stand at ${JSON.stringify(seen.tables)} of the room's width`);
      await ev("__room.jump(1200), true"); await shot(`${END_ROOM.name}-en-1440-over`);
      for (let i = 0; i < 200 && !(await ev("!!__room.end")); i++) await ev("__room.jump(1800), true");
      const end = await read("({ end: __room.end, tick: __room.player.sim.tickCount, facts: __room.facts() })");
      assert.ok(end.end && end.end.matched, `${END_ROOM.name}: the 3D room did not end where the answer's try ended`);
      assert.equal(end.tick, payload.trial.endTick);
      await shot(`${END_ROOM.name}-en-1440-end`);
      facts.rooms[END_ROOM.name] = { address: END_ROOM.address, packing: seen.room.packing, answer: answer.text.split("\n").find((l) => /picker/.test(l)) || null, crew, tables: seen.tables, endTick: end.tick,
        "end-en": { tick: end.tick, clock: end.end.clock, minute: end.end.minute, drawCalls: end.facts.drawCalls, triangles: end.facts.triangles } };
      log.push(`${END_ROOM.name}: room ${END_ROOM.address} packing ${END_ROOM.packing}, crew ${crew.join("+")}, tables at ${seen.tables.join(", ")} of the width, end at tick ${end.tick}, matched`);
      await ev("__room.stop(), true");
    }

    // 5. the largest room: what drawing it costs
    await size(1440);
    const big = { aisles: 20, aisleLengthM: 30, aisleWidthM: 2.4, levels: 6, productsPerShelf: 40 };
    const q = open(readTextInfo(EXAMPLE, ROOT), { file: EXAMPLE, room: big }, null), day = q.forDay(q.asks[0]);
    const dayFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "room3d-")), "day.csv");
    fs.writeFileSync(dayFile, day.text);
    const { job, inputs } = freeze({ ...q.base(dayFile, day, { packers: 2 }), pickers: 6, seed: 1 }, ROOT);
    const record = runJob(job, inputs), { warehouse } = floor(job, inputs);
    const bigText = makeDay({ job, inputs, orders: ownOrders(job, inputs, warehouse), record, versions, origin: day.origin });
    await handOver("en", bigText);
    await waitFor("window.__room.timing && window.__room.timing.firstMoveMs !== null", 60000);
    const bigVisit = await read("__room.timing");
    await ev("__room.jump(1200), true");
    const cost = await read(`(() => { const r = __room.renderer, t0 = performance.now(); for (let i = 0; i < 30; i++) __room.view('over'); const ms = (performance.now() - t0) / 30; return { ...__room.facts(), msPerFrame: +ms.toFixed(1) }; })()`);
    cost.drawMs = await read("__room.drawMs(5)");
    await shot("largest-en-1440-over");
    await ev("__room.view('aisle', 10), true"); await sleep(1200); await shot("largest-en-1440-aisle");
    facts.largest = { room: cost.room, shelves: cost.shelves, products: cost.products, boxes: cost.boxes, drawCalls: cost.drawCalls, triangles: cost.triangles, msPerFrame: cost.msPerFrame, drawMs: cost.drawMs, firstVisit: bigVisit, payloadKB: +(bigText.length / 1000).toFixed(1) };
    log.push(`largest: ${JSON.stringify(facts.largest)}`);
    facts.notes.push("msPerFrame: CI's Chrome without a GPU (software WebGL), 30 renders of the view from above; a visitor's GPU draws it far faster.");

    for (const e of errors) assert.fail("exception: " + String(e).split("\n")[0]);
    fs.writeFileSync(path.join(OUT, "facts.json"), JSON.stringify(facts, null, 1));
    console.log(log.join("\n"));
    console.log("room in 3D: the form's room, the answer, the button (or its steps), the 3D room playing the answer's try, the end equal to the payload's; three rooms, two languages, 1440 and 390; packing at the left end; the largest room's cost");
  } finally { await b.close(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
