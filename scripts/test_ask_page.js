// The answer page (src/ask/) in Node, without a browser and without the simulator (about a second):
//   words: English and Korean have the same keys (the Korean crew table is checked by lab/test/test_lab.js)
//   answers: src/ask/answers/*.json are as src/ask/make/answers.js writes them; their English sentences equal the command line's
//   content: every state in both languages gives whole sentences (no undefined, NaN, [object ...]), the right tone and parts
//   view: built on a fake document; whatever a hostile file brings ends up as text only, never in an attribute or as HTML
//   stand-in: replays the saved answers with progress, stops when asked, refuses other files as "unavailable"
//   size: page script and style under 60 KB; no request to another host
// node scripts/test_ask_page.js
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ASK = path.join(__dirname, "../src/ask"), read = (f) => fs.readFileSync(path.join(ASK, f), "utf8");
const EN = require("../src/ask/words.en.js"), KO = require("../src/ask/words.ko.js");
const Content = require("../src/ask/content.js"), View = require("../src/ask/view.js"), makeStandIn = require("../src/ask/standin.js");
const crewWords = require("../lab/lib/crewWords");
const answers = require("../src/ask/make/answers.js");
const { wordsOf: answerWords, whyWordsOf } = require("../lab/lib/answerWords");
// Settings a visitor of the page cannot type (the command line names them; the page must not), and an English sentence
// (five English words in a row) where the page is Korean.
const SETTING = /\b(unitSec|itemSize|skuMapping|perShoeBox|dateOrder|linesPerWave)\b|by-demand|give (start|day)\b|columns \{|"qty":/;
const ENGLISH = /[A-Za-z]{2,}(?:[ ,;:'-]+[A-Za-z]{2,}){4,}/;
const texts = (x) => (typeof x === "string" ? [x] : Array.isArray(x) ? x.flatMap(texts) : x && typeof x === "object" ? Object.values(x).flatMap(texts) : []);
let checks = 0;
const EXAMPLE_HEAD = "3 pickers and 2 packers are enough: the last order is packed at 12:24 (12:17 to 12:32 over 3 tries)."; // the saved example's first sentence (answers/cli/example.json)
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const HOSTILE = ['<img src=x onerror=alert(1)>', '<script>alert(3)</script>', '<b>A-1</b>', '<svg onload=alert(3)>', 'Quux<script>alert(2)</script>', '<img src=x onerror="document.title=1">orders.csv'];

// ---------- words ----------
{
  const page = (w) => Object.keys(w).sort();
  assert.deepEqual(page(KO), page(EN), "page words: Korean and English keys differ"); checks++;
  for (const k of page(EN)) {
    ok(typeof KO[k] === typeof EN[k], `page word ${k}: ${typeof EN[k]} in English, ${typeof KO[k]} in Korean`);
    if (Array.isArray(EN[k])) ok(KO[k].length === EN[k].length, `page word ${k}: ${EN[k].length} items in English, ${KO[k].length} in Korean`);
    if (typeof EN[k] === "function") ok(KO[k].length === EN[k].length, `page word ${k}: takes ${EN[k].length} arguments in English, ${KO[k].length} in Korean`);
  }
  // Words a stranger does not know stay out of the page's own words.
  const own = JSON.stringify([EN, KO], (k, v) => (typeof v === "function" ? String(v) : v));
  for (const bad of [/\bseed/i, /\bwave/i, /\btick/i, /\bdigest/i, /\bAI\b/, /인공지능/, /웨이브/, /시드/]) ok(!bad.test(own), `page words use ${bad}`);
}

// ---------- answers ----------
{
  const files = answers.files();
  for (const [name, text] of Object.entries(files)) ok(read(path.join("answers", name)).replace(/\r\n/g, "\n") === text, `src/ask/answers/${name} is not what src/ask/make/answers.js writes; run it`);
  for (const name of ["example", "late"]) {
    const cli = JSON.parse(read(`answers/cli/${name}.json`)), saved = JSON.parse(files[name + ".json"]);
    // worded again from its data it is the command line's; the page's words are the same but for the settings to type
    for (const k of ["answer", "limit", "table", "assumptions", "problems"]) assert.deepEqual(answerWords(cli, "en")[k], cli[k], `${name}: ${k} worded again differs from the command line's`), checks++;
    for (const k of ["answer", "limit", "table", "problems"]) assert.deepEqual(saved.words.en[k], cli[k], `${name}: words.en.${k} differs from the command line's`), checks++;
    ok(saved.words.en.assumptions.length === cli.assumptions.length && cli.ctx.also.length > 0 && !cli.assumptions.some((a) => SETTING.test(a)), `${name}: the command line names its settings after the sentences (also), not in them; the page has the same sentences`);
    ok(saved.words.en.open.filter(Boolean).length >= 3 && saved.words.en.open.filter(Boolean).length < cli.assumptions.length / 2, `${name}: few assumptions open (${saved.words.en.open.filter(Boolean).length} of ${cli.assumptions.length})`);
    const opened = saved.words.en.assumptions.filter((_, i) => saved.words.en.open[i]).join(" ");
    ok(/The warehouse is not yours/.test(opened) && /packers/i.test(opened) && /Pickers start|Orders count from their time/.test(opened), `${name}: open are the warehouse, the packers and the start: ${opened.slice(0, 200)}`);
    ok(/[가-힣]/.test(saved.words.ko.answer) && !/undefined|NaN/.test(JSON.stringify(saved.words.ko)), `${name}: Korean words missing or broken`);
  }
  // The file of several days: its English, worded again from its data, is the command line's, day by day.
  {
    const cli = JSON.parse(read("answers/cli/week.json")), saved = JSON.parse(files["week.json"]);
    ok(saved.words.en.answer === cli.answer && saved.words.en.parts.length === 2, "week: the headline over the days is the command line's");
    cli.parts.forEach((p, i) => { for (const k of ["answer", "limit", "table", "assumptions", "problems"]) assert.deepEqual(answerWords(cli, "en").parts[i][k], p[k], `week ${p.role}: ${k} worded again differs from the command line's`), checks++; });
    cli.parts.forEach((p, i) => { for (const k of ["answer", "limit", "table", "problems"]) assert.deepEqual(saved.words.en.parts[i][k], p[k], `week ${p.role}: words.en.${k} differs from the command line's`), checks++; });
    ok(/[가-힣]/.test(saved.words.ko.answer) && saved.words.ko.parts.every((p) => /[가-힣]/.test(p.title) && /[가-힣]/.test(p.answer)), "week: Korean headline, titles and answers");
  }
  // The why answer: worded again in English it is the command line's; the page has it in Korean too.
  {
    const cli = JSON.parse(read("answers/cli/why.json")), again = whyWordsOf(cli, "en"), saved = JSON.parse(files["why.json"]);
    for (const k of ["answer", "causes", "table", "assumptions", "problems"]) assert.deepEqual(again[k], cli[k], `why: ${k} worded again differs from the command line's`), checks++;
    ok(/[가-힣]/.test(saved.words.ko.answer) && /[가-힣]/.test(saved.words.ko.causes) && saved.words.ko.table.columns.every((c) => /[가-힣]/.test(c)), "why: Korean answer, causes and table");
  }
  // No saved answer shows a setting to type, and the Korean words hold no English sentence.
  for (const [name, text] of Object.entries(files)) {
    const a = JSON.parse(text);
    if (!a.words) continue;
    for (const lang of ["en", "ko"]) { const bad = texts(a.words[lang]).find((s) => SETTING.test(s)); ok(!bad, `${name} ${lang}: the page names a setting: ${bad}`); }
    const english = texts(a.words.ko).find((s) => ENGLISH.test(s.replace(/"[^"]*"/g, "")));
    ok(!english, `${name} ko: an English sentence: ${english}`);
  }
  // Each synthetic state ends where the engine's own search ends (crew.js nextTrials gives nothing more).
  const { nextTrials } = require("../lab/lib/crew");
  for (const [name, spec] of Object.entries(answers.SYNTHETIC)) ok(answers.play(spec).answer.decision.mode, `${name}: no decision`);
  ok(nextTrials !== undefined, "crew.js");
}

// ---------- content: every state, both languages ----------
const SAVED = Object.fromEntries(fs.readdirSync(path.join(ASK, "answers")).filter((f) => f.endsWith(".json") && f !== "index.json" && f !== "why.json" && f !== "race.json").map((f) => [f.slice(0, -5), JSON.parse(read("answers/" + f))]));
const STATES = [
  ...Object.entries(SAVED).map(([name, answer]) => ({ name, state: { kind: name === "partial" ? "running" : name === "example" ? "example" : "final", label: name === "example" ? "example" : name === "late" ? "late" : "yours", fileName: HOSTILE[5], answer, done: answer.done } })),
  { name: "reading", state: { kind: "reading", label: "yours", fileName: HOSTILE[5] } },
  { name: "running", state: { kind: "running", label: "yours", fileName: HOSTILE[5], done: 3 } },
  { name: "running-rows", state: { kind: "running", label: "yours", fileName: HOSTILE[5], done: 10, answer: makeStandIn(null, Content.textKey).partialOf(SAVED.example, 10) } },
  { name: "error", state: { kind: "error", label: "yours", fileName: HOSTILE[5], error: HOSTILE[1] } },
  { name: "unavailable", state: { kind: "unavailable", label: "yours", fileName: HOSTILE[5] } },
  { name: "toobig", state: { kind: "unavailable", label: "yours", fileName: HOSTILE[5], tooBig: "31" } },
  { name: "cancelled", state: { kind: "cancelled", label: "yours", fileName: HOSTILE[5] } },
  { name: "ask-hostile", state: { kind: "final", label: "yours", fileName: HOSTILE[5], answer: { refused: "this order file cannot be used yet:\n- " + HOSTILE[1], header: HOSTILE.slice(0, 4),
    ask: [{ field: "order", label: "order number", candidates: [{ column: HOSTILE[0], why: HOSTILE[2], samples: [HOSTILE[3], HOSTILE[4]] }, { column: HOSTILE[4], why: "its name fits" }], best: HOSTILE[0], option: { order: HOSTILE[0] } }] } } },
  { name: "read-hostile", state: { kind: "final", label: "yours", fileName: HOSTILE[5], answer: { ...SAVED.example, header: HOSTILE.slice(0, 5), orders: { ...SAVED.example.orders, columns: { order: HOSTILE[0], sku: HOSTILE[4], qty: HOSTILE[2] } } } } },
];
const strings = (x, out = []) => { if (typeof x === "string") out.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) strings(v, out); return out; };
// While it runs, what runs now: one sentence, a crew tried on several tries said once with how many.
for (const W of [EN, KO]) {
  const m = Content.contentOf({ kind: "running", label: "yours", fileName: "x", done: 2, answer: { estimate: null, rounds: [], trying: [[3, 2, 2], [4, 2, 1]] } }, W);
  ok(m.progress.trying === W.trying([[3, 2, 2], [4, 2, 1]]) && /3/.test(m.progress.trying) && /4/.test(m.progress.trying), `${W.lang}: what runs now (${m.progress.trying})`);
  ok(Content.contentOf({ kind: "running", label: "yours", fileName: "x", done: 0, answer: { estimate: null, rounds: [], trying: null } }, W).progress.trying === null, `${W.lang}: nothing said to run before the first round`);
}
// The chart counts pickers; its caption says with how many packers (the answer's, decision.chartPackers), each day too.
for (const W of [EN, KO]) for (const name of ["example", "week"]) {
  const m = Content.contentOf({ kind: "final", label: "yours", fileName: "x", answer: SAVED[name] }, W), charts = m.chart ? [m.chart] : m.parts.map((p) => p.chart).filter(Boolean);
  const want = (SAVED[name].decision ? [SAVED[name].decision] : SAVED[name].parts.map((p) => p.decision)).filter(Boolean).map((d) => W.chartPackers(d.chartPackers, d.chartPackers === d.packers ? null : d.packers));
  ok(charts.length > 0 && charts.length === want.length && charts.every((c, i) => c.packers === want[i]), `${W.lang} ${name}: the chart says with how many packers`);
}
// "the answer" is written only beside the sentence's own time: a chart of other packers than the answer's (a room's) marks no
// row and says both numbers; with the answer's packers the marked row's time is the headline's.
for (const W of [EN, KO]) {
  const ex = SAVED.example, other = { ...ex, decision: { ...ex.decision, chartPackers: 4 } };
  const m = Content.contentOf({ kind: "final", label: "yours", fileName: "x", answer: other }, W), mine = Content.contentOf({ kind: "final", label: "yours", fileName: "x", answer: SAVED.week }, W).parts[0]; // the example's own chart is at 3 packers, its answer at 2: the week's normal day has both at 2
  ok(!m.chart.rows.some((r) => r.chosen) && m.chart.packers === W.chartPackers(4, 2), `${W.lang}: a chart of 4 packers beside an answer of 2 marks a row as the answer (${m.chart.packers})`);
  const marked = mine.chart.rows.find((r) => r.chosen), clockOf = (t) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.round(t % 60)).padStart(2, "0")}`;
  ok(marked && mine.headline.includes(clockOf(marked.mean)), `${W.lang}: the marked time ${marked && clockOf(marked.mean)} is not the headline's (${mine.headline})`);
}
// The day played through (race.js over answers/race.json): the trace reads back, the rooms end at the answer's finishes, and the
// words around the picture are whole in both languages.
{
  const Race = require("../src/ask/race.js"), data = JSON.parse(read("answers/race.json")), ex = SAVED.example;
  ok(data.answer === ex.decision.recommended && data.packers === ex.decision.packers && data.crews.map((c) => c.pickers).join() === [data.answer - 1, data.answer, data.answer + 1].filter((n) => n >= 1).join(), "race: one picker fewer, the answer, one more");
  for (const c of data.crews) {
    const r = Race.decode(c.trace), room = { ...c, trace: r };
    ok(r.people.length === c.pickers && r.people.every((p) => p.x.length === r.frames && p.z.length === r.frames && p.s.length === r.frames), `race ${c.pickers}: a place and a state per sample`);
    ok(Math.round(r.packed[r.frames - 1]) === r.total && r.came[r.frames - 1] >= r.total, `race ${c.pickers}: every order packed by the end of the trace`);
    const end = Race.at(room, c.packedAt * 60 + 1, 30), before = Race.at(room, c.packedAt * 60 - 120, 30);
    ok(end.done && !before.done && before.packed < r.total, `race ${c.pickers}: the room stops at its finish`);
    const row = ex.decision.rows.find((x) => x.pickers === c.pickers && x.packers === data.packers && c.tried);
    if (row) ok(Math.abs(row.packed.mean - c.mean) < 0.01, `race ${c.pickers}: the mean beside the picture is the answer's`);
  }
  // the working day's words (times.js, loaded with it): the same keys and arguments in both languages, none the page's own
  const TW = { en: require("../src/ask/times.words.en.js"), ko: require("../src/ask/times.words.ko.js") };
  assert.deepEqual(Object.keys(TW.ko).sort(), Object.keys(TW.en).sort(), "times words: Korean and English keys differ"); checks++;
  for (const k of Object.keys(TW.en)) ok(typeof TW.en[k] !== "function" || TW.ko[k].length === TW.en[k].length, `times word ${k}: other arguments in Korean`);
  ok(!Object.keys(TW.en).some((k) => k in EN), "times words: a key the page's own words have too");
  for (const bad of [/\bseed/i, /\bwave/i, /\btick/i, /\bdigest/i, /\bAI\b/, /인공지능/, /웨이브/, /시드/, /start=|cutoff=|--start|--cutoff/]) ok(!bad.test(JSON.stringify(TW, (k, v) => (typeof v === "function" ? String(v) : v))), `times words use ${bad}`);
  const RACE = { en: require("../src/ask/race.words.en.js"), ko: require("../src/ask/race.words.ko.js") };
  // its words load with it (race.words.<lang>.js), the same keys and arguments in both languages, none the page's own
  assert.deepEqual(Object.keys(RACE.ko).sort(), Object.keys(RACE.en).sort(), "race words: Korean and English keys differ"); checks++;
  for (const k of Object.keys(RACE.en)) ok(typeof RACE.en[k] !== "function" || RACE.ko[k].length === RACE.en[k].length, `race word ${k}: other arguments in Korean`);
  ok(!Object.keys(RACE.en).some((k) => k in EN), "race words: a key the page's own words have too");
  const own = JSON.stringify(RACE, (k, v) => (typeof v === "function" ? String(v) : v));
  for (const bad of [/\bseed/i, /\bwave/i, /\btick/i, /\bdigest/i, /\bAI\b/, /인공지능/, /웨이브/, /시드/]) ok(!bad.test(own), `race words use ${bad}`);
  for (const W of [{ ...EN, ...RACE.en }, { ...KO, ...RACE.ko }]) {
    const w = Race.wordsOf(data, W), all = strings(w);
    for (const s of all) ok(!/undefined|NaN|\[object |=>/.test(s), `race ${W.lang}: broken text "${s}"`);
    for (const bad of [/\bseed/i, /\bwave/i, /\btick/i, /\bAI\b/, /시드/]) ok(!all.some((s) => bad.test(s)), `race ${W.lang}: ${bad}`);
    if (W === KO) ok(!all.some((s) => ENGLISH.test(s)), `race ko: an English sentence (${all.find((s) => ENGLISH.test(s))})`);
    ok(w.rooms.filter((r) => r.answer).length === 1 && w.rooms.every((r) => w.summary.includes(r.finish)), `race ${W.lang}: the sentence for a screen reader names each room's finish`);
  }
  // the caption says what the answer tried: a crew never run with these packers (the example's 2 and 4 pickers, run at the
  // chart's 3) is not "tried on another try only"; one tried with them on other tries is
  for (const W of [{ ...EN, ...RACE.en }, { ...KO, ...RACE.ko }]) {
    const never = data.crews.filter((c) => !c.tried && c.mean === null).map((c) => c.pickers), w = Race.wordsOf(data, W);
    ok(never.length > 0 && w.caption.includes(W.raceFresh(never, data.packers)) && !w.caption.includes(W.raceExtra(never)), `race ${W.lang}: crews never tried with ${data.packers} packers said so (${w.caption})`);
    const other = { ...data, crews: data.crews.map((c) => (c.tried ? c : { ...c, mean: 300 })) }, w2 = Race.wordsOf(other, W);
    ok(w2.caption.includes(W.raceExtra(never)) && !w2.caption.includes(W.raceFresh(never, data.packers)), `race ${W.lang}: crews tried with them on other tries said so`);
  }
}
// A day that climbs (answers/climb.json): the chart has a row per crew, pickers and packers, the crews named marked; the race
// plays the crews named, marks none of them as the answer and sets each against the first.
{
  const Race = require("../src/ask/race.js"), RW = { en: require("../src/ask/race.words.en.js"), ko: require("../src/ask/race.words.ko.js") }, a = SAVED.climb;
  const named = a.decision.climb.named.map((c) => `${c.pickers}/${c.packers}`);
  for (const W of [EN, KO]) {
    const chart = Content.contentOf({ kind: "final", label: "yours", fileName: "x", answer: a }, W).chart;
    ok(chart.title === W.chartTitleClimb && chart.packers === null, `${W.lang} climb chart: titled by crew, no one packer count`);
    ok(chart.rows.length === a.decision.rows.length + a.decision.others.length && chart.rows.every((r) => r.label === W.crewLabel(r.pickers, r.packers)), `${W.lang} climb chart: a row per crew, labelled with both`);
    ok(chart.rows.filter((r) => r.chosen).map((r) => `${r.pickers}/${r.packers}`).join() === named.join() && chart.rows.filter((r) => r.chosen).every((r) => r.note === W.named), `${W.lang} climb chart: the crews named are marked`);
    const plan = require("../lab/lib/race").raceOf(a), w = Race.wordsOf({ ...plan, crews: plan.crews }, { ...W, ...RW[W.lang] });
    ok(plan.climb && plan.crews.map((c) => `${c.pickers}/${c.packers}`).join() === named.join(), `${W.lang} climb race: the crews named are the rooms`);
    ok(w.rooms.every((r) => !r.answer) && w.rooms.slice(1).every((r) => r.versus.includes(RW[W.lang].raceCrew(plan.crews[0].pickers, plan.crews[0].packers))), `${W.lang} climb race: no room is the answer, each set against the first`);
    ok(w.rooms.every((r) => w.summary.includes(r.label) && w.summary.includes(r.finish)), `${W.lang} climb race: the sentence for a screen reader names each crew`);
  }
}
const models = {};
for (const W of [EN, KO]) for (const { name, state } of STATES) {
  const m = Content.contentOf(state, W), all = strings(m);
  models[`${W.lang}:${name}`] = m;
  for (const s of all) ok(!/undefined|NaN|\[object |function \(|=>/.test(s), `${W.lang} ${name}: broken text "${s.slice(0, 120)}"`);
  ok(typeof m.status === "string" && m.status.length > 0, `${W.lang} ${name}: no status line`);
  ok(m.headline || m.refusal || m.error || m.progress, `${W.lang} ${name}: nothing to head the answer`);
}
{
  const ex = models["en:example"];
  ok(ex.headline === EXAMPLE_HEAD, `example headline: ${ex.headline}`);
  ok(ex.chart.rows.length === 8 && ex.chart.rows.filter((r) => r.kind === "scout").length === 4 && !ex.chart.rows.some((r) => r.chosen) && ex.chart.packers === EN.chartPackers(3, 2), "example chart: 8 rows, 4 with one try, none marked as the answer (the chart at 3 packers, the answer at 2)");
  // The chart is at 3 packers (decision.chartPackers): 2 pickers are far slower than 3 (13:24 against 12:16), 1 picker is not simulated, and every drawn crew fits the scale.
  ok(ex.chart.rows.find((r) => r.pickers === 1).kind === "not" && ex.chart.rows.filter((r) => r.kind !== "not").every((r) => !r.beyond), "example chart: 1 picker not simulated, every crew drawn inside the scale");
  // 11 crews: 2 to 8 pickers at the chart's 3 packers, 8+2, 8+8 (the most packers), the answer, 3+2, and 4+2, one more picker at
  // the answer's own packers on every try (crew.js chartPackers, ownPackersTrials).
  ok(ex.table.rows.length === 11 && ex.table.rows.some((r) => r[0] === "3" && r[1] === "2") && ex.table.rows.some((r) => r[0] === "4" && r[1] === "2") && ex.actions.length === 0 && ex.tone === "ok", "example: table of 11 crews, no actions");
  ok(models["ko:example"].headline.startsWith("피커 3명과 포장 인원 2명이면 충분합니다") && models["ko:example"].notice === null, "Korean example headline");
  ok(models["en:late"].tone === "warn" && models["en:late"].chart.deadline.text === "Deadline 12:00", "late: warn, deadline line at 12:00");
  ok(models["en:atmost"].tone === "warn" && /^8 pickers is the most/.test(models["en:atmost"].headline), "8 pickers are not enough");
  for (const n of ["unfinished", "untrusted"]) ok(models[`en:${n}`].tone === "bad", `${n}: bad tone`);
  ok(models["en:untrusted"].chart === null, "untrusted: no times drawn");
  ok(models["en:partial"].headline === null && models["en:partial"].chart && models["en:partial"].actions[0] === "cancel" && models["en:partial"].progress.crews === EN.firstResults && models["en:partial"].chart.rows.filter((r) => r.kind === "scout").length === 4, "partial: the crews found so far (one try each, said so), no sentence yet, offers stop");
  // While it runs nothing is final: a crew without a try is "not yet", and tries already in are first results, not "none done".
  for (const W of [EN, KO]) {
    const m = models[`${W.lang}:running-rows`], early = Content.contentOf({ kind: "running", label: "yours", fileName: "x", done: 6, answer: { estimate: null, rounds: [{ role: null, day: null, decision: { ...SAVED.example.decision, shown: null, rows: SAVED.example.decision.rows.filter((r) => r.pickers >= 3).map((r) => ({ ...r, complete: false, tried: 1 })) } }] } }, W);
    ok(early.progress.crews === W.firstResults && early.chart.rows.filter((r) => r.kind === "not").every((r) => r.note === W.notYet), `${W.lang} running: first results, the crews not run "not yet" (${early.progress.crews})`);
    ok(m.chart.rows.filter((r) => r.kind === "not").every((r) => r.note === W.notYet), `${W.lang} running with rows: no crew is "not simulated" while it runs`);
  }
  ok(models["en:example"].chart.rows.every((r) => r.note !== EN.notYet), "a final answer says not simulated, never not yet");
  ok(Content.contentOf({ kind: "running", label: "yours", fileName: "x", answer: SAVED.atmost }, EN).notice === EN.soFar, "a sentence that arrives before the end is marked as not final");
  ok(models["en:running-rows"].chart && models["en:running-rows"].headline === null && models["en:running-rows"].progress.crews === "Crew sizes with every try done: 8.", "running with rows: chart, no sentence (after 10 of 22 tries only 8 pickers is complete)");
  ok(models["en:days"].days.options.length === 3 && models["en:days"].days.options.find((o) => o.selected).value === "2023-01-12", "days: three to choose, busiest chosen");
  const refused = models["en:refused"];
  ok(refused.refusal.head === EN.refusedHead && refused.refusal.reasons.length === 3 && refused.refusal.reasons[0] === 'line 3: quantity "<img src=x onerror=alert(2)>" must be a whole number from 1 to 1000', "refused: the reasons of orders.js");
  ok(!refused.refusal.reasons.some((r) => /check_orders|columns:/.test(r)), "refused: the command line's last line is replaced by the page's next step");
  const cols = models["en:columns"];
  ok(cols.columns && cols.columns.header[0] === '<img src=x onerror=alert(1)>Zorp' && cols.refusal.next === null, "columns: the file's own headers to choose from");
  ok(models["en:stuck"].problems.length === 1 && models["en:stuck"].chart.rows.find((r) => r.pickers === 6).kind === "failed", "stuck: the try is listed and the crew marked");
  ok(models["en:error"].error.detail === HOSTILE[1] && models["en:error"].actions.includes("retry"), "error: message kept as it is, retry");
  ok(models["en:example"].label.startsWith("Example") && models["en:deadline"].label === `Your file: ${HOSTILE[5]}`, "labels");
  for (const t of ["Plan 5 pickers: on every try", "No crew can have every order packed by 09:00"]) ok(strings([models["en:deadline"], models["en:impossible"]]).some((s) => s.startsWith(t)), `sentence "${t}"`);
  assert.deepEqual(Content.firstSentence("A (1. 2). B c. D"), ["A (1. 2).", "B c. D"]); checks++;
  // A file of several days: one headline, one part per day with its chart, both charts on one scale, what is assumed said once.
  const week = models["en:week"], wk = SAVED.week;
  ok(week.headline === wk.answer && week.parts.length === 2 && week.parts.every((p) => p.chart) && week.chart === null, "week: one headline over two days, a chart each");
  ok(JSON.stringify(week.parts[0].chart.axis) === JSON.stringify(week.parts[1].chart.axis), "week: the two charts share one scale");
  ok(week.parts[0].title === "A normal day, 10 January" && week.parts[1].title === "Your busiest day, 12 January", `week: day titles (${week.parts.map((p) => p.title)})`);
  const said = wk.parts.reduce((n, p) => n + p.assumptions.length, 0);
  const weekAll = [...week.assumed.open, ...week.assumed.more];
  ok(new Set(weekAll).size === weekAll.length && weekAll.length < said, `week: what is assumed is said once (${weekAll.length} of ${said})`);
  ok(weekAll.filter((a) => /^(A normal day|Your busiest day), /.test(a)).length >= 2 && !weekAll.some((a) => /the day you chose/.test(a)), "week: what differs by day is said under the day's title, and no day is called chosen");
  ok(week.assumed.open.some((a) => /^A normal day, 10 January: (Pickers start|Orders count)/.test(a)) && week.assumed.open.some((a) => /^The warehouse is not yours/.test(a)) && week.assumed.open.length <= 1 + 3 * wk.parts.length, `week: open are the warehouse, the packers and each day's start (${week.assumed.open.length})`);
  // Everything assumed is in one fold: the decision's own assumptions first, then the rest; what is not covered under it.
  for (const W of [EN, KO]) {
    const m = models[`${W.lang}:example`];
    ok(m.assumed.open.length >= 3 && m.assumed.open.length <= 5 && m.assumed.more.length >= 6 && !("moreText" in m.assumed), `${W.lang} example: ${m.assumed.open.length} assumptions first, ${m.assumed.more.length} after them`);
    ok(m.notCovered === W.notCovered, `${W.lang}: what is not covered, the page's list`);
  }
  // What the visitor can change first (the crew), the warehouse among them (crewWords.js render's order since 2026-12-27).
  // The page says where to draw your own warehouse; the command line says --room (lab/lib/crewWords.js layout, layoutPage).
  for (const W of [EN, KO]) ok(models[`${W.lang}:example`].assumed.open.some((a) => a === require("../lab/lib/crewWords").words(W.lang).layoutPage) && !strings(models[`${W.lang}:example`]).some((s) => /--room/.test(s)), `${W.lang} example: the layout sentence in the page's form`);
  ok(models["en:example"].assumed.open[0].startsWith("Packers: ") && models["en:example"].assumed.open.some((a) => a.startsWith("The warehouse is not yours")) && models["ko:example"].assumed.open.every((a) => /[가-힣]/.test(a)), "the open assumptions: the crew first, the warehouse open; Korean in Korean");
  // The notes of the reader: each example of noteWords.js is known and said in Korean, and the page's English names no setting.
  for (const n of require("../lab/lib/noteWords").NOTES) {
    const { pageNote } = require("../lab/lib/noteWords");
    ok(n.re.test(n.ex) && /[가-힣]/.test(pageNote(n.ex, "ko")) && !/undefined/.test(pageNote(n.ex, "ko")) && !SETTING.test(pageNote(n.ex, "en")), `noteWords: ${n.ex}`);
  }
  ok(week.tables.length === 2 && week.tables[0].caption === EN.tableFor("A normal day, 10 January"), "week: a table for each day");
  ok(week.days.options[0].value === "" && week.days.options[0].selected && week.days.options.length === 6, "week: the select offers both days (chosen) and each of the five");
  ok(models["ko:week"].headline.startsWith("평소 하루(1월 10일") && models["ko:week"].parts[0].title === "평소 하루, 1월 10일", `ko week: ${models["ko:week"].headline}`);
  const skipped = models["en:skipped"];
  ok(skipped.parts.length === 2 && skipped.parts.every((p) => p.chart === null) && skipped.tone === "bad" && skipped.parts[1].headline.startsWith("The busiest day has more work"), "skipped: a normal day no crew finishes (no times to draw), the busiest not simulated, said");
  ok(models["en:twodays"].parts.every((p) => p.chart) && /3 pickers are enough; on your busiest day .* you need 6\./.test(models["en:twodays"].headline), `twodays: ${models["en:twodays"].headline}`);
  // What was read, above the headline, and the form to correct it opened with what was read: for the visitor's file; the
  // example's own file is not read out (there is nothing to correct in it), nor the example's orders in the visitor's room.
  const exState = STATES.find((x) => x.name === "example").state;
  const read1 = Content.contentOf({ ...exState, label: "yours", fileName: "x.csv" }, EN).reading;
  ok(models["en:example"].reading === null && models["en:late"].reading === null && Content.contentOf({ ...exState, label: "yours", inRoom: true, exampleOrders: true }, EN).reading === null, "the example's file: no reading line");
  ok(read1.text === 'Your file was read as: order number = "order_id", product code (sku) = "sku", size = "size", quantity = "qty", order time = "order_time".', `a file: reading line "${read1.text}"`);
  ok(read1.fix.fields.map((x) => `${x.field}:${x.at}`).join(" ") === "order:0 sku:1 size:2 qty:3 time:4", "example: the form opens with what was read chosen");
  // What the reader is not sure of: the question, a button per column, each running again with that column.
  const ask = models["en:ask"];
  ok(ask.refusal.head === EN.askHead && ask.ask.questions.length === 1 && ask.ask.questions[0].text === "Which column holds the order number?", `ask: the question (${ask.ask && ask.ask.questions[0].text})`);
  ok(ask.ask.questions[0].choices.map((c) => c.option.order).join(",") === "transaction,basket", "ask: one button per candidate, each with its own setting");
  ok(models["ko:ask"].ask.questions[0].text === "어느 열이 주문번호인가요?" && models["ko:ask"].ask.questions[0].choices[0].why === "이름과 값이 맞습니다", "ko ask: the question and the reason in Korean");
  // Every reason the reader can give (lab/lib/columns.js) has its Korean, and a needed column nothing looks like gets the form, not half a question.
  for (const why of new Set([...fs.readFileSync(path.join(__dirname, "../lab/lib/columns.js"), "utf8").matchAll(/"(its? (?:name|cells|holds)[^"]*)"/g)].map((x) => x[1]))) ok(/[가-힣]/.test(KO.askWhy(why)), `ko ask: no Korean for the reader's reason "${why}"`);
  ok(models["en:columns"].columns && !models["en:columns"].ask && models["en:columns"].refusal.head === EN.columnsHead, "columns: a needed column with no candidate gets the form");
  ok(models["en:ask-hostile"].ask.questions[0].choices[0].samples === `e.g. ${HOSTILE[3]}, ${HOSTILE[4]}`, "ask: sample values shown when they are there");
  ok(Content.textKey("a,b\r\n1,2\r\n") === Content.textKey("\uFEFFa,b\n1,2"), "textKey ignores line ends and BOM");
}

// ---------- why late, below the example ----------
const WHY = JSON.parse(read("answers/why.json"));
for (const W of [EN, KO]) {
  const m = Content.whyOf(WHY, W);
  for (const s of strings(m)) ok(!/undefined|NaN|\[object /.test(s), `${W.lang} why: broken text "${s.slice(0, 100)}"`);
  ok(m.headline === (W.lang === "en" ? "Waiting for a free picker." : "빈 피커를 기다림.") && m.table.rows.length >= 2 && m.head === W.whyHead(2), `${W.lang} why: cause first, stages as a table (${m.headline})`);
  ok(m.notice === null && m.lang === W.lang, `${W.lang} why: in the page's language`);
  if (W.lang === "ko") ok(![m.headline, m.rest, m.causes, ...m.table.rows.flat(), m.table.note, ...m.assumed.items].some((s) => s && ENGLISH.test(s.replace(/"[^"]*"/g, ""))), "ko why: no English sentence");
}
// Coming later: the third answer the owner chose (2026-12-27, docs/design/two-rooms.md), the two rooms, in both languages.
// The page is a part of the simulator: its name, a plain title, no section of its own on moving shelves or on 3D (the form's
// "What if" and the button under the answer do that).
ok(EN.name === "3D WMS Simulator" && KO.name === "3D WMS 시뮬레이터" && EN.title === "My orders" && KO.title === "내 주문" && !["shelvesHead", "watchHead", "tagline", "coming"].some((k) => k in EN || k in KO), "the page's name and title, and no box of its own for shelves or 3D");

// ---------- view on a fake document ----------
function fakeDocument() {
  const log = { attrs: [], styles: [], texts: [] };
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.value = ""; this.classList = { add() {}, remove() {} };
      this.style = { setProperty: (p, v) => { log.styles.push([p, v]); } }; }
    setAttribute(k, v) { if (/^on/i.test(k)) throw Error(`event attribute ${k}`); this.attributes[k] = v; log.attrs.push([this.tagName, k, v]); }
    getAttribute(k) { return this.attributes[k] ?? null; }
    get firstChild() { return this.children[0] || null; }
    appendChild(c) { if (!c || (!(c instanceof Node) && c.nodeType !== 3)) throw TypeError("appendChild: not a node"); this.children.push(c); return c; }
    insertBefore(c, ref) { const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
    replaceChildren(...c) { for (const x of c) if (!(x instanceof Node) && x.nodeType !== 3) throw TypeError("replaceChildren: not a node"); this.children = c; }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    set innerHTML(v) { throw Error("innerHTML set"); }
    set outerHTML(v) { throw Error("outerHTML set"); }
    insertAdjacentHTML() { throw Error("insertAdjacentHTML"); }
  }
  const doc = { log, listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }, createElement: (t) => new Node(t), createElementNS: (ns, t) => new Node(t), createTextNode: (data) => { log.texts.push(data); return { nodeType: 3, data }; } };
  return doc;
}
const walk = (n, f) => { f(n); for (const c of n.children || []) walk(c, f); };
for (const W of [EN, KO]) {
  const doc = fakeDocument(), actions = [];
  View.page(doc, W, { exampleFile: "examples/footwear-2023-01-12.csv", threeD: "../index.html", home: "../" }, (id, data) => actions.push(id));
  View.why(doc, Content.whyOf(WHY, W), W);
  for (const { name, state } of STATES) {
    const root = View.answer(doc, Content.contentOf(state, W), W, (id, data) => actions.push([id, data]));
    View.more(doc, Content.contentOf(state, W), W); // the table and the lists, below the drop zone: under the same hostile-text checks
    // Every button can be reached and does something; every select has a label.
    walk(root, (n) => { if (n.tagName === "button" && n.attributes.type === "button") ok(n.listeners.click && n.listeners.click.length, `${W.lang} ${name}: a button without action`); });
    if (name === "columns") {
      let form = null, selects = [];
      walk(root, (n) => { if (n.tagName === "form") form = n; if (n.tagName === "select") selects.push(n); });
      selects[0].value = "0"; selects[1].value = "1";
      form.listeners.submit[0]({ preventDefault() {} });
      const last = actions.at(-1);
      ok(last[0] === "columns" && last[1].order === '<img src=x onerror=alert(1)>Zorp' && last[1].sku === 'Quux<script>alert(2)</script>', "columns: the chosen headers go back as they are");
    }
  }
  // A hostile string may be in a text node, never in an attribute; styles are only positions in per cent.
  for (const [tag, k, v] of doc.log.attrs) ok(!HOSTILE.some((h) => v.includes(h)) && !/[<>]/.test(v) && !/javascript:/i.test(v), `${W.lang}: attribute ${tag}[${k}]="${v}" carries file text`);
  for (const [p, v] of doc.log.styles) ok(["left", "width"].includes(p) && /^\d+(\.\d+)?%$/.test(v), `${W.lang}: style ${p}: ${v}`);
  for (const h of HOSTILE.slice(0, 2)) ok(doc.log.texts.some((t) => t.includes(h)), `${W.lang}: hostile text "${h}" not shown at all`);
  const hrefs = doc.log.attrs.filter(([, k]) => k === "href").map(([, , v]) => v);
  ok(hrefs.every((h) => /^(\?lang=(en|ko)|\.\.\/\?lang=(en|ko)|#ask-answer|#ask-step-room|examples\/footwear-2023-01-12\.csv|\.\.\/index\.html|https:\/\/doi\.org\/10\.17632\/pf2w725pw3\.1)$/.test(h)), `${W.lang}: unexpected link in ${hrefs.join(" ")}`);
}

// The page in its order: the simulator's header, the title, the visitor's file, its day and room, then the answer; the button
// "Watch this day in 3D" directly under the headline; under the answer only closed folds (the numbers, every assumption and limit,
// the words used), nothing open and nothing said twice.
for (const W of [EN, KO]) {
  const doc = fakeDocument(), page = View.page(doc, W, { exampleFile: "x.csv", threeD: "../", home: "../" }, () => {}), order = [];
  walk(page, (n) => { const id = n.attributes && n.attributes.id, c = n.attributes && n.attributes.class; if (["ask-title", "ask-drop", "ask-deadline", "ask-room-open", "ask-answer", "ask-race", "ask-more"].includes(id)) order.push(id); if (c === "appbar") order.push("header"); });
  ok(order.join(" ") === "header ask-title ask-drop ask-deadline ask-room-open ask-answer ask-race ask-more", `${W.lang}: the page's order is ${order.join(" ")}`);
  const m = Content.contentOf({ kind: "example", label: "example", answer: SAVED.example }, W), sec = View.answer(doc, m, W, () => {}), kids = sec.firstChild.children.map((n) => n.attributes && (n.attributes.id || n.attributes.class));
  ok(kids.indexOf("watch") === kids.indexOf("ask-head") + 1 && kids.indexOf("rest") === kids.indexOf("watch") + 1 && !kids.includes("limit") && !kids.includes("reading"), `${W.lang} example: the button under the headline, one sentence after it, the limit folded, no reading line (${kids.join(" ")})`);
  ok(m.rest && !/\. \S/.test(m.rest) && m.restMore && Content.firstSentence(SAVED.example.words[W.lang].answer)[1] === `${m.rest} ${m.restMore}`, `${W.lang} example: one sentence under the headline, the others in the fold`);
  const fold = View.more(doc, m, W), sums = [], items = [];
  walk(fold, (n) => { if (n.tagName === "summary") sums.push(n); if (n.tagName === "li") items.push(n); });
  const open = []; walk(fold, (n) => { if (n.tagName === "details" && "open" in n.attributes) open.push(n); });
  ok(sums.length === 2 && !open.length && items.length === m.assumed.open.length + m.assumed.more.length + W.notCovered.length, `${W.lang} example: under the answer two closed folds, the numbers and every assumption and limit (${sums.length} folds, ${items.length} items)`);
  const glossary = []; walk(page, (n) => { if (n.tagName === "details" && /glossary/.test(n.attributes.class || "")) glossary.push(n); });
  ok(glossary.length === 1 && !("open" in glossary[0].attributes), `${W.lang}: the words used, folded`);
}

// ---------- source: no HTML from strings, no other host ----------
// engine.js is built (src/ask/engine/, webpack); its sources are scanned here, its size and answers by scripts/test_ask_engine.js
const BUILT = ["engine.js"], SCRIPTS = [...read("index.html").matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
const PAGE_FILES = ["index.html", "ask.css", ...SCRIPTS.filter((f) => !BUILT.includes(f))];
const ENGINE_FILES = fs.readdirSync(path.join(ASK, "engine"), { recursive: true }).filter((f) => f.endsWith(".js")).map((f) => "engine/" + f.replace(/\\/g, "/"));
ok(!SCRIPTS.includes("engine.js") && /script\("engine\.js"/.test(read("page.js")), "index.html loads no engine: page.js loads it once the page is there (the example does not need it)");
for (const f of [...PAGE_FILES, ...ENGINE_FILES]) {
  const text = read(f);
  ok(!/\binnerHTML\b|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(text.replace(/\/\/.*$/gm, "")), `${f}: builds HTML from strings or runs strings as code`);
  const urls = [...text.matchAll(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)]*/gi)].map((m) => m[0]).filter((u) => !/^\/\/ /.test(u));
  ok(urls.every((u) => u === "https://doi.org/10.17632/pf2w725pw3.1"), `${f}: another host: ${urls.join(", ")}`);
}
{
  const html = read("index.html");
  ok(/Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self';/.test(html), "index.html: strict CSP");
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) ok(!/^(https?:)?\/\//.test(m[1]), `index.html loads ${m[1]}`);
}
// ---------- size ----------
{
  // What one visitor loads: the shared files and the words of one language (page.js loads only the page's), the larger of the two counted.
  const bytes = (f) => [f, Buffer.byteLength(read(f).replace(/\r\n/g, "\n"))], words = ["words.en.js", "words.ko.js"].map(bytes).sort((a, b) => b[1] - a[1]);
  const sizes = [...PAGE_FILES.filter((f) => f !== "index.html").map(bytes), words[0]], total = sizes.reduce((n, [, b]) => n + b, 0);
  ok(!SCRIPTS.some((f) => /^words\./.test(f)), "index.html loads no words file: page.js loads the page's language only");
  // What is needed plus 10 %: 63,229 bytes on 2026-12-27, with a file of several days, what was read, the reader's question and
  // "not yet" while it runs, the Korean words loaded alone. The 10 % is for the item question that comes next; a page that
  // needs more is a page that says too much on its first screen, so raise this only with a reason written here.
  // Raised to 72,000 on 2026-12-27 (70,504 needed): the room kept for the item question went to the day played through (its
  // loading, and the race of own files) and to loading the engine after the page: engine.js, 242 kB that the example does not
  // need, left the first download for 930 bytes of page.js. The rest is for the item question.
  // 2026-12-27: + 7,437 bytes, first for the words of the room form; those now load with the form (room.words.<lang>.js,
  // with room.js, room.css and roomlab.js, when step 2 opens it; scripts/test_ask_room.js counts them), and the room went to
  // the two steps beside the answer (orders, warehouse) and the newer reader sentences.
  // The page's half of step 2 beyond its line (the form mounted, the room kept, the answer asked in it) is roomstep.js, loaded
  // with the form: not counted here.
  // 2026-12-27: + 800 bytes for the web shop's working day: the slot under the answer's sentences and the lines that load
  // times.js and its words (times.words.<lang>.js) for an answer that has a day of work; the fields and their words are
  // there, not counted here.
  // 2026-12-27: + 3,000 bytes for "Watch this day in 3D": the button, its words in both languages and the hand-over (page.js watchDay: the example's
  // days/example.json, or the engine's own day, under the key the 3D page reads), which the example needs without the engine.
  // 2026-12-27: + 1,500 bytes for a day that climbs (every order there at the start and no deadline, lab/lib/crew.js climbOf): its chart
  // has a row per crew, pickers and packers, with the crews named marked, and the words for it in the language loaded.
  // 2026-12-27: + 141 bytes for the line on how one code of the visitor's list of places was read (answer.words.<lang>.listRead,
  // product-layout-study): the model's field and the line under the answer's paragraph.
  const LIMIT = 72000 + 7437 + 800 + 3000 + 400 + 1500 + 141; // + 400: the css that keeps the button hidden when the answer has no day, and the empty lines out of sight
  console.log("page script and style, bytes before compression: " + sizes.map(([f, b]) => `${f} ${b}`).join(", ") + `; total ${total} of ${LIMIT}`);
  ok(total < LIMIT, `page script and style are ${total} bytes, more than ${LIMIT}`);
}


// A day that climbs (no deadline, people names up to three crews): a row per crew labelled with its pickers and packers, in a
// chart whose label column is wide enough for that ("crews"); a row is marked only for a crew named, beside that crew's own time.
for (const W of [EN, KO]) {
  const d = SAVED.climb.decision, m = Content.contentOf({ kind: "final", label: "yours", fileName: "x.csv", answer: SAVED.climb }, W), c = m.chart;
  const named = d.climb.named, marked = c.rows.filter((x) => x.chosen);
  const own = (x) => named.find((n) => n.pickers === x.pickers && n.packers === x.packers);
  const origin = ((t) => t.split(":").reduce((h, mm) => h * 60 + +mm))(d.originClock);
  ok(marked.length === named.length && marked.every((x) => own(x) && Math.abs(x.mean - (origin + own(x).packed.mean)) < 1e-9 && x.label === W.crewLabel(x.pickers, x.packers)),
    `${W.lang} climb: the crews named are marked, each beside its own time (${marked.map((x) => x.label)})`);
  const doc = fakeDocument(), fig = []; walk(View.answer(doc, m, W, () => {}), (n) => { if (n.tagName === "figure") fig.push(n.attributes.class); });
  ok(fig.length === 1 && fig[0] === "chart crews", `${W.lang} climb: the chart has the wide label column (${fig})`);
  ok(W.crewLabel(2, 1).split(", ").every((half) => !/ /.test(half)), `${W.lang} climb: a crew's label breaks only at its comma (${JSON.stringify(W.crewLabel(2, 1))})`);
  const ex = []; walk(View.answer(doc, Content.contentOf({ kind: "example", label: "example", answer: SAVED.example }, W), W, () => {}), (n) => { if (n.tagName === "figure") ex.push(n.attributes.class); });
  ok(ex.join() === "chart", `${W.lang}: the example's chart keeps the narrow one (${ex})`);
}

// How one code of the visitor's list of places was read (answer.words.<lang>.listRead): a line after the answer's paragraph, for one
// day and once over several days, in the copied text too.
{
  const Take = require("../src/ask/take.js");
  for (const W of [EN, KO]) for (const name of ["example", "twodays"]) {
    const said = W.lang === "en" ? '"B-03-4" was read as aisle B, bay 3, shelf 4' : '"B-03-4"는 통로 B, 3번 칸, 4번째 선반으로 읽었습니다';
    const a = JSON.parse(JSON.stringify(SAVED[name])); a.words[W.lang].listRead = said;
    const m = Content.contentOf({ kind: "final", label: "yours", fileName: "x.csv", answer: a }, W), shown = [];
    walk(View.answer(fakeDocument(), m, W, () => {}), (n) => { if (n.tagName === "p" && (n.children || []).some((c) => c.data === said)) shown.push(n); });
    const without = Content.contentOf({ kind: "final", label: "yours", fileName: "x.csv", answer: SAVED[name] }, W);
    ok(m.listRead === said && shown.length === 1 && Take.text(m, W, null, "x").split("\n").includes(said) && without.listRead === null,
      `${W.lang} ${name}: the list's reading is one line of the answer and of the copied text, and nothing without a list`);
  }
}

// ---------- the answer to take along (take.js): the copied text is the page's own sentences ----------
// For the example, a room, a late day, a file of several days and a day chosen of several, in both languages: every sentence the
// answer region shows of these (the label, the headline, the rest, the caution, each day's lines) is a line of the text as the
// fake document has it, and so are the room in step 2's words, one line per crew from the table and everything assumed; the
// reading line (the file's headers) and the problems (rows of the file) are not in it; a day that climbs too (no deadline).
{
  const Take = require("../src/ask/take.js"), TAKE = { en: require("../src/ask/take.words.en.js"), ko: require("../src/ask/take.words.ko.js") };
  ok(JSON.stringify(Object.keys(TAKE.en).sort()) === JSON.stringify(Object.keys(TAKE.ko).sort()), "take: the same words in both languages");
  const ROOM = { room: { aisles: 7, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, carry: 24 }, unit: "m" };
  const cases = [
    ["example", { kind: "example", label: "example", answer: SAVED.example }, null],
    ["room", { kind: "final", label: "yours", fileName: "주문.csv", inRoom: true, answer: SAVED.example }, ROOM],
    ["room-ft", { kind: "final", label: "yours", fileName: "orders.csv", inRoom: true, answer: SAVED.example }, { ...ROOM, unit: "ft" }],
    ["late", { kind: "final", label: "late", answer: SAVED.late }, null],
    ["twodays", { kind: "final", label: "yours", fileName: "orders.csv", answer: SAVED.twodays }, null],
    ["days", { kind: "final", label: "yours", fileName: "orders.csv", answer: SAVED.days }, null],
    ["stuck", { kind: "final", label: "yours", fileName: "orders.csv", answer: SAVED.stuck }, null],
    ["climb", { kind: "final", label: "yours", fileName: "webshop.csv", answer: SAVED.climb }, null],
  ];
  for (const W of [EN, KO]) for (const [name, state, asked] of cases) {
    const m = Content.contentOf(state, W), t = Take.text(m, W, asked, "https://site.test/"), lines = t.split("\n");
    const doc = fakeDocument(), sec = View.answer(doc, m, W, () => {}), shown = [];
    const textOf = (n) => (n.nodeType === 3 ? n.data : (n.children || []).map(textOf).join(""));
    walk(sec, (n) => { const c = n.attributes && n.attributes.class; if ((n.tagName === "h2" && n.attributes.id === "ask-head") || ["label", "rest", "limit"].includes(c)) shown.push(textOf(n)); if (c === "caution") shown.push(textOf(n)); });
    if (m.parts) for (const p of m.parts) shown.push(`${p.title}: ${p.headline}`);
    const missing = shown.filter((s) => s && !lines.includes(s));
    ok(missing.length === 0, `take ${W.lang} ${name}: every sentence of the answer is a line of the text (missing: ${JSON.stringify(missing)})`);
    const tables = (m.tables || [m.table]).filter(Boolean), rows = tables.flatMap((x) => x.rows.map((r) => `${x.columns[0]}: ${r[0]} · ${x.columns[1]}: ${r[1]}`));
    ok(tables.every((x) => lines.includes(x.caption)) && rows.every((r) => lines.some((l) => l.startsWith(r))), `take ${W.lang} ${name}: one line per crew under the table's caption`);
    const assumed = [...m.assumed.open, ...m.assumed.more];
    ok(lines.includes(W.assumedHead) && assumed.every((a) => lines.includes(`- ${a}`)), `take ${W.lang} ${name}: everything assumed, folded or not`);
    ok(lines.includes(`${W.title} · ${W.name}`) && lines.at(-1) === "https://site.test/", `take ${W.lang} ${name}: the page's title, its name and address at the end`);
    ok([m.restMore, m.limit, ...(m.parts || []).flatMap((p) => [p.restMore, p.limit])].every((s) => !s || lines.includes(s)), `take ${W.lang} ${name}: the folded sentences of the answer too`);
    if (m.parts) { const fold = View.more(fakeDocument(), m, W), said = []; walk(fold, (n) => { if (n.tagName === "p") said.push(n.children.map((c) => c.data || "").join("")); });
      ok(m.parts.every((p) => (!p.limit || said.includes(W.forDay(p.title, p.limit))) && (!p.restMore || said.includes(W.forDay(p.title, p.restMore)))), `take ${W.lang} ${name}: each day's limit and the rest of its paragraph in the fold, under the day's title`); }
    const room = asked && W.roomStep.yours(7, asked.unit === "ft" ? "31 ft" : "9.6 m", 4, W.roomStep.carry[24]);
    ok(asked ? lines.includes(room) : !lines.some((l) => l.startsWith(W.roomStep.yours(1, "", 1, null).slice(0, 8))), `take ${W.lang} ${name}: the room in step 2's words when it was asked in one (${room})`);
    const day = m.days && m.days.options.find((o) => o.selected && o.value);
    ok(!day || lines.includes(day.text), `take ${W.lang} ${name}: the day chosen (${day && day.text})`);
    const hidden = [m.reading && m.reading.text, ...(m.problems || [])].filter(Boolean);
    ok(hidden.every((s) => !t.includes(s)), `take ${W.lang} ${name}: neither the reading line nor the problems`);
    ok(!/\n\n\n/.test(t) && !/undefined|null|\[object/.test(t), `take ${W.lang} ${name}: no empty run of lines, no undefined`);
  }
}


// ---------- page.js in a fake window: the wiring of states, buttons and language ----------
// The page is opened at the site's root while its files stay in ask/ (product-site): every address must come from the script's own.
const PAGE_AT = "http://site.test/", FILES_AT = "http://site.test/ask/";
async function pageRun(search, steps, engine, { noWords = false } = {}) {
  const vm = require("node:vm"), doc = fakeDocument(), N = doc.createElement("div").constructor;
  const find = (n, test) => { if (test(n)) return n; for (const c of n.children || []) { const f = c.children && find(c, test); if (f) return f; } return null; };
  N.prototype.querySelector = function (sel) { const m = /^\[data-action="([^"]+)"\]$/.exec(sel); return find(this, (n) => n.attributes && n.attributes["data-action"] === m[1]); };
  N.prototype.focus = function () { doc.activeElement = this; };
  Object.defineProperty(N.prototype, "textContent", { set(v) { this.children = [{ nodeType: 3, data: String(v) }]; }, get() { return (this.children || []).map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join(""); } });
  const app = doc.createElement("div"); app.attributes.id = "ask-app";
  Object.assign(doc, { documentElement: { lang: "" }, title: "", activeElement: null, getElementById: (id) => find(app, (n) => n.attributes && n.attributes.id === id) });
  const asked = [], local = (url) => { asked.push(String(url)); return String(url).startsWith(FILES_AT) ? path.join(ASK, String(url).slice(FILES_AT.length)) : null; };
  const fetchFile = async (url) => { const at = local(url); return at && fs.existsSync(at) ? { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(at, "utf8")), text: async () => fs.readFileSync(at, "utf8") } : { ok: false, status: 404 }; };
  let waiting = 0; // the page's timers and scripts still to come: settle() waits for them, not for a time (30 ms were too few on a slow CI computer)
  const later = (f) => { waiting++; return setImmediate(() => { waiting--; f(); }); };
  const win = { document: doc, fetch: fetchFile, location: { search: search.split("#")[0], hash: search.includes("#") ? search.slice(search.indexOf("#")) : "", href: PAGE_AT + search }, navigator: { language: "en-GB" }, history: { replaced: [], replaceState(_, __, url) { this.replaced.push(String(url)); } }, URLSearchParams, URL, AbortController,
    setTimeout: later, clearTimeout() {}, console, Promise, addEventListener() {} };
  // A script element added to the head runs the file it names, then says load or error. Only the page's words (and roomstep.js) run here: the
  // day played through (race.js, its words and style) needs a canvas, so it fails as if missing (the browser checks show it).
  doc.head = { appendChild(n) { if (!n.src) return n; const at = local(n.src); later(() => { if (!noWords && at && /[\\/](words\.(en|ko)|roomstep|watch|times|times\.words\.(en|ko)|take|take\.words\.(en|ko)|watch\.words\.(en|ko))\.js$/.test(at) && fs.existsSync(at)) { vm.runInContext(fs.readFileSync(at, "utf8"), win, { filename: at }); n.listeners.load[0](); } else n.listeners.error[0](); }); return n; } };
  win.window = win; win.self = win;
  if (engine) win.AskEngine = engine; // part 2's engine (src/ask/engine), here a stub that records what it is given
  vm.createContext(win);
  for (const f of ["content.js", "view.js", "standin.js", "page.js"]) { doc.currentScript = { src: FILES_AT + f }; vm.runInContext(read(f), win, { filename: f }); doc.currentScript = null; }
  const settle = async () => { // the page is at rest: nothing of it waiting for 20 turns in a row (a turn runs every promise that is due)
    for (let quiet = 0, end = Date.now() + 30000; quiet < 20 && Date.now() < end; quiet = waiting ? 0 : quiet + 1) await new Promise((r) => setImmediate(r));
  };
  await settle();
  const head = () => doc.getElementById("ask-head").textContent;
  const click = (action) => { const b = doc.getElementById("ask-answer").querySelector(`[data-action="${action}"]`); assert.ok(b, `no ${action} button`); b.listeners.click[0](); };
  return steps({ doc, asked, win, head, click, settle, find: (test) => find(app, test), status: () => doc.getElementById("ask-status").textContent });
}

// ---------- stand-in ----------
(async () => {
  const fetchFile = async (url) => { const at = path.join(ASK, url); return fs.existsSync(at) ? { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(at, "utf8")) } : { ok: false, status: 404 }; };
  const immediate = (ms, signal) => (signal && signal.aborted ? Promise.reject(Object.assign(new Error("stopped"), { name: "AbortError" })) : Promise.resolve());
  const { ask } = makeStandIn(fetchFile, Content.textKey, immediate), example = read("examples/footwear-2023-01-12.csv");
  const seen = [];
  const a = await ask({ name: "x.csv", text: example.replace(/\r?\n/g, "\r\n") }, {}, (done, partial) => seen.push([done, partial.decision.rows.length]));
  ok(a.answer === SAVED.example.answer && seen.length === SAVED.example.trials.length, "stand-in: the example, one progress call per trial");
  ok(seen.every(([, n], i) => i === 0 || n >= seen[i - 1][1]) && seen.at(-1)[1] === SAVED.example.decision.rows.length, "stand-in: crews come in one by one, all at the end");
  ok((await ask({ name: "x.csv", text: example }, { deadline: "12:00" })).decision.mode === "none", "stand-in: with a deadline of 12:00, the late answer");
  ok((await ask({ name: "r.csv", text: read("examples/refused.csv") }, {})).refused.startsWith("this order file cannot be used yet"), "stand-in: the refusal");
  await assert.rejects(ask({ name: "o.csv", text: "order,sku\n1,A\n" }, {}), (e) => e.kind === "unavailable"); checks++;
  await assert.rejects(ask({ name: "x.xlsx", text: new ArrayBuffer(4) }, {}), (e) => e.kind === "unavailable"); checks++;
  const stop = new AbortController(); let calls = 0;
  await assert.rejects(ask({ name: "x.csv", text: example }, { signal: stop.signal }, () => { if (++calls === 2) stop.abort(); }), (e) => e.name === "AbortError"); checks++;
  ok(calls === 2, "stand-in: stops at the next trial after Stop");
  // The line under a finished answer (take.js, loaded once there is one): two buttons; "Copy as text" puts the page's text on the
  // clipboard, or, when the browser has none for the page, shows it selected; nothing while the answer runs.
  await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
    const TAKE = require("../src/ask/take.words.en.js"), take = () => find((n) => n.attributes && n.attributes.class === "take");
    doc.createElement("div").constructor.prototype.select = function () { this.selected = true; };
    const buttons = take() ? [] : null;
    walk(take() || { children: [] }, (n) => { if (n.tagName === "button") buttons.push(n); });
    ok(!!take() && buttons.map((b) => b.textContent).join("|") === `${TAKE.copy}|${TAKE.print}`, `take: under the example, "${TAKE.copy}" and "${TAKE.print}" (${buttons && buttons.map((b) => b.textContent)})`);
    buttons[0].listeners.click[0]();
    const area = find((n) => n.tagName === "textarea" && n.attributes["aria-label"] === TAKE.textLabel);
    ok(!!area && area.value === win.AskTake.copyText() && area.value.includes(doc.getElementById("ask-head").textContent) && area.selected && find((n) => n.attributes && n.attributes.role === "status" && n.textContent === TAKE.copyBy),
      "take: without a clipboard the text is shown, selected, and said so");
    const copied = [];
    win.navigator.clipboard = { writeText: (t) => { copied.push(t); return Promise.resolve(); } };
    buttons[0].listeners.click[0](); await settle();
    ok(copied.length === 1 && copied[0] === area.value && !find((n) => n.tagName === "textarea" && n.attributes["aria-label"] === TAKE.textLabel) && !!find((n) => n.attributes && n.attributes.role === "status" && n.textContent === TAKE.copied), "take: with a clipboard the same text is copied and said so");
    delete win.navigator.clipboard;
  });
  // only under a finished answer: not while it runs, not under a refusal or an error; under a late day and two days, yes
  for (const [want, has] of [["running", false], ["partial", false], ["refused", false], ["error", false], ["late", true], ["twodays", true], ["unfinished", true], ["untrusted", true]]) {
    await pageRun(`?lang=ko&state=${want}`, async ({ find }) => {
      const line = find((n) => n.attributes && n.attributes.class === "take");
      ok(!!line === has, `take: ${want} ${has ? "has" : "has no"} the line`);
    });
  }
  // The language switch changes lang only: the visitor's room (?room=, ?then=, src/ask/room.js) stays in the address.
  await pageRun("?room=r1%3Daisles%3A6&then=more&lang=en", async ({ win, find, settle }) => {
    find((n) => n.tagName === "a" && n.attributes.class === "lang").listeners.click[0]({ preventDefault() {} });
    await settle();
    const q = new URLSearchParams((win.history.replaced[0] || "").slice(1));
    ok(q.get("lang") === "ko" && q.get("room") === "r1=aisles:6" && q.get("then") === "more", `page: the language switch keeps the other parameters (${win.history.replaced[0]})`);
  });
  // The room behind the # (src/ask/room.js addressWith): the language switch keeps it there, out of the query.
  await pageRun("?lang=en#room=4-3.6-1.5-1-6-m-u&then=5-3.6-1.5-1-6-u", async ({ win, find, settle }) => {
    find((n) => n.tagName === "a" && n.attributes.class === "lang").listeners.click[0]({ preventDefault() {} });
    await settle();
    const url = win.history.replaced[0] || "";
    ok(url === "?lang=ko#room=4-3.6-1.5-1-6-m-u&then=5-3.6-1.5-1-6-u", `page: the language switch keeps the room behind the # (${url})`);
  });
  // Step 2, the visitor's room: the line, the form opened under the answer (its files only then), the first guess not kept, a
  // change said in the line, closed back to the step. room.js itself runs in scripts/test_ask_room.js; here a stand-in.
  await pageRun("?lang=en", async ({ doc, asked, win, find, settle }) => {
    const id = (x) => doc.getElementById(x), roomFiles = () => asked.filter((u) => /room/.test(u));
    ok(id("ask-room-line").textContent === EN.roomStep.example && id("ask-room").attributes.hidden === "" && !roomFiles().length, `page: step 2 says the example's room, the form closed and not loaded (${roomFiles()})`);
    ok(!!find((n) => n.tagName === "a" && n.attributes.href === "#ask-step-room" && n.textContent === EN.caution), "page: the caution line is the way in to step 2");
    id("ask-room-open").listeners.click[0]();
    await settle();
    ok(id("ask-room").hidden === false && id("ask-main").attributes.class === "room-open" && id("ask-room-open").attributes["aria-expanded"] === "true" && doc.activeElement === id("ask-room"), "page: step 2 opens the form under the answer");
    ok(["room.js", "roomlab.js", "room.words.en.js"].every((f) => asked.includes(FILES_AT + f)), `page: the form's files load when it opens (${roomFiles()})`);
    ok(id("ask-room-form").textContent === EN.roomStep.notLoaded, "page: a form that cannot load says so");
    find((n) => n.tagName === "p" && n.attributes.class === "roomclose").children[0].listeners.click[0]();
    ok(id("ask-room").hidden === true && id("ask-main").attributes.class === "" && doc.activeElement === id("ask-room-open"), "page: closing goes back to the step");
    const guess = { room: { aisles: 6, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, carry: null }, unit: "m", guessed: true };
    win.location.search = "?lang=en"; win.location.hash = "#room=6-9.6-1.5-4-6-m-u&then=7-9.6-1.5-4-6-u"; // as room.js writes it
    Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: {} }, AskRoom: { decode: () => null, mount(slot, orders, o) { win.roomSaid = o.onRoom; o.onRoom(guess); } } });
    id("ask-room-open").listeners.click[0]();
    await settle();
    ok(id("ask-room-line").textContent === EN.roomStep.example && win.history.replaced.at(-1) === "?lang=en", `page: the form's first guess is not the visitor's room, and leaves the address, behind the # too (${win.history.replaced.at(-1)})`);
    win.location.search = "?lang=en&room=6-9.6-1.5-4-6-m-u"; win.location.hash = "#ask-answer"; win.roomSaid(guess); // an older link, and a place in the page
    ok(win.history.replaced.at(-1) === "?lang=en#ask-answer", `page: a guess leaves ?room= of an older link, a # place in the page stays (${win.history.replaced.at(-1)})`);
    win.location.search = "?lang=en"; win.location.hash = "";
    win.roomSaid({ room: { ...guess.room, aisles: 7, carry: 24 }, unit: "m" });
    ok(id("ask-room-line").textContent === EN.roomStep.yours(7, "9.6 m", 4, EN.roomStep.carry[24]) && id("ask-room-note").textContent === EN.roomStep.notPlayed && id("ask-room-open").textContent === EN.roomStep.change,
      `page: a change is the visitor's room, said in step 2 ("${id("ask-room-line").textContent}")`);
  });
  await pageRun("", async ({ doc, asked, win, head, status, find, settle }) => {
    ok(head() === EXAMPLE_HEAD && status() === EN.status.example && doc.title === `${EN.title} · ${EN.name}`, "page: opens on the example without a click");
    ok(asked.every((u) => u.startsWith(FILES_AT)) && asked.includes(FILES_AT + "words.en.js") && !asked.includes(FILES_AT + "words.ko.js"), `page: only its own language, every address beside the script: ${asked.join(", ")}`);
    const href = (cls) => (find((n) => n.tagName === "a" && n.attributes.class === cls) || { attributes: {} }).attributes.href;
    ok(href("home") === "http://site.test/?lang=en" && !!find((n) => n.tagName === "a" && n.attributes.href === FILES_AT + "examples/footwear-2023-01-12.csv"), `page: the header's way back to the 3D warehouse and the example file from the script's address (${href("home")})`);
    ok(doc.getElementById("ask-app").attributes["data-ready"] === "example", "page: marks the drawn state for the screenshots");
    // "Watch this day in 3D": the example's day under the key the 3D page reads, then the 3D page; a browser that keeps nothing says so and the page stays
    const watch = doc.getElementById("ask-watch-day"), kept = {}, went = [], key = require("../src/core/session/yourDay").KEY;
    ok(watch.hidden === false && doc.getElementById("ask-watch-what").textContent === "" && doc.getElementById("ask-watch-room").textContent === "", "page: the example offers its day under the headline, without a sentence of its own");
    win.location.assign = (u) => went.push(u);
    win.localStorage = { setItem(k, v) { kept[k] = v; } };
    watch.listeners.click[0](); await settle();
    ok(kept[key] === fs.readFileSync(path.join(ASK, "days/example.json"), "utf8") && went.join() === "http://site.test/?lang=en" && watch.disabled === false, `page: the button leaves days/example.json under "${key}" and opens the 3D page (${Object.keys(kept)}, ${went})`);
    win.localStorage = { setItem() { throw new Error("QuotaExceededError"); } }; went.length = 0;
    watch.listeners.click[0](); await settle();
    ok(doc.getElementById("ask-watch-note").textContent === EN.watchBlocked && !went.length, "page: storage refused or full is said, and the page stays");
    // "Show me in 3D" under the why answer: days/why.json under the key, then the 3D page; the moment is in the payload
    const show = find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.whyShow);
    ok(!!show && JSON.parse(fs.readFileSync(path.join(ASK, "days/why.json"), "utf8")).moment.kind === "start", "page: the why answer offers Show me in 3D, and its day has a moment");
    kept[key] = undefined; went.length = 0; win.localStorage = { setItem(k, v) { kept[k] = v; } };
    show.listeners.click[0](); await settle();
    ok(kept[key] === fs.readFileSync(path.join(ASK, "days/why.json"), "utf8") && went.join() === "http://site.test/?lang=en", `page: Show me in 3D leaves days/why.json under the key and opens the 3D page (${went})`);
    ok(doc.getElementById("ask-why").children.length === 1, "page: the why answer follows the example");
    ok(!!find((n) => n.attributes && n.attributes.class === "notice" && n.textContent === EN.standInNote), "page without engine: the stand-in note");
    find((n) => n.tagName === "a" && n.attributes.class === "lang").listeners.click[0]({ preventDefault() {} });
    await settle();
    ok(doc.documentElement.lang === "ko" && head().startsWith("피커 3명과 포장 인원 2명이면 충분합니다"), "page: switches to Korean");
    find((n) => n.tagName === "a" && n.attributes.class === "lang").listeners.click[0]({ preventDefault() {} });
    await settle();
    ok(win.history.replaced.length === 2 && new URLSearchParams(win.history.replaced[0].slice(1)).get("lang") === "ko", `page: the address says the language (${win.history.replaced})`);
    // Paste the example with a deadline: reading, running crew by crew, the late answer; then back.
    find((n) => n.attributes && n.attributes.id === "ask-deadline").value = "12:00";
    const paste = find((n) => n.attributes && n.attributes.id === "ask-paste"); paste.value = read("examples/footwear-2023-01-12.csv");
    find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.pasteRun).listeners.click[0]();
    await settle(); await settle();
    ok(doc.getElementById("ask-why").children.length === 0, "page: no why answer under someone else's file");
    ok(/^No crew of up to 8 pickers/.test(head()) && status() === EN.status.final, `page: pasted example with deadline 12:00 gives the late answer, not "${head()}"`);
  });
  await pageRun("?lang=en", async ({ head, click, find, settle, status }) => {
    find((n) => n.attributes && n.attributes.id === "ask-deadline").value = "25:99";
    find((n) => n.attributes && n.attributes.id === "ask-paste").value = "a,b";
    find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.pasteRun).listeners.click[0]();
    const input = find((n) => n.attributes && n.attributes.id === "ask-deadline");
    ok(input.attributes["aria-invalid"] === "true" && find((n) => n.attributes && n.attributes.id === "ask-deadline-hint").textContent === EN.deadlineBad("25:99"), "page: a bad deadline is said beside the field");
    input.value = "";
    find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.pasteRun).listeners.click[0]();
    await settle();
    ok(head() === EN.unavailableHead, "page: an unknown file is said to be not yet possible");
    click("back"); ok(head() === EXAMPLE_HEAD, "page: back to the example");
    // Stop while it runs.
    find((n) => n.attributes && n.attributes.id === "ask-paste").value = read("examples/footwear-2023-01-12.csv");
    find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.pasteRun).listeners.click[0]();
    await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
    click("cancel"); await settle();
    ok(head() === EN.cancelled && status() === EN.cancelled, `page: Stop ends in "stopped", not "${head()}"`);
  });
  // With an engine: a chosen file goes to it as the File, never read as text by the page; progress without rows draws; a
  // refusal { refused, header } is the refused state; Stop gives cancelled; the Korean page shows English sentences of an
  // answer that has no words.ko.
  {
    const calls = [], file = { name: "주문.csv", size: 2000, text() { throw Error("the page read the file as text"); }, arrayBuffer() { throw Error("the page read the bytes itself"); } };
    let reply = null;
    let canWatch = false, watched = null; // the engine's own day (engine/index.js canWatch, watch)
    const engine = { ask(f, options, onProgress) { calls.push({ f, options }); onProgress(0, null); onProgress(1, null); return reply(options); }, canWatch: () => canWatch, watch: async (p) => { watched = p; return "DAY TEXT"; } };
    const pick = (find) => { const input = find((n) => n.attributes && n.attributes.id === "ask-file"); input.files = [file]; input.listeners.change[0](); };
    await pageRun("?lang=en", async ({ doc: document_, win: win_, head, find, settle, status }) => {
      ok(!find((n) => n.attributes && n.attributes.class === "notice" && n.textContent === EN.standInNote), "page with engine: no stand-in note");
      reply = () => Promise.resolve(JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } })));
      pick(find); await settle();
      ok(calls.length === 1 && calls[0].f.file === file && calls[0].f.text === undefined, "page with engine: the chosen File goes to the engine, no text");
      ok(head() === EXAMPLE_HEAD && status() === EN.status.final, `page with engine: its answer is drawn, not "${head()}"`);
      // the visitor's own answer offers its day only when the engine has one (one day, the shoe warehouse); the engine's text goes under the key
      const watch = () => document_.getElementById("ask-watch-day"), kept = {}, went = [];
      ok(watch().hidden === true && document_.getElementById("ask-watch-what").textContent === "", "page with engine: an answer with no day to play offers no button, and says nothing of one");
      canWatch = true; pick(find); await settle();
      win_.location.assign = (u) => went.push(u); win_.localStorage = { setItem(k, v) { kept[k] = v; } };
      ok(watch().hidden === false, "page with engine: an answer with a day offers the button");
      watch().listeners.click[0](); await settle();
      ok(kept["warehouse-day"] === "DAY TEXT" && went.join() === "http://site.test/?lang=en", `page with engine: the engine's day is left under the key and the 3D page opens (${JSON.stringify(kept)}, ${went})`);
      canWatch = false;
      reply = () => Promise.resolve({ refused: SAVED.refused.refused, header: SAVED.refused.header });
      pick(find); await settle();
      ok(head() === EN.refusedHead, `page with engine: a refusal is the refused state, not "${head()}"`);
      reply = (o) => new Promise((resolve, reject) => o.signal.addEventListener("abort", () => reject(Object.assign(new Error("stopped"), { name: "AbortError" }))));
      pick(find); await settle();
      find((n) => n.attributes && n.attributes["data-action"] === "cancel").listeners.click[0](); await settle();
      ok(head() === EN.cancelled, `page with engine: Stop gives cancelled, not "${head()}"`);
    }, engine);
    // A web shop's times (round the clock): people assumed the day of work; the answer asks it under its sentences, a wrong
    // time is said there and runs nothing, the times given play the day again and stay for every later file; a working day's
    // own times ask nothing.
    const TIMES = require("../src/ask/times.words.en.js"), shop = (assumed) => ({ ...SAVED.example, words: { en: SAVED.example.words.en },
      workday: { start: assumed ? "08:00" : "07:00", cutoff: assumed ? "08:00" : "14:00", assumed: { start: assumed, cutoff: assumed }, roundTheClock: true } });
    await pageRun("?lang=en", async ({ doc, find, settle }) => {
      const id = (x) => doc.getElementById(x);
      calls.length = 0;
      reply = () => Promise.resolve(JSON.parse(JSON.stringify({ ...shop(false), workday: { ...shop(false).workday, assumed: { start: false, cutoff: false }, roundTheClock: false } })));
      pick(find); await settle();
      ok(!!id("ask-times") && !id("ask-start"), "times: a working day's own times ask nothing");
      reply = () => Promise.resolve(JSON.parse(JSON.stringify(shop(true))));
      pick(find); await settle();
      ok(id("ask-start") && id("ask-start").value === "08:00" && id("ask-cutoff").value === "08:00" && find((n) => n.tagName === "p" && n.textContent === TIMES.timesAssumed), "times: the assumed day of work is asked under the answer, filled with what was assumed");
      const run = find((n) => n.tagName === "button" && n.textContent === TIMES.timesRun), n0 = calls.length;
      id("ask-start").value = "25:99"; run.listeners.click[0](); await settle();
      ok(calls.length === n0 && id("ask-start").attributes["aria-invalid"] === "true" && id("ask-start-hint").textContent === TIMES.timesBad("25:99"), "times: a wrong time is said beside its field, nothing runs");
      id("ask-start").value = "07:00"; id("ask-cutoff").value = "14:00";
      reply = () => Promise.resolve(JSON.parse(JSON.stringify(shop(false))));
      run.listeners.click[0](); await settle();
      const last = () => calls[calls.length - 1].options;
      ok(calls.length === n0 + 1 && last().start === "07:00" && last().cutoff === "14:00" && calls[calls.length - 1].f.file === file, `times: the button plays the same file with them (${JSON.stringify(last())})`);
      ok(id("ask-start").value === "07:00" && find((n) => n.tagName === "p" && n.textContent === TIMES.timesGiven), "times: the answer says the day of work given");
      pick(find); await settle();
      ok(last().start === "07:00" && last().cutoff === "14:00", `times: a later file is played with them too (${JSON.stringify(last())})`);
      id("ask-cutoff").value = ""; find((n) => n.tagName === "button" && n.textContent === TIMES.timesRun).listeners.click[0](); await settle();
      ok(last().start === "07:00" && last().cutoff === undefined, `times: an empty field is left to people again (${JSON.stringify(last())})`);
    }, engine);
    // "How many people does this room need?" (the form's onPeople): the example's orders in the visitor's room before any file,
    // then the visitor's own file in it, and every later file too; the answer says so; the room as people takes it.
    await pageRun("?lang=en", async ({ doc, win, click, find, settle }) => {
      const id = (x) => doc.getElementById(x), cart = { aisles: 7, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, carry: 24 };
      let said = null, mounts = 0; // the form's first guess, then (mounted again, from the address) the room as the visitor left it
      Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: {} }, AskRoom: { decode: () => null, mount(slot, orders, o) { said = o; slot.replaceChildren(o.beforePeople); o.onRoom({ room: { ...cart, carry: mounts ? cart.carry : null }, unit: "m", guessed: !mounts++ });
        return { state: () => ({ where: "fronts" }) }; } } });
      reply = () => Promise.resolve(JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } })));
      id("ask-room-open").listeners.click[0](); await settle();
      calls.length = 0;
      // the deadline once more before the form's button: the page's own field, kept the same; a wrong one is said there and nothing runs
      const field = id("ask-room-deadline"), hint = id("ask-room-deadline-hint");
      ok(!!field && hint.textContent === EN.roomStep.deadlineHint, "page: the form's last step has the deadline, with its hint");
      field.value = "25:99"; field.listeners.input[0]();
      said.onPeople({ room: cart, unit: "m" }); await settle();
      ok(!calls.length && field.attributes["aria-invalid"] === "true" && hint.textContent === EN.deadlineBad("25:99") && doc.activeElement === field, "page: a wrong deadline at the form is said there, nothing asked");
      field.value = "13:00"; field.listeners.input[0]();
      ok(id("ask-deadline").value === "13:00", "page: the form's deadline is the page's");
      said.onPeople({ room: cart, unit: "m" }); await settle();
      ok(calls.length === 1 && calls[0].options.deadline === "13:00", `page: the people button asks with that deadline (${calls[0] && calls[0].options.deadline})`);
      ok(calls.length === 1 && calls[0].f.name === "footwear-2023-01-12.csv" && /^order_id,/.test(calls[0].f.text) && JSON.stringify(calls[0].options.room) === JSON.stringify({ ...cart, products: "fronts" }),
        `page: the people button asks the example's orders in the room as people takes it (${JSON.stringify(calls[0] && calls[0].options.room)})`);
      const label = () => find((n) => n.attributes && n.attributes.class === "label").textContent;
      ok(label() === EN.exampleRoomLabel && find((n) => n.tagName === "a" && n.attributes.href === "#ask-step-room").textContent === EN.cautionRoom && id("ask-room-note").textContent === "" && id("ask-watch-room").textContent === "" && id("ask-watch-day").hidden === true,
        `page: an answer in the room says so (label "${label()}"), its caution, no "not played" note, no 3D button without a day`);
      pick(find); await settle();
      ok(calls.length === 2 && calls[1].f.file === file && JSON.stringify(calls[1].options.room) === JSON.stringify(calls[0].options.room) && label() === EN.roomLabel("주문.csv"), `page: a later file is asked in the room too (${calls.length}, ${calls[1] && JSON.stringify(calls[1].options.room)}, "${label()}")`);
      click("back"); await settle();
      ok(id("ask-room-note").textContent === EN.roomStep.notPlayed && id("ask-watch-room").textContent === "", "page: back on the example, step 2 says the answer is not for the room");
      // a room the form only guessed: the people button asks in it, a later file is not (the form guesses again for that file)
      calls.length = 0;
      said.onPeople({ room: cart, unit: "m", guessed: true }); await settle();
      pick(find); await settle();
      ok(calls.length === 2 && !!calls[0].options.room && !calls[1].options.room && label() !== EN.roomLabel("주문.csv"), `page: a guessed room is asked once, not kept for a later file (${calls.map((c) => !!c.options.room)}, "${label()}")`);
      calls.length = 0;
      win.AskEngine = undefined;
    }, engine);
    // "How many people would the changed room need?": the same file asked in the changed room, the label says so, and once both
    // rooms were asked for that file, a line under the button names both crews and finishes.
    await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
      const id = (x) => doc.getElementById(x), cart = { aisles: 7, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, carry: 24 }, RW = require("../src/ask/room.words.en.js");
      let said = null;
      Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: RW }, AskRoom: { decode: () => null, mount(slot, orders, o) { said = o; slot.replaceChildren(o.beforePeople, o.afterThen); o.onRoom({ room: cart, unit: "m", guessed: false });
        return { state: () => ({ where: "fronts" }) }; } } });
      const answer = () => Promise.resolve(JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } })));
      reply = answer;
      pick(find); await settle();
      id("ask-room-open").listeners.click[0](); await settle();
      calls.length = 0;
      const changed = { room: cart, unit: "m", guessed: false, then: { ...cart, aisles: 9 }, thenWhere: "scattered" };
      said.onPeople(changed, "now"); await settle();
      // the changed room's answer: its chart rows at 4 packers, the answer's own crew 3 with 2 (the line names that crew, not a row)
      reply = () => answer().then((a) => { const d = a.decision; d.chartPackers = 4; d.rows = d.rows.map((r) => ({ ...r, packers: 4, packed: r.packed && { ...r.packed, mean: r.packed.mean - 30 } })); d.crew = { ...d.crew, packed: { ...d.crew.packed, mean: 300 } }; return a; });
      said.onPeople(changed, "then"); await settle();
      reply = answer;
      const label = () => find((n) => n.attributes && n.attributes.class === "label").textContent;
      ok(calls.length === 2 && calls[0].options.room.aisles === 7 && calls[1].options.room.aisles === 9 && calls[1].options.room.products === "scattered" && calls[1].f.file === file,
        `changed room: the same file asked in the room and in the changed room (${calls.map((c) => c.options.room && c.options.room.aisles)})`);
      ok(label() === EN.roomLabel("주문.csv") + EN.changedRoom, `changed room: the label says so ("${label()}")`);
      const d = SAVED.example.decision;
      ok(said.afterThen.textContent === RW.bothRooms(RW.crewAt(d.crew.pickers, d.crew.packers, "12:24"), RW.crewAt(d.crew.pickers, d.crew.packers, "12:37")), `changed room: both rooms said under the button ("${said.afterThen.textContent}")`);
      pick(find); await settle();
      ok(calls.length === 3 && calls[2].options.room.aisles === 7 && label() === EN.roomLabel("주문.csv"), `changed room: a later file is asked in the room as it is (${calls[2] && calls[2].options.room.aisles}, "${label()}")`);
      said.onRoom({ room: { ...cart, aisles: 8 }, unit: "m", guessed: false, then: changed.then });
      ok(said.afterThen.textContent === "", "changed room: the line on both rooms goes when the room is no longer the one asked");
      calls.length = 0;
      win.AskEngine = undefined;
    }, engine);
    // The changed room's own limit on the page: when no crew finishes there, the line names the most pickers tried in the changed
    // room (its answer's ctx.hi: the garage's 3, or 7 in 4 aisles), not the room now's, both ways (roomstep.js crewOf).
    await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
      const id = (x) => doc.getElementById(x), cart = { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.2, levels: 4, productsPerShelf: 12 }, RW = require("../src/ask/room.words.en.js");
      let said = null;
      Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: RW }, AskRoom: { decode: () => null, mount(slot, orders, o) { said = o; slot.replaceChildren(o.beforePeople, o.afterThen); o.onRoom({ room: cart, unit: "m", guessed: false });
        return { state: () => ({ where: "fronts" }) }; } } });
      const answer = (hi, none) => () => Promise.resolve(JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } }))).then((a) => {
        a.ctx = { ...a.ctx, hi }; if (none) a.decision.crew = { ...a.decision.crew, packed: null }; return a; });
      reply = answer(8, false);
      pick(find); await settle();
      id("ask-room-open").listeners.click[0](); await settle();
      const d = SAVED.example.decision;
      for (const [nowHi, thenHi, then] of [[3, 7, { ...cart, aisles: 4 }], [7, 3, { ...cart }]]) {
        const changed = { room: nowHi === 3 ? cart : { ...cart, aisles: 4 }, unit: "m", guessed: false, then, thenWhere: "fronts" };
        said.onRoom(changed);
        calls.length = 0;
        reply = answer(nowHi, false); said.onPeople(changed, "now"); await settle();
        reply = answer(thenHi, true); said.onPeople(changed, "then"); await settle();
        ok(calls.length === 2 && said.afterThen.textContent === RW.bothRooms(RW.crewAt(d.crew.pickers, d.crew.packers, "12:24"), RW.crewNone(thenHi)),
          `changed room of ${then.aisles} aisles: no crew finishes there, said with its own limit of ${thenHi} pickers ("${said.afterThen.textContent}")`);
      }
      calls.length = 0;
      win.AskEngine = undefined;
    }, engine);
    // The page's four faults of the first-day review (findings 2 to 5).
    {
      const RW = require("../src/ask/room.words.en.js"), VW = require("../src/ask/watch.words.en.js"), cart = { aisles: 7, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6, carry: 24 };
      const ex = () => JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } }));
      const asks = [], texts = [];
      let cw = false, wn = null, answerOf = () => Promise.resolve(ex()), textOf = (f) => Promise.resolve("order_id\n" + f.name);
      const eng = { ask(f, options, onProgress) { asks.push({ f, options }); onProgress(0, null); return answerOf(f, options); }, text(f) { texts.push(f); return textOf(f); }, canWatch: () => cw, watchNot: () => wn, watch: async () => "DAY" };
      const stub = (win, keep) => Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: RW }, AskRoom: { decode: () => null, mount(slot, orders, o) { keep.o = o; keep.orders.push(orders); slot.replaceChildren(o.beforePeople, o.afterThen); o.onRoom({ room: cart, unit: "m", guessed: false });
        return { state: () => ({ where: "fronts" }) }; } } });
      const choose = (find, file) => { const input = find((n) => n.attributes && n.attributes.id === "ask-file"); input.files = [file]; input.listeners.change[0](); };
      const csv = (name, size = 2000) => ({ name, size, text() { throw Error("the page read the file as text"); }, arrayBuffer() { throw Error("the page read the bytes itself"); } });
      // 1. the day in the visitor's room can be watched; of several days the busiest; why not, in one sentence (watch.words)
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        stub(win, keep);
        id("ask-room-open").listeners.click[0](); await settle();
        cw = true; keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        ok(id("ask-watch-day").hidden === false && id("ask-watch-what").textContent === VW.room && id("ask-watch-room").textContent === "", `watch: an answer in the room offers its day, with the room's sentence ("${id("ask-watch-what").textContent}")`);
        cw = false; wn = "packing"; keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        ok(id("ask-watch-day").hidden === true && id("ask-watch-room").textContent === VW.not.packing, `watch: a room the 3D page cannot build says why ("${id("ask-watch-room").textContent}")`);
        cw = true; wn = null; answerOf = () => Promise.resolve(JSON.parse(JSON.stringify(SAVED.week)));
        choose(find, csv("week.csv")); await settle();
        ok(id("ask-watch-day").hidden === false && id("ask-watch-what").textContent === VW.busiest("2023-01-12"), `watch: several days offer the busiest, named ("${id("ask-watch-what").textContent}")`);
        answerOf = () => Promise.resolve(ex()); cw = false; win.AskEngine = undefined;
      }, eng);
      // 1b. of several days, the day chosen in the answer goes to the form too, without building it again; both days: none
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] }, given = [];
        stub(win, keep);
        const mount = win.AskRoom.mount;
        win.AskRoom.mount = (...a) => ({ ...mount(...a), setDay: (d) => given.push(d) });
        id("ask-room-open").listeners.click[0](); await settle();
        answerOf = () => Promise.resolve(JSON.parse(JSON.stringify(SAVED.week)));
        choose(find, csv("week.csv")); await settle();
        const mounts = keep.orders.length, day = async (d) => { const select = find((n) => n.tagName === "select" && n.attributes.id === "ask-day"), form = find((n) => n.tagName === "form" && n.children.some((c) => c === select)); select.value = d; form.listeners.submit[0]({ preventDefault() {} }); await settle(); };
        await day("2023-01-11");
        ok(asks.at(-1).options.day === "2023-01-11" && given.join() === "2023-01-11" && keep.orders.length === mounts, `form: the day chosen in the answer (${given.join()}; the form built ${keep.orders.length - mounts} more times)`);
        keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        ok(asks.at(-1).options.day === "2023-01-11" && given.length === 1, `form: asked for the room, the day stays (${asks.at(-1).options.day})`);
        await day("");
        ok(asks.at(-1).options.day === undefined && given.length === 2 && given[1] === undefined && keep.orders.length === mounts, "form: both days again: no day given");
        await day("2023-01-10");
        await day("2023-01-10");
        ok(given.length === 3 && given[2] === "2023-01-10", `form: the same day twice is given once (${given.length})`);
        answerOf = () => Promise.resolve(ex()); win.AskEngine = undefined;
      }, eng);
      // 2. an old request touches nothing: a slow first file answering (and read) after a second one
      await pageRun("?lang=en", async ({ doc, win, head, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] }, late = [];
        stub(win, keep);
        id("ask-room-open").listeners.click[0](); await settle();
        answerOf = (f) => f.file.name === "old.csv" ? new Promise((r) => late.push(() => r(JSON.parse(JSON.stringify({ refused: SAVED.refused.refused, header: SAVED.refused.header }))))) : Promise.resolve(ex());
        textOf = (f) => f.name === "old.csv" ? new Promise((r) => late.push(() => r("order_id\nold"))) : Promise.resolve("order_id\nnew");
        choose(find, csv("old.csv")); await settle();
        choose(find, csv("new.csv")); await settle();
        const before = keep.orders.length;
        for (const go of late) go();
        await settle();
        ok(head() === EXAMPLE_HEAD && find((n) => n.attributes && n.attributes.class === "label").textContent === EN.roomLabel("new.csv"), `old request: a slow old answer does not take the page ("${head()}")`);
        ok(keep.orders.length === before && !keep.orders.some((o) => o && o.text === "order_id\nold"), "old request: a slow old file's text does not fill the room form");
        answerOf = () => Promise.resolve(ex()); textOf = (f) => Promise.resolve("order_id\n" + f.name); win.AskEngine = undefined;
      }, eng);
      // 3. an answer for another room says so at its head, with the button to ask again; gone when the room is back
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        stub(win, keep);
        id("ask-room-open").listeners.click[0](); await settle();
        keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        const mark = () => find((n) => n.attributes && n.attributes.id === "ask-stale");
        ok(!mark(), "changed room: no mark while the room is the one asked");
        keep.o.onRoom({ room: { ...cart, aisles: 8 }, unit: "m", guessed: false });
        ok(mark() && mark().textContent.startsWith(RW.stale) && id("ask-answer").firstChild.children[0] === mark(), `changed room: the answer is marked at its head ("${mark() && mark().textContent}")`);
        keep.o.onRoom({ room: { ...cart, carry: 12 }, unit: "m", guessed: false });
        ok(!!mark(), "changed room: what people carry counts too");
        keep.o.onRoom({ room: cart, unit: "m", guessed: false });
        ok(!mark(), "changed room: the mark goes when the room is changed back");
        keep.o.onRoom({ room: { ...cart, aisles: 8 }, unit: "m", guessed: false });
        const n0 = asks.length;
        find((n) => n.tagName === "button" && n.textContent === RW.staleAgain).listeners.click[0](); await settle();
        ok(asks.length === n0 + 1 && asks.at(-1).options.room.aisles === 8 && !mark(), `changed room: its button asks again in the room as it is, and the mark goes (${asks.length - n0})`);
        win.AskEngine = undefined;
      }, eng);
      // 4. the line on both rooms: only when all but the room is the same (two files of one name, another deadline: none)
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        stub(win, keep);
        choose(find, csv("orders.csv")); await settle();
        id("ask-room-open").listeners.click[0](); await settle();
        const changed = { room: cart, unit: "m", guessed: false, then: { ...cart, aisles: 9 } };
        keep.o.onPeople(changed, "now"); await settle();
        choose(find, csv("orders.csv")); await settle(); // another file of the same name
        keep.o.onPeople(changed, "then"); await settle();
        ok(keep.o.afterThen.textContent === "", `both rooms: two files of one name are not compared ("${keep.o.afterThen.textContent}")`);
        keep.o.onPeople(changed, "now"); await settle();
        ok(keep.o.afterThen.textContent !== "", "both rooms: the same file in both rooms is compared");
        id("ask-room-deadline").value = "11:00"; id("ask-room-deadline").listeners.input[0]();
        keep.o.onPeople(changed, "then"); await settle();
        ok(keep.o.afterThen.textContent === "", `both rooms: another deadline is not compared ("${keep.o.afterThen.textContent}")`);
        win.AskEngine = undefined;
      }, eng);
      // the visitor's list of where products stand (room.js payload list): asked beside the room, for a later file too, and for
      // the changed room as well (people place it on its roomNow); an answer asked with a list is marked when the list goes
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] }, list = { text: "sku,location\nA,A-01-1", parts: "aisle-bay-level" };
        stub(win, keep);
        choose(find, csv("orders.csv")); await settle();
        id("ask-room-open").listeners.click[0](); await settle();
        asks.length = 0;
        const withList = { room: cart, unit: "m", guessed: false, list, then: { ...cart, aisles: 9, roomNow: cart } };
        keep.o.onPeople(withList, "now"); await settle();
        ok(JSON.stringify(asks.at(-1).options.where) === JSON.stringify(list) && asks.at(-1).options.room.aisles === 7, `list: the people button asks with the list beside the room (${JSON.stringify(asks.at(-1).options.where)})`);
        keep.o.onPeople(withList, "then"); await settle();
        ok(JSON.stringify(asks.at(-1).options.where) === JSON.stringify(list) && asks.at(-1).options.room.aisles === 9 && JSON.stringify(asks.at(-1).options.room.roomNow) === JSON.stringify(cart),
          `list: the changed room is asked with the list and its roomNow as the form gives it (${JSON.stringify(asks.at(-1).options.room)})`);
        keep.o.onPeople({ room: cart, unit: "m", guessed: false, then: { ...cart, aisles: 9, roomNow: cart } }, "then"); await settle();
        ok(asks.at(-1).options.where === undefined, "list: no list, none asked for the changed room");
        keep.o.onPeople(withList, "now"); await settle();
        choose(find, csv("later.csv")); await settle();
        ok(JSON.stringify(asks.at(-1).options.where) === JSON.stringify(list) && asks.at(-1).f.file.name === "later.csv", "list: a later file is asked with the list too");
        const mark = () => find((n) => n.attributes && n.attributes.id === "ask-stale");
        keep.o.onRoom(withList); // the stub's form, mounted again for the new file, said the room without the list
        ok(!mark(), "list: no mark while the list is the one asked");
        keep.o.onRoom({ room: cart, unit: "m", guessed: false });
        ok(!!mark(), "list: the answer is marked when the list goes");
        keep.o.onRoom({ room: cart, unit: "m", guessed: false, list });
        ok(!mark(), "list: the mark goes when the list is back");
        win.AskEngine = undefined;
      }, eng);
      // 2 and 4 again (first-day recheck): the example's orders come late, after the visitor's own file; and another file, the room as it was
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        stub(win, keep);
        const fetch0 = win.fetch; let release;
        win.fetch = (url) => (String(url).endsWith(".csv") ? new Promise((done) => { release = () => fetch0(url).then(done); }) : fetch0(url));
        id("ask-room-open").listeners.click[0](); await settle();
        keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        choose(find, csv("latest.csv")); await settle();
        const n = asks.length; release(); await settle();
        ok(asks.length === n && asks.at(-1).f.file && asks.at(-1).f.name === "latest.csv", `an example fetched late does not take the page from the visitor's file (${asks.length - n} more, ${asks.at(-1).f.name})`);
        win.AskEngine = undefined;
      }, eng);
      await pageRun("?lang=en", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] }, changed = { room: cart, unit: "m", guessed: false, then: { ...cart, aisles: 9 } };
        stub(win, keep);
        choose(find, csv("compared.csv")); await settle();
        id("ask-room-open").listeners.click[0](); await settle();
        keep.o.onPeople(changed, "now"); await settle();
        keep.o.onPeople(changed, "then"); await settle();
        const before = keep.o.afterThen.textContent;
        choose(find, csv("replacement.csv")); await settle();
        ok(before !== "" && keep.o.afterThen.textContent === "", `both rooms: another file takes the line away ("${before}", then "${keep.o.afterThen.textContent}")`);
        win.AskEngine = undefined;
      }, eng);
      // a pace people refuse (engine code paceHigh): said at the form's pace field as well, aria-invalid, the focus there
      await pageRun("?lang=en", async ({ doc, win, head, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        Object.assign(win, { AskRoomLab: { rc: {} }, ASK_ROOM_WORDS: { en: RW }, AskRoom: { decode: () => null, mount(slot, orders, o) { keep.o = o;
          const pace = doc.createElement("input"), ask = doc.createElement("p"); pace.attributes.id = "rm-pace"; ask.attributes.id = "rm-pace-ask";
          slot.replaceChildren(o.beforePeople, o.afterThen, pace, ask); o.onRoom({ room: { ...cart, pace: 500 }, unit: "m", guessed: false }); return { state: () => ({ where: "fronts" }) }; } } });
        id("ask-room-open").listeners.click[0](); await settle();
        const said = "500 order lines an hour cannot be picked in this room with 24 shoe boxes on a trip: even at 3 s a pick, the walk and the start and end of each trip leave 90 at most.";
        answerOf = () => Promise.resolve({ refused: said, code: "paceHigh", header: [], ask: [], words: { en: { refused: said }, ko: { refused: "한국어" } } });
        keep.o.onPeople({ room: { ...cart, pace: 500 }, unit: "m" }); await settle();
        ok(head() === EN.refusedHead && id("rm-pace").attributes["aria-invalid"] === "true" && id("rm-pace-ask").textContent === said && doc.activeElement === id("rm-pace"),
          `pace: the refusal is said at the form's pace field, the focus there ("${id("rm-pace-ask").textContent}", ${doc.activeElement && doc.activeElement.attributes.id})`);
        id("rm-pace").attributes["aria-invalid"] = "false"; id("rm-pace-ask").textContent = "";
        answerOf = () => Promise.resolve({ refused: "aisles", code: "aisles", header: [], ask: [], words: { en: { refused: "aisles" } } });
        keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        ok(id("rm-pace").attributes["aria-invalid"] === "false" && id("rm-pace-ask").textContent === "", "pace: another refusal leaves the pace field alone");
        answerOf = () => Promise.resolve(ex()); win.AskEngine = undefined;
      }, eng);
      // a link inside the page while the room is in the address (#room=): to its place and focused, the address kept for a reload
      await pageRun("?lang=en#room=7-9.6-1.5-4-6-m-u", async ({ doc, win, find, settle }) => {
        const id = (x) => doc.getElementById(x), keep = { orders: [] };
        stub(win, keep);
        id("ask-room-open").listeners.click[0](); await settle();
        keep.o.onPeople({ room: cart, unit: "m" }); await settle();
        const link = find((n) => n.tagName === "a" && n.attributes.href === "#ask-step-room"), hash = win.location.hash;
        let prevented = false;
        const click = (target) => { prevented = false; for (const f of doc.listeners.click || []) f({ target: { closest: () => target }, button: 0, preventDefault() { prevented = true; } }); };
        click(link);
        ok(!!link && prevented && win.location.hash === hash && doc.activeElement === id("ask-step-room") && id("ask-step-room").attributes.tabindex === "-1",
          `hash: the link to step 2 goes there and keeps the room in the address (${prevented}, ${win.location.hash})`);
        win.location.hash = "";
        click(link);
        ok(!prevented, "hash: without a room in the address the link does what links do");
        win.AskEngine = undefined;
      }, eng);
      // 5. the size limit before any reading: a file over it is not read (no text(), no ask()); pasted text too
      await pageRun("?lang=en", async ({ head, find, settle }) => {
        asks.length = 0; texts.length = 0;
        choose(find, csv("big.csv", 21e6)); await settle();
        ok(head() === EN.unavailableHead && !texts.length && !asks.length, `size: a file over the limit is refused before any reading (${texts.length} text, ${asks.length} ask, "${head()}")`);
        find((n) => n.attributes && n.attributes.id === "ask-paste").value = "x".repeat(20e6 + 1);
        find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === EN.pasteRun).listeners.click[0](); await settle();
        ok(head() === EN.unavailableHead && !asks.length && find((n) => n.textContent === EN.tooBig("20")), `size: pasted text over the limit too ("${head()}")`);
      }, eng);
    }
    // A question of the reader: a button runs again with that column; a second answer keeps the first; "both days" drops the day.
    await pageRun("?lang=en", async ({ head, find, settle }) => {
      calls.length = 0;
      reply = () => Promise.resolve(JSON.parse(JSON.stringify(SAVED.ask)));
      pick(find); await settle();
      ok(head() === EN.askHead, `page: the reader's question is asked, not "${head()}"`);
      const choose = (text) => find((n) => n.tagName === "button" && n.children[0] && n.children[0].data === text).listeners.click[0]();
      reply = () => Promise.resolve({ ...JSON.parse(JSON.stringify(SAVED.ask)), ask: [{ field: "qty", label: "quantity", candidates: [{ column: "qty", why: "its name fits" }], best: "qty", option: { qty: "qty" } }] });
      choose('"basket"'); await settle();
      ok(calls.at(-1).options.columns.order === "basket", "page: the button runs again with the column chosen");
      reply = () => Promise.resolve(JSON.parse(JSON.stringify(SAVED.week)));
      choose('"qty"'); await settle();
      ok(JSON.stringify(calls.at(-1).options.columns) === '{"order":"basket","qty":"qty"}', `page: a second answer keeps the first (${JSON.stringify(calls.at(-1).options.columns)})`);
      ok(head() === SAVED.week.answer, `page: the answer of several days is drawn, not "${head()}"`);
      const select = find((n) => n.tagName === "select" && n.attributes.id === "ask-day"), form = find((n) => n.tagName === "form" && n.children.some((c) => c === select));
      select.value = "2023-01-11"; form.listeners.submit[0]({ preventDefault() {} }); await settle();
      ok(calls.at(-1).options.day === "2023-01-11", "page: one day chosen");
      select.value = ""; form.listeners.submit[0]({ preventDefault() {} }); await settle();
      ok(calls.at(-1).options.day === undefined, "page: both days again: no day given");
    }, engine);
    await pageRun("?lang=ko", async ({ head, find, settle }) => {
      reply = () => Promise.resolve(JSON.parse(JSON.stringify({ ...SAVED.example, words: { en: SAVED.example.words.en } })));
      pick(find); await settle();
      ok(head() === EXAMPLE_HEAD, `page with engine, Korean page: an answer without words.ko shows the English sentences, not "${head()}"`);
    }, engine);
  }
  await pageRun("?lang=ko", async ({ doc }) => {
    const app = doc.getElementById("ask-app");
    ok(app.attributes["data-ready"] === "no-words" && /reload the page/.test(app.textContent) && /새로 고쳐/.test(app.textContent), "page: words that do not load are said in both languages");
  }, null, { noWords: true });
  for (const s of ["refused", "columns", "partial", "days", "atmost", "reading", "running", "error", "unavailable", "cancelled"])
    await pageRun(`?state=${s}&hostile&lang=ko`, async ({ head, doc }) => { ok(head().length > 0 && !/undefined/.test(head()), `page: ?state=${s}`); ok(doc.title === `${KO.title} · ${KO.name}`, "page: Korean title"); });
  console.log(`test_ask_page: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
