// The page: which state is shown, and what the buttons do. content.js decides what to say, view.js builds it.
// The engine is injected: window.AskEngine.ask(file, options, onProgress) if present (part 2), else the stand-in.
// ?lang=en|ko chooses the language; ?state=<answer or state> shows one state, for the screenshots of scripts/e2e/ask.js.
(function () {
  "use strict";
  const LINKS = { exampleFile: "examples/footwear-2023-01-12.csv", threeD: "../index.html" }; // relative: works under a sub-path
  const MAX_MB = 20, ALL = window.ASK_WORDS, params = new URLSearchParams(location.search);
  const engine = window.AskEngine || window.AskStandIn;
  let lang = ALL[params.get("lang")] ? params.get("lang") : /^ko\b/i.test(navigator.language || "") ? "ko" : "en";
  let state = { kind: "running", label: "example" }, example = null, whyAnswer = null, request = null, controller = null, said = "";
  const W = () => ALL[lang], app = document.getElementById("ask-app");

  function draw(focus) {
    const slot = document.getElementById("ask-answer"), active = document.activeElement, had = active && active.getAttribute && active.getAttribute("data-action");
    const onHead = active && active.getAttribute && active.getAttribute("id") === "ask-head"; // keyboard and screen reader stay on the answer while it redraws
    const model = AskContent.contentOf(state, W());
    slot.replaceChildren(AskView.answer(document, model, W(), act));
    document.getElementById("ask-more").replaceChildren(...[AskView.more(document, model, W())].filter(Boolean));
    const whySlot = document.getElementById("ask-why"); // the follow-up belongs to the example only
    whySlot.replaceChildren(...(state.kind === "example" && whyAnswer ? [AskView.why(document, AskContent.whyOf(whyAnswer, W()), W())] : []));
    if (model.status !== said) { document.getElementById("ask-status").textContent = model.status; said = model.status; }
    const again = had && slot.querySelector(`[data-action="${had}"]`);
    if (again) again.focus();
    else if (focus || onHead) document.getElementById("ask-head").focus();
  }
  function build() {
    document.documentElement.lang = lang;
    document.title = W().title;
    app.replaceChildren(AskView.page(document, W(), { ...LINKS, standIn: !window.AskEngine }, act));
    draw(false);
  }
  const answerFile = (name) => fetch(`answers/${name}.json`).then((r) => { if (!r.ok) throw Error(`answers/${name}.json: ${r.status}`); return r.json(); });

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
    request = { ...req, options: { ...(req.options || {}), deadline: due } };
    if (controller) controller.abort();
    const mine = (controller = new AbortController()), name = req.name, here = { label: "yours", fileName: name };
    try {
      let text = req.text;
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
    if (mine === controller) { controller = null; draw(true); }
  }

  function act(id, data) {
    if (id === "lang") { lang = data.lang; history.replaceState(null, "", `?lang=${lang}`); build(); return; }
    if (id === "cancel") { if (controller) controller.abort(); else showExample(true); return; }
    if (id === "back") { if (controller) controller.abort(); controller = null; showExample(true); return; }
    if (id === "retry" && request) return void run(request);
    if (id === "file") return void run({ file: data.file, name: data.file.name });
    if (id === "paste") return void run({ text: data.text, name: W().pastedName });
    if (id === "day" && request) return void run({ ...request, options: { ...request.options, day: data.day } });
    if (id === "columns" && request) return void run({ ...request, options: { ...request.options, columns: data } });
  }
  function showExample(focus) {
    state = example ? { kind: "example", label: "example", answer: example } : { kind: "error", label: "example", error: "answers/example.json" };
    draw(focus);
  }

  // One state for a screenshot. The name of a file is hostile on purpose with &hostile: it must show as text.
  const SHOW = { reading: { kind: "reading" }, running: { kind: "running", done: 3 }, error: { kind: "error", error: "Worker stopped: out of memory" },
    unavailable: { kind: "unavailable" }, cancelled: { kind: "cancelled" } };
  async function start() {
    build();
    try { example = await answerFile("example"); } catch (e) { example = null; }
    try { whyAnswer = await answerFile("why"); } catch (e) { whyAnswer = null; }
    const want = params.get("state"), name = params.has("hostile") ? '<img src=x onerror="document.title=1">orders.csv' : "orders.csv";
    if (!want || want === "example") { showExample(false); return ready(); }
    if (SHOW[want]) { state = { ...SHOW[want], label: "yours", fileName: name }; draw(false); return ready(); }
    try {
      const answer = await answerFile(want.replace(/[^a-z]/g, ""));
      state = { kind: want === "partial" ? "running" : "final", label: want === "late" ? "late" : "yours", fileName: name, answer, done: answer.done };
    } catch (e) { state = { kind: "error", label: "yours", fileName: name, error: e.message }; }
    draw(false);
    ready();
  }
  const ready = () => app.setAttribute("data-ready", state.kind);
  for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
  start();
})();
