// The answer to take along: in a fold under a finished answer, "Copy as text" and "Print", for whoever has to show the
// answer to a boss or a partner. Loaded with take.words.<lang>.js once an answer is there (page.js take); it loads take.css
// itself (the print style), from where this file came. Nothing leaves the visitor's computer: the text goes to their own
// clipboard and the page to their browser's own print window.
//
// The text is the page's own sentences, from the content model that view.js shows (content.js contentOf): the label (the file's
// name, or the example's day), the day chosen in a file of several days, the headline and the rest of its paragraph, how the
// visitor's list of places was read, each day's
// answer, the room the answer was asked in (in step 2's words), the numbers as one line per crew, what was assumed (all of it),
// and the page's title and name with its address. Left out: the line that says how the file was read (it quotes the
// file's headers) and the problems found in the file (they can quote its rows).
//
// window.AskTake.mount(section, model, W, TW, state, request): the fold at the end of the folds under the answer section; W the page's words, TW
// these. AskTake.text(model, W, asked, address): the text alone (asked: the request's options when the answer is in a room).
// AskTake.prepare() / restore(): the page made ready for print and back (also on beforeprint and afterprint): the numbers and
// what was assumed unfolded, the drawing of the room the answer was asked in under the answer.
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(require("./content.js"));
  else root.AskTake = make(root.AskContent);
})(this, function (C) {
  "use strict";
  // take.css beside this file (the page's files are in ask/, the page itself may be at the site's root)
  const STYLE = typeof document === "object" && document.currentScript && document.currentScript.src ? document.currentScript.src.replace(/take\.js(?=\?|$)/, "take.css") : null;
  const FT = 0.3048, len = (m, unit) => (unit === "ft" ? `${(m / FT).toFixed(m / FT >= 20 ? 0 : 1)} ft` : `${+m.toFixed(1)} m`);

  /** Step 2's line for the room in the request (page.js roomLine says the same of the room in the form). */
  function roomLine(W, asked) {
    const r = asked && asked.room, w = W.roomStep;
    if (!r) return null;
    return w.yours(r.aisles, len(r.aisleLengthM, asked.unit), r.levels, r.carry ? w.carry[r.carry] || w.carryOther(r.carry) : null);
  }
  // One line per crew: "Pickers: 3 · Packers: 2 · Last order packed: 12:24 · …", the table's own headers (a dash is left out).
  const rowsOf = (t) => [t.caption, ...t.rows.map((r) => r.map((c, i) => (c === "–" || c === "" ? null : `${t.columns[i]}: ${c}`)).filter(Boolean).join(" · "))];

  function text(m, W, asked, address) {
    const out = [], put = (...x) => out.push(...x.filter((s) => s !== null && s !== undefined && s !== false));
    const day = m.days && m.days.options.find((o) => o.selected && o.value);
    put(m.label, day && day.text, "", m.headline, m.rest, m.restMore, m.listRead);
    for (const p of m.parts || []) put("", `${p.title}: ${p.headline}`, p.rest, p.restMore, p.limit);
    put(m.limit, roomLine(W, asked), m.caution);
    for (const t of (m.tables || [m.table]).filter(Boolean)) put("", ...rowsOf(t));
    const a = m.assumed && [...m.assumed.open, ...m.assumed.more];
    if (a && a.length) put("", W.assumedHead, ...a.map((s) => `- ${s}`));
    put("", `${W.title} · ${W.name}`, address);
    return out.join("\n").replace(/\n{3,}/g, "\n\n");
  }

  let now = null; // { sec, text, room: the room's drawing cloned when the answer came, or null }
  const undo = [], drawings = new WeakMap();
  const address = () => String(location.href).split(/[?#]/)[0];

  /** The room's drawing as it stands when the answer comes, if the form shows the room the answer was asked in. */
  function drawingOf(state, W, asked) {
    if (drawings.has(state)) return drawings.get(state);
    const line = document.getElementById("ask-room-line"), form = document.getElementById("ask-room-form");
    const figs = form && line && line.textContent === roomLine(W, asked) ? [...form.querySelectorAll(".rm-figure")].filter((f) => !f.hidden) : [];
    const node = figs.length ? Object.assign(document.createElement("div"), { className: "rm take-room" }) : null;
    for (const f of figs) node.appendChild(f.cloneNode(true));
    drawings.set(state, node);
    return node;
  }

  function prepare() {
    restore();
    if (!now || !now.sec.isConnected) return;
    for (const d of document.querySelectorAll("#ask-more .numbers, #ask-more .assumed")) if (!d.open) { d.open = true; undo.push(() => { d.open = false; }); }
    if (now.room) { const r = now.room.cloneNode(true); now.sec.appendChild(r); undo.push(() => r.remove()); }
  }
  function restore() { while (undo.length) undo.pop()(); }

  function mount(sec, m, W, TW, state, request) {
    const el = window.AskView.maker(document), asked = state.inRoom && request && request.options && request.options.room ? request.options : null;
    if (STYLE && !document.getElementById("ask-take-style")) document.head.appendChild(Object.assign(document.createElement("link"), { id: "ask-take-style", rel: "stylesheet", href: STYLE }));
    now = { sec, text: () => text(m, W, asked, address()), room: asked && document.querySelector ? drawingOf(state, W, asked) : null };
    const said = el("span", { class: "hint", role: "status" }), box = el("div");
    const button = (t, f) => { const b = el("button", { type: "button", class: "secondary" }, t); b.addEventListener("click", f); return b; };
    const shown = (t) => { // the browser would not copy: the text selected, for the visitor's own Ctrl+C
      const area = el("textarea", { rows: "8", readonly: true, "aria-label": TW.textLabel });
      area.value = t;
      box.replaceChildren(area);
      said.textContent = TW.copyBy;
      area.focus();
      area.select();
    };
    const copy = () => {
      const t = now.text(), clip = typeof navigator === "object" && navigator.clipboard;
      if (!clip || !clip.writeText) return shown(t);
      clip.writeText(t).then(() => { box.replaceChildren(); said.textContent = TW.copied; }, () => shown(t));
    };
    const take = el("div", { class: "take" }, el("p", null, button(TW.copy, copy), " ", button(TW.print, () => { prepare(); window.print(); restore(); }), " ", said), box);
    const more = document.getElementById("ask-more");
    ((more && more.firstChild) || sec.firstChild).appendChild(el("details", { class: "fold takefold" }, el("summary", null, TW.head), take));
  }

  if (typeof window === "object" && window.addEventListener) { window.addEventListener("beforeprint", prepare); window.addEventListener("afterprint", restore); }
  return { mount, text, roomLine, prepare, restore, copyText: () => (now ? now.text() : "") };
});
