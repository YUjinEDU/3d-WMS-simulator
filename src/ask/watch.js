// The hand-over of "Watch this day in 3D" and "Show me in 3D" (docs/design/see-your-day.md, docs/design/why-late.md), loaded when a visitor first presses one of them, so that the
// first download does not carry it: the day's text under the key the 3D page reads, then the 3D page. The day stays in this browser: not in the address, not sent.
// go({ button, note, W, lang, at, engine, kind, here, still, threeD }): kind "day" is the example's days/example.json or the engine's own day (engine.watch), "why" is days/why.json.
(function () {
  "use strict";
  const DAY_KEY = "warehouse-day"; // src/core/session/yourDay.js KEY (scripts/test_watch_day.js compares)
  const ANSWER_KEY = "warehouse-answer"; // src/core/people.js ANSWER_KEY: this page's address (the room is behind the #), for the 3D page's "Back to the answer"
  window.AskWatch = {
    async go({ button, note, W, lang, at, engine, kind, here, still, threeD }) {
      const say = (text) => { note.textContent = text; note.hidden = !text; };
      button.disabled = true;
      say(W.watchBusy);
      try {
        let text;
        if (kind === "day" && here.kind !== "example") text = await engine.watch();
        else { const file = kind === "why" ? "days/why.json" : "days/example.json", r = await fetch(at(file)); if (!r.ok) throw Error(`${file}: ${r.status}`); text = await r.text(); }
        if (!still()) return; // another answer came while the day was made: this one is not on the page any more
        try { localStorage.setItem(DAY_KEY, text); } catch (e) { say(W.watchBlocked); return; } // refused or full: the answer stays
        say("");
        try { sessionStorage.setItem(ANSWER_KEY, location.href); } catch (e) { /* the 3D page then goes back to the plain page */ }
        location.assign(`${threeD}?lang=${lang}`); // the language of this page goes with the visitor
      } catch (e) { if (still()) say(W.watchFailed(e.message)); } finally { button.disabled = false; }
    },
  };
})();
