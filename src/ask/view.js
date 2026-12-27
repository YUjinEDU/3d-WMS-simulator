// Elements from the content of content.js. Text only: every string is set with textContent, attributes come from this
// file's constants or from numbers the page computed, never from a file. Uses a small part of the DOM (createElement,
// setAttribute, appendChild, replaceChildren, addEventListener) so scripts/test_ask_page.js can run it on a fake document.
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.AskView = make();
})(this, function () {
  "use strict";
  /** el("p", { class: "x" }, "text", child, ...): strings become text nodes, null and false are skipped. */
  function maker(doc) {
    return function el(tag, attrs) {
      const node = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "style") for (const [p, x] of Object.entries(v)) node.style.setProperty(p, x); // CSSOM: allowed by the page's CSP, unlike a style attribute
        else node.setAttribute(k, v === true ? "" : String(v));
      }
      for (let i = 2; i < arguments.length; i++) {
        const c = arguments[i];
        if (c === null || c === undefined || c === false) continue;
        for (const x of Array.isArray(c) ? c.flat(Infinity) : [c]) if (x !== null && x !== undefined && x !== false) node.appendChild(typeof x === "string" ? doc.createTextNode(x) : x);
      }
      return node;
    };
  }
  const pct = (x) => `${Math.max(0, Math.min(100, x)).toFixed(2)}%`;

  function chart(el, c) {
    const span = c.axis.to - c.axis.from, x = (m) => (100 * (m - c.axis.from)) / span;
    const line = () => (c.deadline ? el("span", { class: "deadline", style: { left: pct(x(c.deadline.at)) } }) : null);
    const rows = c.rows.map((r) => el("div", { class: `crow ${r.kind}${r.chosen ? " chosen" : ""}${r.beyond ? " beyond" : ""}`, title: r.title },
      el("span", { class: "clabel" }, r.label),
      el("span", { class: "track" }, line(), r.kind === "not" ? el("span", { class: "notext" }, r.note) : null,
        r.kind === "not" ? null : el("span", { class: "range", style: { left: pct(x(r.min)), width: pct(x(r.max) - x(r.min)) } }),
        r.kind === "not" ? null : el("span", { class: "dot", style: { left: pct(x(r.mean)) } })),
      el("span", { class: "cval" }, r.chosen ? [r.meanText, el("span", { class: "chosenword" }, ` · ${r.note}`)] : r.beyond ? `→ ${r.meanText}` : null)));
    const axis = el("div", { class: "crow axis" }, el("span", { class: "clabel" }),
      el("span", { class: "track" }, c.axis.ticks.map((t) => el("span", { class: "tick", style: { left: pct(x(t.at)) } }, t.text))), el("span", { class: "cval" }));
    return el("figure", { class: c.rows.some((r) => r.climb) ? "chart crews" : "chart" },
      (c.title || c.packers) && el("figcaption", null, [c.title, c.packers].filter(Boolean).join(" ")),
      el("div", { class: "plot", "aria-hidden": "true" }, rows, axis),
      (c.key || c.deadline) && el("p", { class: "key" }, c.key, c.deadline ? `${c.key ? " " : ""}${c.deadline.text}.` : null));
  }

  /** t.closed: inside a closed <details> whose summary is the caption; t.hideCaption: the caption for screen readers only. */
  function table(el, t) {
    const wrap = el("div", { class: "tablewrap", role: "region", "aria-label": t.caption, tabindex: "0" },
      el("table", null, el("caption", { class: t.closed || t.hideCaption ? "visually-hidden" : null }, t.caption),
        el("thead", null, el("tr", null, t.columns.map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", null, t.rows.map((r) => el("tr", null, r.map((cell, i) => (i === 0 ? el("th", { scope: "row" }, cell) : el("td", null, cell))))))),
      el("p", { class: "note" }, t.note));
    return t.closed ? el("details", { class: "numbers" }, el("summary", null, t.caption), wrap) : wrap;
  }
  // A list whose first sentences are open and the rest behind one line that says how many (content.js folded).
  const foldList = (el, head, f, cls) => (f && (f.open.length || f.more.length) ? el("section", { class: cls }, el("h3", null, head),
    f.open.length ? el("ul", null, f.open.map((i) => el("li", null, i))) : null,
    f.more.length ? el("details", { class: "fold" }, el("summary", null, f.moreText), el("ul", null, f.more.map((i) => el("li", null, i)))) : null) : null);
  const list = (el, head, items, cls) => (items && items.length ? el("section", { class: cls }, el("h3", null, head), el("ul", null, items.map((i) => el("li", null, i)))) : null);

  /**
   * The column form (content.js columnForm): one select per field, the file's own headers as options; order and product needed.
   * Sends { field: header, ... } for the fields chosen.
   */
  function columnsForm(el, f, W, on, id) {
    const selects = f.fields.map((x) => el("select", { id: `${id}-${x.field}` }, el("option", { value: "" }, x.need ? f.none : f.keep), f.header.map((h, i) => el("option", { value: String(i), selected: i === x.at }, h))));
    const say = el("p", { class: "formerror", role: "alert" });
    const form = el("form", { class: "choose" }, f.intro && el("p", null, f.intro), f.fields.map((x, i) => el("label", { for: `${id}-${x.field}` }, x.label, selects[i])), say, el("button", { type: "submit" }, f.run));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const chosen = {};
      f.fields.forEach((x, i) => { if (selects[i].value !== "") chosen[x.field] = f.header[+selects[i].value]; });
      const used = Object.values(chosen);
      if (!chosen.order || !chosen.sku || new Set(used).size !== used.length) { say.textContent = W.columnsSame; return; }
      on("columns", chosen);
    });
    return form;
  }

  /** The answer region. on(action, data) receives: back, cancel, retry, day {day} ("" for no day), columns { field: header }. */
  function answer(doc, m, W, on) {
    const el = maker(doc), head = m.headline || (m.refusal && m.refusal.head) || (m.error && m.error.head) || (m.progress && m.progress.text) || "";
    const button = (id, text, cls) => { const b = el("button", { type: "button", class: cls || "secondary", "data-action": id }, text); b.addEventListener("click", () => on(id)); return b; };
    const labels = { back: W.back, cancel: W.cancel, retry: W.retry };
    let form = null;
    if (m.days) {
      const select = el("select", { id: "ask-day" }, m.days.options.map((o) => el("option", { value: o.value, selected: o.selected }, o.text)));
      form = el("form", { class: "choose" }, el("h3", null, m.days.head), el("label", { for: "ask-day" }, m.days.intro), select, el("button", { type: "submit" }, m.days.run));
      form.addEventListener("submit", (e) => { e.preventDefault(); on("day", { day: select.value }); });
    }
    if (m.columns) form = columnsForm(el, m.columns, W, on, "ask-col");
    // What the reader is not sure of: one button per column that could be meant (it runs again with it).
    const ask = m.ask && el("div", { class: "ask" }, el("p", null, m.ask.intro), m.ask.questions.map((q) => el("div", { class: "question" }, el("h3", null, q.text),
      el("ul", { class: "choices" }, q.choices.map((c) => { const b = el("button", { type: "button", class: "primary" }, c.text); b.addEventListener("click", () => on("columns", c.option));
        return el("li", null, b, el("span", { class: "hint" }, [c.why, c.samples].filter(Boolean).join(". "))); })))));
    const reading = m.reading && el("div", { class: "reading" }, el("p", null, m.reading.text),
      m.reading.fix && el("details", null, el("summary", null, m.reading.fix.summary), columnsForm(el, m.reading.fix, W, on, "ask-fix")));
    // A file of several days: each day's answer under its title, its chart on the scale of the other.
    const parts = m.parts && m.parts.map((p) => el("section", { class: `part ${p.tone}` }, el("h3", null, p.title), el("p", { class: "partline" }, p.headline),
      p.chart && chart(el, p.chart), p.rest && el("p", { class: "rest" }, p.rest), p.limit && el("p", { class: "limit" }, p.limit)));
    // The reader's reasons are English for now: marked so, for a screen reader on the Korean page.
    const reasons = m.refusal && el("ul", { class: "reasons", lang: W.lang === "en" ? null : "en" }, m.refusal.reasons.map((r) => el("li", null, r)), m.refusal.more && el("li", null, m.refusal.more));
    return el("section", { class: `answer ${m.tone}`, "aria-labelledby": "ask-head" }, el("div", { class: "said" },
      m.label && el("p", { class: "label" }, m.label),
      reading,
      el("h2", { id: "ask-head", tabindex: "-1", class: m.headline ? "headline" : "headline small" }, head),
      m.rest && el("p", { class: "rest" }, m.rest),
      m.listRead && el("p", { class: "rest" }, m.listRead), // how one code of the visitor's list was read
      m.times && el("div", { id: "ask-times" }),
      m.caution && el("p", { class: "caution" }, el("a", { href: "#ask-step-room" }, m.caution)), // the way in to step 2, your warehouse
      m.notice && el("p", { class: "notice" }, m.notice),
      m.progress && el("div", { class: "progress" }, el("progress", { "aria-labelledby": "ask-head" }), m.headline ? el("p", null, m.progress.text) : null, m.progress.crews && el("p", null, m.progress.crews), m.progress.trying && el("p", null, m.progress.trying),
        m.progress.estimate && el("p", { class: "hint" }, m.progress.estimate), m.progress.background && el("p", { class: "hint" }, m.progress.background)),
      ask,
      m.refusal && (m.columns || m.ask ? el("details", null, el("summary", null, m.refusal.said), reasons) : reasons),
      m.refusal && m.refusal.next && el("p", null, m.refusal.next),
      m.error && el("p", null, m.error.text),
      m.error && m.error.detail && el("pre", { class: "detail" }, m.error.detail),
      // the charts first (the answer, on the first screen); the day select and the buttons after them
      parts,
      m.charts ? m.charts.map((c) => chart(el, c)) : m.chart && chart(el, m.chart),
      m.limit && el("p", { class: "limit" }, m.limit), // answer, picture, reason
      form,
      m.actions.length ? el("p", { class: "actions" }, m.actions.map((a) => button(a, labels[a], a === "retry" ? "primary" : "secondary"))) : null,
      m.problems && list(el, W.problemsHead, m.problems, "problems")));
  }

  /** Below the drop zone: the numbers as a table (closed) and the full lists of what was assumed and not covered. */
  function more(doc, m, W) {
    if (!m.table && !m.tables && !m.assumed && !m.notCovered) return null;
    const el = maker(doc);
    return el("section", { class: "more", "aria-labelledby": "ask-more-head" }, el("h2", { id: "ask-more-head" }, W.moreHead),
      (m.tables || [m.table]).filter(Boolean).map((t) => table(el, t)),
      (m.assumed || m.notCovered) && el("div", { class: "lists" }, foldList(el, W.assumedHead, m.assumed, "assumed"), foldList(el, W.notCoveredHead, m.notCovered, "uncovered")));
  }

  // "Show me in 3D" (days/why.json, watch.js)
  function why3d(el, W, on) {
    const note = el("p", { class: "notice", role: "status", hidden: true }), button = el("button", { type: "button", class: "primary" }, W.whyShow);
    button.addEventListener("click", () => on("moment", { button, note }));
    return el("div", null, el("p", { class: "actions" }, button, el("span", { class: "hint" }, W.whyShowHint)), note);
  }

  /** The why answer (content.js whyOf). */
  function why(doc, m, W, on) {
    const el = maker(doc);
    return el("section", { class: "why", "aria-labelledby": "ask-why-head" },
      el("h2", { id: "ask-why-head" }, m.head), el("p", { class: "label" }, m.intro),
      m.notice && el("p", { class: "notice" }, m.notice),
      el("div", { lang: m.lang === W.lang ? null : m.lang }, el("p", { class: "headline small" }, m.headline), m.rest && el("p", null, m.rest), m.causes && el("p", null, m.causes),
        m.show && why3d(el, W, on), table(el, m.table), m.problems && list(el, W.problemsHead, m.problems, "problems"),
        el("details", null, el("summary", null, m.assumed.head), el("ul", null, m.assumed.items.map((i) => el("li", null, i))))));
  }

  /** Everything around the answer. on(action, data): lang, file {file}, paste {text}, room {open}; the deadline is read with them. */
  function page(doc, W, links, on) {
    const el = maker(doc);
    const lang = el("a", { href: `?lang=${W.other}`, hreflang: W.other, lang: W.other, class: "lang", "aria-label": W.otherLabel }, W.otherName);
    lang.addEventListener("click", (e) => { e.preventDefault(); on("lang", { lang: W.other }); });
    const input = el("input", { type: "file", id: "ask-file", accept: ".csv,.tsv,.txt,.xlsx,text/csv", class: "visually-hidden" });
    input.addEventListener("change", () => { if (input.files && input.files[0]) on("file", { file: input.files[0] }); input.value = ""; });
    const deadline = el("input", { id: "ask-deadline", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "15:00", "aria-describedby": "ask-deadline-hint", size: "6" });
    const zone = el("div", { class: "drop", id: "ask-drop" }, el("p", { class: "droptext" }, W.drop), input, el("label", { for: "ask-file", class: "button" }, W.choose));
    for (const t of ["dragenter", "dragover"]) zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) on("file", { file: f }); });
    const paste = el("textarea", { id: "ask-paste", rows: "4", spellcheck: "false" });
    const pasteRun = el("button", { type: "button", class: "secondary" }, W.pasteRun);
    const roomOpen = el("button", { type: "button", class: "secondary", id: "ask-room-open", "aria-expanded": "false", "aria-controls": "ask-room" }, W.roomStep.open);
    roomOpen.addEventListener("click", () => on("room", { open: roomOpen.getAttribute("aria-expanded") !== "true" }));
    const roomClose = el("button", { type: "button", class: "secondary" }, W.roomStep.close);
    roomClose.addEventListener("click", () => on("room", { open: false }));
    const whatIf = el("button", { type: "button", class: "secondary" }, W.shelvesOpen);
    whatIf.addEventListener("click", () => on("room", { open: true, whatIf: true }));
    pasteRun.addEventListener("click", () => { if (paste.value.trim()) on("paste", { text: paste.value }); });
    const watchDay = el("button", { type: "button", class: "primary", id: "ask-watch-day", "data-watch-day": "", hidden: true }, W.watchDay);
    watchDay.addEventListener("click", () => on("watch", {}));
    return el("div", { class: "page" },
      el("a", { href: "#ask-answer", class: "skip" }, W.skip),
      el("header", { class: "top" }, el("div", null, el("h1", null, W.title), el("p", { class: "tagline" }, W.tagline),
        el("p", { class: "tojump" }, el("a", { href: "#ask-yours" }, W.yoursHead))), lang), // a phone's first screen: the way to the file
      el("main", { id: "ask-main" },
        // The answer, the day played through (race.js), the visitor's own orders and room (beside it from 900 px), the rest.
        el("div", { id: "ask-answer", class: "answerslot" }),
        el("div", { id: "ask-race", class: "answerslot" }),
        el("section", { class: "yours", "aria-labelledby": "ask-yours" },
          el("h2", { id: "ask-yours" }, W.yoursHead),
          el("ol", { class: "steps" },
            el("li", { id: "ask-step-orders" }, el("h3", null, el("span", { class: "stepno", "aria-hidden": "true" }, "1"), W.stepOrders),
              el("p", { class: "privacy" }, W.privacy), links.standIn ? el("p", { class: "notice" }, W.standInNote) : null, zone,
              el("p", null, W.yoursIntro),
              el("p", { class: "field" }, el("label", { for: "ask-deadline" }, W.deadlineLabel), deadline, el("span", { id: "ask-deadline-hint", class: "hint" }, W.deadlineHint)),
              el("p", { class: "field" }, el("label", { for: "ask-paste" }, W.pasteLabel), paste, pasteRun),
              el("p", null, el("a", { href: links.exampleFile, download: "" }, W.exampleFile))),
            // which room is played, in one line, and the button that opens the form (page.js roomLine)
            el("li", { id: "ask-step-room", tabindex: "-1" }, el("h3", null, el("span", { class: "stepno", "aria-hidden": "true" }, "2"), W.roomStep.head),
              el("p", { id: "ask-room-line" }, W.roomStep.example), el("p", { id: "ask-room-note", class: "hint" }), el("p", null, roomOpen)))),
        // the room form (room.js, mounted when step 2 opens it): after the steps, so a phone opens it under its button
        el("div", { id: "ask-room", class: "answerslot", tabindex: "-1", hidden: true }, el("p", { class: "roomclose" }, roomClose), el("div", { id: "ask-room-form" })),
        el("div", { id: "ask-more", class: "answerslot" }),
        el("div", { id: "ask-why", class: "answerslot" }),
        el("section", { class: "coming", "aria-labelledby": "ask-coming" }, el("h2", { id: "ask-coming" }, W.shelvesHead), el("p", null, W.shelvesText), el("p", null, whatIf)),
        el("section", { class: "watch", "aria-labelledby": "ask-watch" }, el("h2", { id: "ask-watch" }, W.watchHead), el("p", null, W.watchText),
          // page.js watchLine: the button when the answer has a day, the room's sentence for a room
          el("p", { id: "ask-watch-what", class: "hint" }), el("p", { id: "ask-watch-room", class: "notice" }),
          el("p", { class: "actions" }, watchDay, el("a", { href: links.threeD, class: "button secondary" }, W.watchLink)),
          el("p", { id: "ask-watch-note", class: "notice", role: "status", "aria-live": "polite" })),
        el("section", { class: "glossary", "aria-labelledby": "ask-words" }, el("h2", { id: "ask-words" }, W.wordsHead),
          el("dl", null, W.glossary.map(([t, d]) => [el("dt", null, t), el("dd", null, d)])))),
      el("footer", null, el("p", null, W.credit, " ", el("a", { href: W.creditLink }, W.creditLink)), el("p", null, W.licence)),
      el("p", { id: "ask-status", class: "visually-hidden", role: "status", "aria-live": "polite" }));
  }
  return { answer, more, why, page, maker };
});
