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
    return el("figure", { class: "chart" },
      el("figcaption", null, c.title),
      el("div", { class: "plot", "aria-hidden": "true" }, rows, axis),
      el("p", { class: "key" }, c.key, c.deadline ? ` ${c.deadline.text}.` : null));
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
  const list = (el, head, items, cls) => (items && items.length ? el("section", { class: cls }, el("h3", null, head), el("ul", null, items.map((i) => el("li", null, i)))) : null);

  /** The answer region. on(action, data) receives: back, cancel, retry, day {day}, columns {order, sku}. */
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
    if (m.columns) {
      const select = (id) => el("select", { id }, el("option", { value: "" }, m.columns.none), m.columns.header.map((h, i) => el("option", { value: String(i) }, h)));
      const order = select("ask-col-order"), sku = select("ask-col-sku"), pick = (s, text) => el("label", { for: s.getAttribute("id") }, text, s);
      const say = el("p", { class: "formerror", role: "alert" });
      form = el("form", { class: "choose" }, el("p", null, m.columns.intro), pick(order, m.columns.order), pick(sku, m.columns.sku), say, el("button", { type: "submit" }, m.columns.run));
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const o = order.value, s = sku.value;
        if (o === "" || s === "" || o === s) { say.textContent = W.columnsSame; return; }
        on("columns", { order: m.columns.header[+o], sku: m.columns.header[+s] });
      });
    }
    // The reader's reasons are English for now: marked so, for a screen reader on the Korean page.
    const reasons = m.refusal && el("ul", { class: "reasons", lang: W.lang === "en" ? null : "en" }, m.refusal.reasons.map((r) => el("li", null, r)), m.refusal.more && el("li", null, m.refusal.more));
    return el("section", { class: `answer ${m.tone}`, "aria-labelledby": "ask-head" }, el("div", { class: "said" },
      m.label && el("p", { class: "label" }, m.label),
      el("h2", { id: "ask-head", tabindex: "-1", class: m.headline ? "headline" : "headline small" }, head),
      m.rest && el("p", { class: "rest" }, m.rest),
      m.caution && el("p", { class: "caution" }, m.caution),
      m.limit && el("p", { class: "limit" }, m.limit),
      m.notice && el("p", { class: "notice" }, m.notice),
      m.progress && el("div", { class: "progress" }, el("progress", { "aria-labelledby": "ask-head" }), m.headline ? el("p", null, m.progress.text) : null, m.progress.crews && el("p", null, m.progress.crews),
        m.progress.estimate && el("p", { class: "hint" }, m.progress.estimate), m.progress.background && el("p", { class: "hint" }, m.progress.background)),
      m.refusal && (m.columns ? el("details", null, el("summary", null, m.refusal.said), reasons) : reasons),
      m.refusal && m.refusal.next && el("p", null, m.refusal.next),
      m.error && el("p", null, m.error.text),
      m.error && m.error.detail && el("pre", { class: "detail" }, m.error.detail),
      form,
      m.actions.length ? el("p", { class: "actions" }, m.actions.map((a) => button(a, labels[a], a === "retry" ? "primary" : "secondary"))) : null,
      m.charts ? m.charts.map((c) => chart(el, c)) : m.chart && chart(el, m.chart),
      m.problems && list(el, W.problemsHead, m.problems, "problems")));
  }

  /** Below the drop zone: the numbers as a table (closed) and the full lists of what was assumed and not covered. */
  function more(doc, m, W) {
    if (!m.table && !m.assumed && !m.notCovered) return null;
    const el = maker(doc);
    return el("section", { class: "more", "aria-labelledby": "ask-more-head" }, el("h2", { id: "ask-more-head" }, W.moreHead),
      m.table && table(el, m.table),
      (m.assumed || m.notCovered) && el("div", { class: "lists" }, list(el, W.assumedHead, m.assumed, "assumed"), list(el, W.notCoveredHead, m.notCovered, "uncovered")));
  }

  /** The why answer (content.js whyOf). */
  function why(doc, m, W) {
    const el = maker(doc);
    return el("section", { class: "why", "aria-labelledby": "ask-why-head" },
      el("h2", { id: "ask-why-head" }, m.head), el("p", { class: "label" }, m.intro),
      m.notice && el("p", { class: "notice" }, m.notice),
      el("div", { lang: W.lang === "en" ? null : "en" }, el("p", { class: "headline small" }, m.headline), m.rest && el("p", null, m.rest), m.causes && el("p", null, m.causes),
        m.moment && el("p", { class: "hint" }, m.moment), table(el, m.table), m.problems && list(el, W.problemsHead, m.problems, "problems"),
        el("details", null, el("summary", null, m.assumed.head), el("ul", null, m.assumed.items.map((i) => el("li", null, i))))));
  }

  /** Everything around the answer. on(action, data): lang, file {file}, paste {text}, deadline is read with them. */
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
    pasteRun.addEventListener("click", () => { if (paste.value.trim()) on("paste", { text: paste.value }); });
    return el("div", { class: "page" },
      el("a", { href: "#ask-answer", class: "skip" }, W.skip),
      el("header", { class: "top" }, el("div", null, el("h1", null, W.title), el("p", { class: "tagline" }, W.tagline)), lang),
      el("main", null,
        // The answer, then the visitor's own file (beside it from 900 px, right after the chart on a phone), then the rest.
        el("div", { id: "ask-answer", class: "answerslot" }),
        el("section", { class: "yours", "aria-labelledby": "ask-yours" },
          el("h2", { id: "ask-yours" }, W.yoursHead), el("p", { class: "privacy" }, W.privacy), links.standIn ? el("p", { class: "notice" }, W.standInNote) : null, zone,
          el("p", null, W.yoursIntro),
          el("p", { class: "field" }, el("label", { for: "ask-deadline" }, W.deadlineLabel), deadline, el("span", { id: "ask-deadline-hint", class: "hint" }, W.deadlineHint)),
          el("p", { class: "field" }, el("label", { for: "ask-paste" }, W.pasteLabel), paste, pasteRun),
          el("p", null, el("a", { href: links.exampleFile, download: "" }, W.exampleFile))),
        el("div", { id: "ask-more", class: "answerslot" }),
        el("div", { id: "ask-why", class: "answerslot" }),
        el("section", { class: "coming", "aria-labelledby": "ask-coming" }, el("h2", { id: "ask-coming" }, W.comingHead),
          el("dl", null, W.coming.map((c) => [el("dt", null, c.q), el("dd", null, c.a)]))),
        el("section", { class: "watch", "aria-labelledby": "ask-watch" }, el("h2", { id: "ask-watch" }, W.watchHead), el("p", null, W.watchText),
          el("p", null, el("a", { href: links.threeD, class: "button" }, W.watchLink))),
        el("section", { class: "glossary", "aria-labelledby": "ask-words" }, el("h2", { id: "ask-words" }, W.wordsHead),
          el("dl", null, W.glossary.map(([t, d]) => [el("dt", null, t), el("dd", null, d)])))),
      el("footer", null, el("p", null, W.credit, " ", el("a", { href: W.creditLink }, W.creditLink)), el("p", null, W.licence)),
      el("p", { id: "ask-status", class: "visually-hidden", role: "status", "aria-live": "polite" }));
  }
  return { answer, more, why, page, maker };
});
