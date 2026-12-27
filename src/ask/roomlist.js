"use strict";
// The visitor's list of where products stand, in the room form: src/ask/room.js loads this file the first time a list is
// chosen. The file is read as the people tool reads one (ctx.read: AskEngine.text reads CP949, UTF-16 and a workbook's
// sheet; without the engine, the file's own text), then given to the form (api.setList), which counts it. Shown here: the
// list's own questions (which column, which part of a code) and refusals in listForm's words (lab/lib/listForm.js), what it
// says about the room and one code as read, and why it is not used when it does not fit the room.
// docs/design/two-rooms.md, "The list in the form".
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.AskRoomList = make();
})(typeof self !== "undefined" ? self : this, () => {
  /**
   * box: the element under the list's field; file: the File chosen; ctx: { api (the form's), W (its words), lang, lab
   * (AskRoomLab), el (its element maker), read(file) -> Promise of the text, current() -> listForm's answer now, onRemove() }.
   * -> Promise of render(): the part drawn again from the form's state (room.js calls it on every update), or null.
   */
  async function show(box, file, ctx) {
    const { api, W, lang, lab, el } = ctx, L = W.list, say = (t, c) => el("p", { class: c || "rm-hint" }, t);
    const remove = el("button", { type: "button", class: "rm-list-remove" }, L.remove);
    remove.addEventListener("click", () => { ctx.onRemove(); box.replaceChildren(); api.setList(null); });
    box.replaceChildren(say(L.reading));
    let text;
    try { text = await ctx.read(file); } catch (e) { if (ctx.live()) box.replaceChildren(say(L.unread(String((e && e.message) || e)), "rm-list-no"), remove); return null; }
    if (!ctx.live()) return null; // another file was chosen while this one was read
    const settings = {}, picks = {};
    let asked = null, shown = null;
    // Read again with the settings; the parts asked the first time are read by the reader's own guess, shown checked to change.
    const set = () => {
      api.setList(text, settings);
      const f = ctx.current();
      if (f && f.parts && !f.ok && settings.parts === undefined) { asked = f.parts; settings.parts = f.parts.guess; api.setList(text, settings); }
      render();
    };
    // One question as radio buttons; pick(choice) changes the settings, and the list is read again.
    const radios = (name, legend, choices, checked, pick) => el("fieldset", { class: "rm-where" }, el("legend", null, legend), choices.map((c, i) => {
      const id = `rm-list-${name}-${i}`, r = el("input", { type: "radio", name: `rm-list-${name}`, id, value: String(i) });
      r.checked = i === checked;
      r.addEventListener("change", () => { if (r.checked) { pick(c); set(); } });
      return el("label", { for: id, class: "rm-choice" }, r, el("span", null, c.text));
    }));
    function render() {
      const f = ctx.current(), p = api.payload(), now = api.state().now;
      if (!f) return;
      // Drawn again only when what it shows changed (a number of the room typed leaves the questions as they are).
      const key = JSON.stringify([settings, !!p.list, now.aisles, lang]);
      if (key === shown) return;
      shown = key;
      const out = [say(L.named(file.name), "rm-list-name")];
      if (f.parts) asked = f.parts;
      if (f.refused) out.push(say(f.refused.words[lang], f.columns ? "rm-hint" : "rm-list-no"));
      for (const a of f.columns || []) {
        const choices = a.choices.map((c) => ({ text: c.samples.length ? `${c.column} ${L.samples(c.samples.join(", "))}` : c.column, columns: c.columns }));
        out.push(radios(a.field, L.column[a.field] || a.label, choices, -1, (c) => { settings.columns = { ...settings.columns, ...c.columns }; }));
      }
      // Which part of a code is the aisle, the bay and the shelf: asked once, kept to change (the reader's guess at first).
      if (asked) {
        if (f.parts) out.push(say(f.parts.words[lang]));
        const cut = asked.best && asked.best.cut, at = (q) => (q.role in picks ? picks[q.role] : q.best ?? null);
        for (const q of asked.questions) {
          const choices = [...q.choices.map((c) => ({ text: c.text, part: c.part })), { text: L.none, part: null }];
          out.push(radios(q.role, L.role[q.role], choices, choices.findIndex((c) => c.part === at(q)), (c) => {
            for (const x of asked.questions) picks[x.role] = at(x);
            picks[q.role] = c.part;
            settings.parts = lab.partsSetting({ ...picks, ...(cut && { cut }) });
          }));
        }
      }
      if (f.ok) {
        out.push(say(f.room.words[lang]), ...(f.read ? [say(f.read.words[lang])] : []));
        if (!p.list) out.push(say(now.aisles !== f.room.aisles ? L.notUsed(f.room.aisles, now.aisles) : L.full, "rm-list-no"));
      }
      box.replaceChildren(...out, remove);
    }
    set();
    return render;
  }
  return { show };
});
