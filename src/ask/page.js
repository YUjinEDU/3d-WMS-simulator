// The page: which state is shown, and what the buttons do. content.js decides what to say, view.js builds it.
// The engine (engine.js, window.AskEngine) loads once the example is drawn, not before: the example does not need it; until then,
// or when it cannot load, the stand-in answers. A file chosen earlier waits for it.
// ?lang=en|ko chooses the language; ?state=<answer or state> shows one state, for the screenshots of scripts/e2e/ask.js.
(function () {
  "use strict";
  // The page's files are beside this script, wherever the page is opened (the root or ask/): every address is from here.
  const HERE = (document.currentScript && document.currentScript.src) || location.href, at = (p) => new URL(p, HERE).href;
  const LINKS = { exampleFile: at("examples/footwear-2023-01-12.csv"), threeD: at("../3d/") }, EXAMPLE_NAME = "footwear-2023-01-12.csv";
  const MAX_MB = 20, ALL = (window.ASK_WORDS = window.ASK_WORDS || {}), params = new URLSearchParams(location.search);
  let engine = window.AskStandIn, engineGone = false;
  let lang = /^(en|ko)$/.test(params.get("lang") || "") ? params.get("lang") : /^ko\b/i.test(navigator.language || "") ? "ko" : "en";
  // A script of the page's folder, once (again after a failure).
  const loading = {}, script = (src, has) => (has() ? Promise.resolve() : (loading[src] = loading[src] || new Promise((done, fail) => {
    const s = document.createElement("script"), no = () => { delete loading[src]; fail(Error(s.src)); };
    s.src = at(src);
    s.addEventListener("load", () => (has() ? done() : no()));
    s.addEventListener("error", no);
    document.head.appendChild(s);
  })));
  // Only the page's language is loaded (words.<lang>.js), the other on a switch. Without its words the page says so in both languages.
  const NO_WORDS = "The page's words did not load; reload the page. / 페이지 문구를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요.";
  const wordsOf = (l) => script(`words.${l}.js`, () => ALL[l]);
  const engineReady = () => script("engine.js", () => window.AskEngine).then(() => (engine = window.AskEngine), () => { if (!engineGone) { engineGone = true; build(); } return engine; });
  // The visitor reaches for a file: the engine fetches the warehouse data meanwhile (AskEngine.prepare).
  const prepare = () => engineReady().then((e) => e.prepare && e.prepare().catch(() => {}));
  const noWords = () => { app.textContent = NO_WORDS; app.setAttribute("data-ready", "no-words"); };
  let state = { kind: "running", label: "example" }, example = null, whyAnswer = null, request = null, controller = null, said = "";
  // The day played through, after the page (race.js, .css, .words.<lang>.js, answers/race.json); for a file of one day the
  // engine traces the answer's tries again (state.race: "preparing", then the data).
  let raceData = null, raceShown = null, raceStyle = null, raceCtl = null;
  const RW = (l) => (window.ASK_RACE_WORDS || {})[l];
  const raceFiles = (l) => {
    raceStyle = raceStyle || document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href: at("race.css") }));
    return Promise.all([script("race.js", () => window.AskRace), script(`race.words.${l}.js`, () => RW(l))]);
  };
  function race() {
    const slot = document.getElementById("ask-race"), want = (state.kind === "example" ? raceData : state.kind === "final" && state.race) || null;
    if (raceShown && (raceShown.data !== want || raceShown.slot !== slot)) { raceShown.view.stop(); raceShown = null; }
    if (!want) { if (slot.firstChild) slot.replaceChildren(); return; }
    if (!RW(lang)) return void raceFiles(lang).then(race, () => {});
    if (!raceShown) raceShown = { data: want, slot, view: window.AskRace.mount(slot, want, { ...W(), ...RW(lang) }) };
  }
  function ownRace(s) {
    // one crew alone is no race: its place stays empty, and nothing is said of it (a file of few orders)
    const c = (raceCtl = new AbortController()), put = (d) => { if (c === raceCtl && state === s) { s.race = d && d.crews && d.crews.length < 2 ? null : d; race(); } };
    put("preparing");
    engine.race({ signal: c.signal }).then(put, () => put(null));
  }
  // Step 2: one line says which room is played, a button opens the form; the rest is roomstep.js, loaded then or for a room
  // in the address. room: { room, unit, where, guessed }, kept for the answer (ask(file, { room })).
  let room = null, roomOpen = false, roomOrders, stepNow = null;
  const step = () => script("roomstep.js", () => window.AskRoomStep).then(() => (stepNow = stepNow || window.AskRoomStep({ W, lang: () => lang, state: () => state, request: () => request,
    run, deadline, show: (s) => { state = s; draw(true); }, room: () => room, setRoom: (r) => { room = r; roomLine(); }, open: () => roomOpen, params, at, script, exampleFile: LINKS.exampleFile, exampleName: EXAMPLE_NAME })));
  const FT = 0.3048, len = (m, unit) => (unit === "ft" ? `${(m / FT).toFixed(m / FT >= 20 ? 0 : 1)} ft` : `${+m.toFixed(1)} m`);
  // The day of work (times.js): given once, kept for every later file and the room, as the deadline is.
  let times = {};
  const TW = () => (window.ASK_TIMES_WORDS || {})[lang];
  function timesBox() {
    const slot = document.getElementById("ask-times");
    if (slot) Promise.all([script("times.js", () => window.AskTimes), script(`times.words.${lang}.js`, TW)]).then(() => document.getElementById("ask-times") === slot && AskTimes.mount(slot, state.answer.workday, times, TW(),
      (t) => { times = t; const { start, cutoff, ...o } = request.options; run({ ...request, options: { ...o, ...t } }); }), () => {});
  }
  function roomLine() {
    const line = document.getElementById("ask-room-line"), note = document.getElementById("ask-room-note"), button = document.getElementById("ask-room-open"), w = W().roomStep;
    if (!line) return;
    const r = room && room.room, carry = r && r.carry ? w.carry[r.carry] || w.carryOther(r.carry) : null;
    line.textContent = r ? w.yours(r.aisles, len(r.aisleLengthM, room.unit), r.levels, carry) : w.example;
    note.textContent = r && !state.inRoom ? w.notPlayed : ""; // the answer shown is not for the room said here
    watchLine();
    button.textContent = r ? w.change : w.open;
    button.setAttribute("aria-expanded", String(roomOpen));
    document.getElementById("ask-room").hidden = !roomOpen;
    document.getElementById("ask-main").setAttribute("class", roomOpen ? "room-open" : "");
  }
  // "Watch this day in 3D": the button is there when the answer shown has a day to play: the example's (days/example.json) or the engine's last
  // answer of one day in the shoe warehouse (AskEngine.canWatch); for the visitor's own room only the sentence that the 3D view shows the shoe warehouse.
  const DAY_KEY = "warehouse-day"; // src/core/session/yourDay.js KEY (scripts/test_watch_day.js compares)
  const watchable = () => !state.inRoom && (state.kind === "example" || (state.kind === "final" && !!engine.canWatch && engine.canWatch()));
  function watchLine() {
    const button = document.getElementById("ask-watch-day"), what = document.getElementById("ask-watch-what"), room = document.getElementById("ask-watch-room");
    if (!button) return;
    const yes = watchable();
    button.hidden = !yes;
    what.textContent = yes ? W().watchWhat : "";
    room.textContent = state.inRoom ? W().watchRoom : "";
    if (!yes) document.getElementById("ask-watch-note").textContent = "";
  }
  async function watchDay() {
    const button = document.getElementById("ask-watch-day"), note = document.getElementById("ask-watch-note"), here = state;
    button.disabled = true;
    note.textContent = W().watchBusy;
    try {
      let text;
      if (here.kind === "example") { const r = await fetch(at("days/example.json")); if (!r.ok) throw Error(`days/example.json: ${r.status}`); text = await r.text(); } else text = await engine.watch();
      if (state !== here) return; // another answer came while the day was made: this one is not on the page any more
      try { localStorage.setItem(DAY_KEY, text); } catch (e) { note.textContent = W().watchBlocked; return; } // refused or full: the answer stays
      location.assign(`${LINKS.threeD}?lang=${lang}`); // the language of this page goes with the visitor; the day itself is in the browser's storage, not in the address
    } catch (e) { if (state === here) note.textContent = W().watchFailed(e.message); } finally { button.disabled = false; }
  }
  function roomForm(orders, whatIf) {
    if (orders !== undefined) roomOrders = orders;
    if (roomOpen) step().then((s) => s.form(roomOrders, whatIf), () => { document.getElementById("ask-room-form").textContent = W().roomStep.notLoaded; });
  }
  function toggleRoom(open, whatIf) {
    roomOpen = open;
    roomLine();
    roomForm(undefined, whatIf);
    document.getElementById(open ? "ask-room" : "ask-room-open").focus();
  }
  const roomOfAddress = () => { if (params.get("room")) step().then((s) => s.ofAddress(), () => {}); };
  function loadRace() {
    Promise.all([raceFiles(lang), answerFile("race")]).then(([, data]) => { raceData = data; race(); }, () => { raceData = null; });
  }
  const W = () => ALL[lang], app = document.getElementById("ask-app");

  function draw(focus) {
    const slot = document.getElementById("ask-answer"), active = document.activeElement, had = active && active.getAttribute && active.getAttribute("data-action");
    const onHead = active && active.getAttribute && active.getAttribute("id") === "ask-head"; // keyboard and screen reader stay on the answer while it redraws
    const model = AskContent.contentOf(state, W());
    slot.replaceChildren(AskView.answer(document, model, W(), act));
    document.getElementById("ask-more").replaceChildren(...[AskView.more(document, model, W())].filter(Boolean));
    const whySlot = document.getElementById("ask-why"); // the follow-up belongs to the example only
    whySlot.replaceChildren(...(state.kind === "example" && whyAnswer ? [AskView.why(document, AskContent.whyOf(whyAnswer, W()), W())] : []));
    race();
    timesBox();
    roomLine();
    if (model.status !== said) { document.getElementById("ask-status").textContent = model.status; said = model.status; }
    const again = had && slot.querySelector(`[data-action="${had}"]`);
    if (again) again.focus();
    else if (focus || onHead) document.getElementById("ask-head").focus();
  }
  function build() {
    document.documentElement.lang = lang;
    document.title = W().title;
    if (raceShown) { raceShown.view.stop(); raceShown = null; }
    app.replaceChildren(AskView.page(document, W(), { ...LINKS, standIn: engineGone }, act));
    const zone = document.getElementById("ask-drop");
    if (zone) for (const t of ["pointerdown", "focusin"]) zone.addEventListener(t, prepare, { once: true });
    said = ""; // a new status line: say it again
    roomLine();
    roomForm();
    draw(false);
  }
  const answerFile = (name) => fetch(at(`answers/${name}.json`)).then((r) => { if (!r.ok) throw Error(`answers/${name}.json: ${r.status}`); return r.json(); });

  function deadline() {
    const input = document.getElementById("ask-deadline"), hint = document.getElementById("ask-deadline-hint"), v = input.value.trim();
    const bad = v !== "" && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(v);
    input.setAttribute("aria-invalid", bad ? "true" : "false");
    hint.textContent = bad ? W().deadlineBad(v) : W().deadlineHint;
    if (bad) input.focus();
    return bad ? undefined : v || null;
  }

  async function run(req) {
    const due = req.options ? req.options.deadline : deadline();
    if (due === undefined) return;
    // a new file: in the visitor's room once there is one (not in a guess: the form guesses again)
    request = { ...req, options: { ...times, ...(req.options || (room && !room.guessed && stepNow ? { room: stepNow.people(), unit: room.unit } : {})), deadline: due } };
    if (controller) controller.abort();
    if (raceCtl) raceCtl.abort();
    const mine = (controller = new AbortController()), name = req.name, here = { label: "yours", fileName: name, inRoom: !!request.options.room, changed: !!req.changed, exampleOrders: !!req.exampleOrders };
    try {
      if (!window.AskEngine && !engineGone) { state = { ...here, kind: "reading" }; draw(true); } // the engine still loading
      await engineReady();
      if (here.inRoom && !window.AskEngine) { state = { ...here, kind: "unavailable" }; return draw(true); } // the stand-in has the example's warehouse only
      let text = req.text;
      // the room form counts the file as the engine reads it (CP949, UTF-16, xlsx), not as the page did
      const cols = req.options && req.options.columns, read = text !== undefined ? Promise.resolve(text) : engine.text ? engine.text({ name, file: req.file }) : null;
      if (read) read.then((t) => roomForm({ text: t, columns: cols }), () => {});
      if (text === undefined) {
        if (req.file.size > MAX_MB * 1e6) { state = { ...here, kind: "unavailable", tooBig: (req.file.size / 1e6).toFixed(0) }; return draw(true); }
        // The engine reads the file's own bytes (the lab's decode(): CP949, UTF-16, xlsx); only the stand-in wants text.
        if (!window.AskEngine) {
          state = { ...here, kind: "reading" }; draw(true);
          text = /\.xlsx$/i.test(name) ? await req.file.arrayBuffer() : await req.file.text();
          if (mine.signal.aborted) throw Object.assign(new Error("stopped"), { name: "AbortError" });
        }
      }
      state = { ...here, kind: "running" }; draw(true);
      const answer = await engine.ask({ name, text, file: req.file || null }, { ...request.options, signal: mine.signal, lang },
        (done, partial) => { if (mine === controller) { state = { ...here, kind: "running", done, answer: partial }; draw(false); } });
      state = { ...here, kind: "final", answer };
    } catch (e) {
      state = e.name === "AbortError" ? { ...here, kind: "cancelled" } : e.kind === "unavailable" ? { ...here, kind: "unavailable" } : e.kind === "unsupported" ? { ...here, kind: "unavailable", missing: e.missing } : { ...here, kind: "error", error: e.message };
    }
    if (mine === controller) {
      controller = null; draw(true);
      if (state.kind === "final" && engine.race && state.answer.decision && !state.answer.parts) ownRace(state);
    }
  }

  function act(id, data) {
    if (id === "room") return void toggleRoom(data.open, data.whatIf);
    if (id === "watch") return void watchDay();
    if (id === "lang") { wordsOf(data.lang).then(() => { lang = data.lang; const q = new URLSearchParams(location.search); q.set("lang", lang); history.replaceState(null, "", `?${q}`); build(); }, noWords); return; }
    if (id === "cancel") { if (controller) controller.abort(); else showExample(true); return; }
    if (id === "back") { if (controller) controller.abort(); if (raceCtl) raceCtl.abort(); controller = null; showExample(true); return; }
    if (id === "retry" && request) return void run(request);
    if (id === "file") return void run({ file: data.file, name: data.file.name });
    if (id === "paste") return void run({ text: data.text, name: W().pastedName });
    if (id === "day" && request) return void run({ ...request, options: { ...request.options, day: data.day || undefined } }); // "": a normal day and the busiest
    // A column named once stays named: a second question (or the form) adds to the columns given before.
    if (id === "columns" && request) return void run({ ...request, options: { ...request.options, columns: { ...(request.options && request.options.columns), ...data } } });
  }
  function showExample(focus) {
    state = example ? { kind: "example", label: "example", answer: example } : { kind: "error", label: "example", error: "answers/example.json" };
    draw(focus);
  }

  // One state for a screenshot. The name of a file is hostile on purpose with &hostile: it must show as text.
  const SHOW = { reading: { kind: "reading" }, running: { kind: "running", done: 3 }, error: { kind: "error", error: "Worker stopped: out of memory" },
    unavailable: { kind: "unavailable" }, cancelled: { kind: "cancelled" } };
  async function start() {
    try { await wordsOf(lang); } catch (e) { return noWords(); }
    build();
    try { example = await answerFile("example"); } catch (e) { example = null; }
    try { whyAnswer = await answerFile("why"); } catch (e) { whyAnswer = null; }
    const want = params.get("state"), name = params.has("hostile") ? '<img src=x onerror="document.title=1">orders.csv' : "orders.csv";
    if (!want || want === "example") { showExample(false); loadRace(); return ready(); }
    if (SHOW[want]) { state = { ...SHOW[want], label: "yours", fileName: name }; draw(false); return ready(); }
    try {
      const answer = await answerFile(want.replace(/[^a-z]/g, ""));
      state = { kind: want === "partial" ? "running" : "final", label: want === "late" ? "late" : "yours", fileName: name, answer, done: answer.done };
    } catch (e) { state = { kind: "error", label: "yours", fileName: name, error: e.message }; }
    draw(false);
    ready();
  }
  const ready = () => { app.setAttribute("data-ready", state.kind); engineReady(); roomOfAddress(); }; // the page is there: now the engine, and a room in the address
  for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
  window.addEventListener("dragenter", prepare, { once: true });
  start();
})();
