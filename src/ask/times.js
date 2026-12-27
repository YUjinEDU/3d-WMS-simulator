// The shop's working day under the answer's own sentences about it: when people assumed when work starts and when the day's
// orders close (a web shop's times, round the clock: people's ask, docs/design/workday.md), two fields filled with what was
// assumed and one button that plays the day again with them. Loaded only for such an answer (page.js timesBox), with
// times.words.<lang>.js. window.AskTimes.mount(slot, workday, given, W, onRun): given, the times the visitor gave before
// ({ start, cutoff }, kept by the page for every later file); onRun({ start?, cutoff? }) with the times written, an empty
// field left out (people assumes it again).
(function () {
  "use strict";
  const CLOCK = /^([01]?\d|2[0-3]):[0-5]\d$/, KEYS = ["start", "cutoff"], CAP = { start: "Start", cutoff: "Cutoff" };
  function mount(slot, wd, given, W, onRun) {
    const said = !!(given.start || given.cutoff);
    // a working day's own times (nothing assumed) and nothing given: nothing to ask
    if (!wd || !(wd.assumed.start || wd.assumed.cutoff || said)) return void slot.replaceChildren();
    const el = window.AskView.maker(document);
    const fields = KEYS.map((k) => {
      const input = el("input", { id: `ask-${k}`, type: "text", inputmode: "numeric", autocomplete: "off", size: "6", "aria-describedby": `ask-${k}-hint` });
      input.value = given[k] || wd[k] || "";
      const hint = el("span", { id: `ask-${k}-hint`, class: "hint" }, W[`times${CAP[k]}Hint`]);
      return { k, input, hint, p: el("div", { class: "field" }, el("label", { for: `ask-${k}` }, W[`times${CAP[k]}`]), input, hint) };
    });
    const button = el("button", { type: "button", class: "primary" }, W.timesRun);
    button.addEventListener("click", () => {
      const t = {};
      let bad = null;
      for (const f of fields) {
        const v = f.input.value.trim(), wrong = v !== "" && !CLOCK.test(v);
        f.input.setAttribute("aria-invalid", String(wrong));
        f.hint.textContent = wrong ? W.timesBad(v) : W[`times${CAP[f.k]}Hint`];
        if (wrong) bad = bad || f.input; else if (v) t[f.k] = v;
      }
      if (bad) return void bad.focus(); // said beside the field, as the deadline is; nothing runs
      onRun(t);
    });
    slot.replaceChildren(el("div", { class: "choose times" }, el("p", null, said ? W.timesGiven : W.timesAssumed), fields.map((f) => f.p), button));
  }
  window.AskTimes = { mount };
})();
