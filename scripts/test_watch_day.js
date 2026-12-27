"use strict";
// "Watch this day in 3D", the answer page's side and the 3D page's reading of it, in Node (docs/design/see-your-day.md):
//   1. days/example.json is what the example answer gives (src/ask/make/day.js), is read by readDay as this build's, floors to the hall of the 3D page,
//      and the sim built from it plays to the try's end with the checkpoint (endOf matched), at the minute the page says;
//   2. watchDay, the function the answer page calls for a file of its own, gives the same text from a race and a trials runner (no browser);
//   3. keepDay leaves the text under the key, and says so when the browser keeps nothing; the 3D page's takeDay reads it once, removes it, and never
//      throws: no key, a damaged one, another version, a day of another floor;
//   4. the card says whose day it is and what the answer said, in both languages, and at the end the claim only when it matched.
// One simulator process, about 1 min CPU.   node scripts/test_watch_day.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const { readDay, endOf } = require("../src/core/session/yourDay");
const { Recording, playTo } = require("../src/core/session/recording");
const { create } = require("./session");
const { watchDay, keepDay, KEY } = require("../src/ask/engine/watchDay");
const { build } = require("../src/ask/make/day");
const own = require("../src/core/OwnDay");
const { setLang, t } = require("../src/core/words");
const { model, data } = require("./model_version");
const versions = { model, data };
const failures = [];
const check = (name, fn) => { try { fn(); console.log("ok   " + name); } catch (e) { failures.push(name); console.log("FAIL " + name + "\n     " + String(e.message).split("\n").slice(0, 6).join("\n     ")); } };
const checkAsync = async (name, fn) => { try { await fn(); console.log("ok   " + name); } catch (e) { failures.push(name); console.log("FAIL " + name + "\n     " + String(e.message).split("\n").slice(0, 6).join("\n     ")); } };
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), m }; };

(async () => {
  setLang("en"); // Node's default is Korean
  const text = fs.readFileSync(path.join(ROOT, "src/ask/days/example.json"), "utf8");
  const seen = readDay(text, versions);
  check("example.json is the example answer's try, made again", () => assert.equal(build() + "\n", text.replace(/\r\n/g, "\n")));
  check("readDay takes it as this build's, for the hall", () => {
    assert.ok(seen.ok, seen.sentence);
    assert.equal(seen.initial.strategy, "CLASS-BASED");
    assert.equal(own.floorOf(seen), "FOOTWEAR-CLASS-BASED");
    assert.equal(own.ordersIn(seen), seen.day.waves.reduce((n, w) => n + w[3].length, 0));
    assert.ok(own.ordersIn(seen) > 100);
  });
  // played as the 3D page plays it: loadScenario's playTo to tick 0, then advance in frames to the try's end (Replay.js)
  check("the sim built from it ends on the try's last tick, as the answer's try", () => {
    const sim = create(seen.initial, seen.day), rec = new Recording(sim, seen.initial.strategy);
    rec.commands = playTo(sim, seen.file, 0).commands;
    rec.stopAt = seen.file.endTick;
    while (sim.tickCount < seen.file.endTick) rec.advance(sim, 0.25 * 40, false);
    const end = endOf(sim, seen);
    assert.equal(end.matched, true);
    assert.equal(end.pickers, 3); assert.equal(end.packers, 2);
    assert.match(end.clock, /^\d\d:\d\d$/);
    assert.equal(end.said.tries, 3);
    console.log(`     the try: last order packed ${end.clock}; the answer: ${end.said.mean} (${end.said.lo} to ${end.said.hi}) over ${end.said.tries} tries`);
  });

  await checkAsync("watchDay from a race and a trials runner gives the same text", async () => {
    const { freeze, readTextInfo } = require("../lab/lib/spec");
    const { floor, runJob } = require("../lab/lib/engine");
    const { open } = require("../lab/lib/question");
    const { raceOf } = require("../lab/lib/race");
    const answer = JSON.parse(fs.readFileSync(path.join(ROOT, "src/ask/answers/cli/example.json"), "utf8")), plan = raceOf(answer);
    const FILE = "src/ask/examples/footwear-2023-01-12.csv", { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
    const q = open(readTextInfo(FILE, ROOT), { file: FILE }, warehouse), day = q.forDay(q.asks[0]);
    const frozen = plan.crews.map((c) => freeze({ ...q.base(FILE, day, { packers: plan.packers }), pickers: c.pickers, packers: c.packers, seed: plan.seed }, ROOT));
    let asked = null;
    const got = await watchDay({ race: { plan, day, frozen }, answer, versions, runTrials: async (list) => { asked = list; return { records: list.map((f) => runJob(f.job, f.inputs)) }; } });
    assert.equal(got + "\n", text.replace(/\r\n/g, "\n"));
    assert.equal(asked.length, 1, "only the crew to watch is run");
    assert.equal(asked[0].job.pickers, plan.answer);
    await assert.rejects(() => watchDay({ race: null, answer, versions, runTrials: async () => ({ records: [] }) }), /no answer/);
    await assert.rejects(() => watchDay({ race: { plan, day, frozen }, answer, versions, pickers: 99, runTrials: async () => ({ records: [] }) }), /not one the answer tried/);
  });

  check("keepDay leaves the text under the key, and says so when it cannot", () => {
    const s = store();
    assert.deepEqual(keepDay(text, s), { ok: true });
    assert.equal(s.m.get(KEY), text);
    const full = { setItem() { throw new Error("QuotaExceededError"); } };
    assert.deepEqual(keepDay(text, full), { ok: false, why: "blocked" });
  });

  check("the answer page's own copy of the key is the key (page.js is a plain script and cannot require it)", () => {
    const page = fs.readFileSync(path.join(__dirname, "../src/ask/watch.js"), "utf8"), engine = fs.readFileSync(path.join(__dirname, "../src/ask/engine/index.js"), "utf8");
    assert.ok(page.includes(`const DAY_KEY = ${JSON.stringify(KEY)};`), "src/ask/watch.js DAY_KEY is not " + KEY);
    assert.ok(/AskEngine = \{[^}]*\bcanWatch\b[^}]*\bwatch\b/.test(engine), "AskEngine has no canWatch and watch");
  });

  check("Back to the answer: the address the answer page left (its room behind the #) in this page's language, else the plain people page", () => {
    const { ANSWER_KEY, answerAddress, peopleAddress } = require("../src/core/people"), here = "http://site.test/sub/?lang=en", kept = (v) => ({ getItem: (k) => (k === ANSWER_KEY ? v : null) });
    assert.ok(fs.readFileSync(path.join(ROOT, "src/ask/watch.js"), "utf8").includes(`const ANSWER_KEY = ${JSON.stringify(ANSWER_KEY)};`), "src/ask/watch.js ANSWER_KEY is not " + ANSWER_KEY);
    assert.equal(peopleAddress(), "ask/?lang=en");
    assert.equal(answerAddress(kept("http://site.test/sub/ask/?lang=ko#room=abc"), here), "http://site.test/sub/ask/?lang=en#room=abc");
    assert.equal(answerAddress(kept("http://site.test/sub/ask/#room=abc"), here), "http://site.test/sub/ask/?lang=en#room=abc");
    for (const other of [null, "", "http://elsewhere.test/sub/ask/#room=abc", "http://site.test/sub/other/", "http://site.test/ask/", "javascript:alert(1)"]) assert.equal(answerAddress(kept(other), here), "ask/?lang=en", String(other));
    assert.equal(answerAddress({ getItem() { throw new Error("SecurityError"); } }, here), "ask/?lang=en");
    assert.equal(answerAddress(null, here), "ask/?lang=en");
  });

  check("takeDay reads it once and removes it; it never throws", () => {
    const s = store({ [KEY]: text });
    const a = own.takeDay(s, versions);
    assert.equal(a.ok, true); assert.equal(a.depot, "FOOTWEAR-CLASS-BASED");
    assert.equal(s.m.has(KEY), false, "removed after reading");
    assert.deepEqual([own.takeDay(s, versions).ok, own.takeDay(s, versions).why], [false, "none"]);
    const why = (value, build = versions) => { const r = own.takeDay(store(value === undefined ? {} : { [KEY]: value }), build); return r.ok ? "ok" : r.why; };
    assert.equal(why(undefined), "none");
    assert.equal(why("{not json"), "damaged");
    assert.equal(why(text.slice(0, 500)), "damaged");
    assert.equal(why(text, { model: "other", data }), "version");
    assert.equal(why(text, { model, data: "other" }), "version");
    assert.equal(why(JSON.stringify({ ...JSON.parse(text), format: "warehouse-day/2" })), "format");
    assert.equal(why("x".repeat(2000001)), "size");
    const blocked = { getItem() { throw new Error("SecurityError"); } };
    assert.equal(own.takeDay(blocked, versions).why, "none");
    const other = JSON.parse(text); other.scenario = { ...other.scenario, strategy: "RANDOM" };
    assert.notEqual(why(JSON.stringify(other)), "ok", "a day of a floor the page cannot show is not opened");
    assert.equal(own.cannot({ ok: false, why: "none" }), "");
    assert.match(own.cannot({ ok: false, why: "version" }), /another version/);
  });

  // the card: DOM-free parts only need a document; a minimal stand-in
  const el = () => { const e = { children: [], dataset: {}, attrs: {}, hidden: false, className: "", textContent: "", append(...k) { this.children.push(...k); }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } }; return e; };
  global.document = { createElement: el };
  for (const lang of ["en", "ko"]) {
    check(`the card says whose day it is and what the answer said (${lang})`, () => {
      setLang(lang);
      const card = own.dayCard(seen, { again() {} }), [, line, note] = card.element.children;
      assert.match(line.textContent, /3/); assert.match(line.textContent, /2/);
      assert.ok(line.textContent.includes(own.ordersIn(seen).toLocaleString(lang === "ko" ? "ko-KR" : "en-US")), line.textContent);
      assert.match(note.textContent, /\d\d:\d\d/);
      assert.match(note.textContent, new RegExp(String(seen.said.tries)));
      assert.doesNotMatch(note.textContent, /day\./, "a key name where a sentence should be");
      card.finish({ matched: true, clock: "12:22", minute: 285, said: { mean: "12:24", lo: "12:17", hi: "12:32", meanMin: 287, loMin: 280, hiMin: 295, tries: 3 } });
      assert.equal(card.element.dataset.end, "matched"); assert.match(line.textContent, /12:22/); assert.match(note.textContent, /12:24/);
      card.finish({ matched: false, clock: "12:30", minute: 293, said: null });
      assert.equal(card.element.dataset.end, "mismatch"); assert.doesNotMatch(line.textContent, /12:30/, "no claim when it did not match"); assert.equal(note.textContent, "");
    });
  }
  // ---- the third answer, "Why are we late?": "Show me in 3D" opens the same kind of day from a moment
  const whyText = fs.readFileSync(path.join(ROOT, "src/ask/days/why.json"), "utf8"), whyCli = JSON.parse(fs.readFileSync(path.join(ROOT, "src/ask/answers/cli/why.json"), "utf8"));
  const whySeen = readDay(whyText, versions), peak = whyCli.decision.stretch.peak;
  check("days/why.json is the why answer's try made again, with the moment inside its stretch", () => {
    const { buildWhy } = require("../src/ask/make/whyday");
    assert.equal(buildWhy({ file: "src/ask/examples/footwear-2023-01-12.csv", answer: whyCli, deadline: "12:30" }) + "\n", whyText.replace(/\r\n/g, "\n"));
    assert.ok(whySeen.ok, whySeen.sentence);
    assert.deepEqual(whySeen.crew, { pickers: whyCli.ctx.question.pickers, packers: whyCli.ctx.question.packers });
    assert.deepEqual([whySeen.moment.kind, whySeen.moment.place, whySeen.moment.tick, whySeen.moment.deadline], ["start", null, peak.tick, whyCli.ctx.question.deadlineMin]);
    const s = whyCli.decision.stretch;
    assert.ok(peak.sec >= s.fromSec && peak.sec <= s.toSec, "the moment is inside the stretch");
    assert.equal(seen.moment, null, "an old payload has no moment and opens as before");
  });
  check("at the moment the sim counts what waits, and the day goes on to the try's end as the answer's try", () => {
    const sim = create(whySeen.initial, whySeen.day), rec = new Recording(sim, whySeen.initial.strategy);
    const t0 = process.hrtime.bigint();
    rec.commands = playTo(sim, whySeen.file, whySeen.moment.tick).commands;
    const sec = Number(process.hrtime.bigint() - t0) / 1e9;
    assert.equal(sim.tickCount, whySeen.moment.tick);
    const now = own.momentNow(sim, whySeen.moment, null);
    // the lab counted the late orders that wait at once; the sim counts every order that waits, which are at least those
    assert.ok(now.count >= peak.count, `${now.count} orders wait in the sim, the lab's late ones were ${peak.count}`);
    assert.equal(now.out, now.of, "both pickers are out when orders wait for a picker");
    for (const lang of ["en", "ko"]) { setLang(lang); const line = own.momentSentence(whySeen, now); assert.ok(line.includes(String(now.count)) && /\d\d:\d\d/.test(line) && !/day\./.test(line), line); console.log(`     ${lang}: ${line}`); }
    setLang("en");
    console.log(`     played to the moment (tick ${whySeen.moment.tick} of ${whySeen.file.endTick}) in ${sec.toFixed(1)} s of this Node`);
    rec.stopAt = whySeen.file.endTick;
    while (sim.tickCount < whySeen.file.endTick) rec.advance(sim, 0.25 * 40, false);
    assert.equal(endOf(sim, whySeen).matched, true, "the day shown from the moment ends where the answer's try ended");
  });
  check("a moment that is not inside the try is not opened", () => {
    const bad = (m) => readDay(JSON.stringify({ ...JSON.parse(whyText), moment: m }), versions);
    assert.equal(bad({ tick: whySeen.file.endTick, kind: "start", place: null, deadline: null }).ok, false);
    assert.equal(bad({ tick: 5, kind: "roof", place: null, deadline: null }).ok, false);
    assert.equal(bad({ tick: 5, kind: "aisle", place: 7, deadline: null }).ok, false);
    assert.equal(bad({ tick: 5, kind: "aisle", place: "A-12", deadline: null }).ok, true);
  });
  for (const lang of ["en", "ko"]) {
    check(`the card of a day with a moment says from when, what the answer found, how far it is and what waits (${lang})`, () => {
      setLang(lang);
      const card = own.dayCard(whySeen, { again() {} }), [, line, note, see] = card.element.children;
      assert.match(line.textContent, /\d\d:\d\d/); assert.match(note.textContent, /12:30/);
      assert.doesNotMatch(line.textContent + note.textContent, /day\./, "a key name where a sentence should be");
      card.seeking(0.43); assert.equal(see.hidden, false); assert.match(see.textContent, /43/);
      card.seen({ kind: "start", count: 31, out: 2, of: 2, busy: 0, place: null }); assert.match(see.textContent, /31/);
      card.finish({ matched: true, clock: "14:54", minute: 440, said: null }); assert.equal(see.hidden, true);
      // the camera sentence only where the camera follows a picker
      assert.doesNotMatch(note.textContent, lang === "en" ? /press 1/ : /1번 키/);
      const follows = own.dayCard(whySeen, { again() {}, follows: true }).element.children[2];
      assert.match(follows.textContent, lang === "en" ? /press 1 for the whole floor/ : /1번 키/);
      const plain = own.dayCard(seen, { again() {}, follows: true }).element.children[2];
      assert.match(plain.textContent, lang === "en" ? /press 1 for the whole floor/ : /1번 키/);
    });
  }
  setLang("en");
  if (failures.length) { console.log(`\n${failures.length} failed: ${failures.join("; ")}`); process.exit(1); }
  console.log("\nwatch day: all passed");
})().catch((e) => { console.error(e); process.exit(1); });
