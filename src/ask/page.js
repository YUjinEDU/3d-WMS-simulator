// The page: which state is shown, and what the buttons do. content.js decides what to say, view.js builds it.
// The engine (engine.js, window.AskEngine) loads once the example is drawn, not before: the example does not need it; until then,
// or when it cannot load, the stand-in answers. A file chosen earlier waits for it.
// ?lang=en|ko chooses the language; ?state=<answer or state> shows one state, for the screenshots of scripts/e2e/ask.js.
(function () {
  "use strict";
  // The page's files are beside this script, wherever the page itself is opened (the site's root or ask/): every address is taken from here.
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
    const c = (raceCtl = new AbortController()), put = (d) => { if (c === raceCtl && state === s) { s.race = d; race(); } };
    put("preparing");
    engine.race({ signal: c.signal }).then(put, () => put(null));
  }
  // Step 2, the visitor's room: one line says which room is played, a button opens the form (room.js, its lab and style
  // load then, or at once for a room in the address) directly under the answer. room: the visitor's own, once
  // they changed the form or the address had one (not the form's first guess); kept for the answer (ask(file, { room })).
  let roomOrders = null, roomShown = null, room = null, roomOpen = false, roomStyle = null;
  const roomFiles = () => { roomStyle = roomStyle || document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href: at("room.css") }));
    return Promise.all([script("room.js", () => window.AskRoom), script("roomlab.js", () => window.AskRoomLab), script(`room.words.${lang}.js`, () => RMW(lang))]); };
  const RMW = (l) => (window.ASK_ROOM_WORDS || {})[l];
  const FT = 0.3048, len = (m, unit) => (unit === "ft" ? `${(m / FT).toFixed(m / FT >= 20 ? 0 : 1)} ft` : `${+m.toFixed(1)} m`);
  function roomLine() {
    const line = document.getElementById("ask-room-line"), note = document.getElementById("ask-room-note"), button = document.getElementById("ask-room-open"), w = W().roomStep;
    if (!line) return;
    const r = room && room.room, carry = r && r.carry ? w.carry[r.carry] || w.carryOther(r.carry) : null;
    line.textContent = r ? w.yours(r.aisles, len(r.aisleLengthM, room.unit), r.levels, carry) : w.example;
    note.textContent = r && !state.inRoom ? w.notPlayed : ""; // the answer shown is not for the room said here
    const watch = document.getElementById("ask-watch-room");
    if (watch) watch.textContent = state.inRoom ? W().watchRoom : "";
    button.textContent = r ? w.change : w.open;
    button.setAttribute("aria-expanded", String(roomOpen));
    const slot = document.getElementById("ask-room");
    slot.hidden = !roomOpen;
    document.getElementById("ask-main").setAttribute("class", roomOpen ? "room-open" : "");
  }
  function roomForm(orders) {
    if (orders !== undefined) roomOrders = orders;
    const slot = document.getElementById("ask-room-form");
    const same = (a, b) => a === b || (!!a && !!b && a.text === b.text && JSON.stringify(a.columns) === JSON.stringify(b.columns));
    if (!roomOpen || !slot || (roomShown && roomShown.slot === slot && same(roomShown.orders, roomOrders) && roomShown.lang === lang)) return;
    if (!window.AskRoom || !window.AskRoomLab || !RMW(lang)) return void roomFiles().then(() => roomForm(), () => { slot.textContent = W().roomStep.notLoaded; });
    let calls = 0;
    const given = !!(room || window.AskRoom.decode(window.AskRoomLab.rc, params.get("room")));
    roomShown = { slot, orders: roomOrders, lang };
    // The form writes its room into the address at once; its first guess is taken out again, so that a reload does not call it the visitor's.
    const unsaid = () => { const q = new URLSearchParams(location.search); q.delete("room"); q.delete("then"); history.replaceState(history.state, "", `?${q}${location.hash || ""}`); };
    const where = () => { const a = roomShown.api, s = a && (a.inner ? a.inner() : a); return s && s.state ? s.state().where : null; };
    roomShown.api = window.AskRoom.mount(slot, roomOrders, { lang, words: RMW(lang), address: true,
      onRoom: (r) => { if (++calls > 1 || given) { room = { ...r, where: where() ?? (room && room.where) }; roomLine(); } else unsaid(); },
      onPeople: (r) => { room = { ...r, where: where() ?? (room && room.where) }; roomLine(); askRoom(); } });
  }
  // The room as people takes it (question.js open(): lengths in metres, carry only when chosen, products where they stand).
  function peopleRoom() {
    if (!room) return null;
    const { carry, ...r } = room.room;
    return { ...r, ...(carry && { carry }), ...(room.where && room.where !== "unknown" && { products: room.where }) };
  }
  // "How many people does this room need?": the visitor's own file shown above in their room, or the example's orders when
  // they gave none yet. Every later file is asked in the room too (run).
  function askRoom() {
    const own = request && state.label !== "example" && !request.exampleOrders;
    if (own) return void run({ ...request, options: { ...request.options, room: peopleRoom() } });
    const due = deadline();
    if (due === undefined) return;
    fetch(LINKS.exampleFile).then((r) => r.text()).then((text) => run({ text, name: EXAMPLE_NAME, exampleOrders: true, options: { deadline: due, room: peopleRoom() } }),
      (e) => { state = { label: "yours", inRoom: true, exampleOrders: true, kind: "error", error: e.message }; draw(true); });
  }
  function toggleRoom(open) {
    roomOpen = open;
    roomLine();
    roomForm();
    document.getElementById(open ? "ask-room" : "ask-room-open").focus();
  }
  // A room in the address (?room=, the visitor's own, from a link or a reload): said in step 2 before the form opens.
  function roomOfAddress() {
    if (!params.get("room")) return;
    roomFiles().then(() => {
      const rc = window.AskRoomLab.rc, d = window.AskRoom.decode(rc, params.get("room"));
      if (d && !room) { room = { room: { ...window.AskRoom.formOfRoom(rc, d.room), carry: d.room.carry }, unit: d.unit || "m", where: d.products }; roomLine(); }
    }, () => {});
  }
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
    request = { ...req, options: { ...(req.options || (room ? { room: peopleRoom() } : {})), deadline: due } }; // a new file: in the visitor's room once there is one
    if (controller) controller.abort();
    if (raceCtl) raceCtl.abort();
    const mine = (controller = new AbortController()), name = req.name, here = { label: "yours", fileName: name, inRoom: !!request.options.room, exampleOrders: !!req.exampleOrders };
    try {
      if (!window.AskEngine && !engineGone) { state = { ...here, kind: "reading" }; draw(true); } // the engine still loading
      await engineReady();
      if (here.inRoom && !window.AskEngine) { state = { ...here, kind: "unavailable" }; return draw(true); } // the stand-in has the example's warehouse only
      let text = req.text;
      // the room form counts the same file, as the engine reads it (CP949, UTF-16, xlsx): its text, never the page's reading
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
    if (id === "room") return void toggleRoom(data.open);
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
