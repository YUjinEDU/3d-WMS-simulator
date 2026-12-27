// The page's half of step 2, "Your warehouse", loaded when the form opens or the address has a room (page.js step()), so it
// is not in the first download: the form mounted (room.js, its count roomlab.js, room.css and room.words.<lang>.js load
// with it), the visitor's room kept, the deadline once more before the people button, and the answer asked in the room.
// window.AskRoomStep(page) -> { form(orders), people(), ofAddress() }; page: what page.js shares (see page.js step()).
(function () {
  "use strict";
  window.AskRoomStep = function (page) {
    const W = page.W, RMW = (l) => (window.ASK_ROOM_WORDS || {})[l];
    let style = null, shown = null, orders = null, both = null;
    // The last answer asked in each room (the people buttons): { name, room as asked, crew and finish in words }; both said
    // under the changed room's button when both are for the same file and the rooms are still as asked.
    const asked = { now: null, then: null };
    const files = () => {
      style = style || document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href: page.at("room.css") }));
      const l = page.lang();
      return Promise.all([page.script("room.js", () => window.AskRoom), page.script("roomlab.js", () => window.AskRoomLab), page.script(`room.words.${l}.js`, () => RMW(l))]);
    };
    const same = (a, b) => a === b || (!!a && !!b && a.text === b.text && JSON.stringify(a.columns) === JSON.stringify(b.columns));
    // The form writes its room into the address at once; its first guess is taken out again, so that a reload does not call it the visitor's.
    const unsaid = () => { const q = new URLSearchParams(location.search); q.delete("room"); q.delete("then"); history.replaceState(history.state, "", `?${q}${location.hash || ""}`); };

    /** The form in its slot, with the orders of the visitor's file (undefined: the ones it has). The room is the visitor's once
     * they changed a number of it or the address had one; until then it is the form's guess, kept only to say it and to ask in
     * it when the people button is pressed, out of the address, and guessed again for every file (page.js run asks a later file
     * in the visitor's room only). */
    // whatIf: with "What if I change it?" open (the page's "Try a change")
    function form(o, whatIf) {
      if (o !== undefined) orders = o;
      const slot = document.getElementById("ask-room-form"), lang = page.lang();
      if (!page.open() || !slot) return;
      if (shown && shown.slot === slot && same(shown.orders, orders) && shown.lang === lang) { const a = shown.api, s = a && (a.inner ? a.inner() : a); if (whatIf && s && s.whatIf) s.whatIf(); return; }
      if (!window.AskRoom || !window.AskRoomLab || !RMW(lang)) return void files().then(() => form(undefined, whatIf), () => { slot.textContent = W().roomStep.notLoaded; });
      shown = { slot, orders, lang };
      const where = () => { const a = shown.api, s = a && (a.inner ? a.inner() : a); return s && s.state ? s.state().where : null; };
      const keep = (r) => page.setRoom({ ...r, where: where() ?? (page.room() && page.room().where) });
      both = window.AskView.maker(document)("p", { class: "rm-both", "aria-live": "polite" });
      shown.api = window.AskRoom.mount(slot, orders, { lang, words: RMW(lang), address: true, whatIf: !!whatIf, beforePeople: deadlineField(), afterThen: both,
        onRoom: (r) => { if (!r.guessed) keep(r); else { unsaid(); if (page.room() && page.room().guessed) keep(r); } sayBoth(); },
        onPeople: (r, which) => { keep(r); ask(which); } });
      sayBoth();
    }
    // The deadline once more just before the people button (the page's own field, kept the same both ways; not compulsory):
    // without one the answer can only list the crews.
    function deadlineField() {
      const el = window.AskView.maker(document), pageField = document.getElementById("ask-deadline"), w = W();
      const input = el("input", { id: "ask-room-deadline", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "15:00", "aria-describedby": "ask-room-deadline-hint", size: "6" });
      input.value = pageField ? pageField.value : "";
      input.addEventListener("input", () => { const p = document.getElementById("ask-deadline"); if (p) p.value = input.value; });
      if (pageField) pageField.addEventListener("input", () => { input.value = pageField.value; });
      return el("p", { class: "field" }, el("label", { for: "ask-room-deadline" }, w.deadlineLabel), input, el("span", { id: "ask-room-deadline-hint", class: "hint" }, w.roomStep.deadlineHint));
    }
    /** The room as people takes it (question.js open(): lengths in metres, carry and pace only when said, products where they
     * stand); which "then": the changed room of "What if I change it?". */
    function people(which) {
      const room = page.room();
      if (!room) return null;
      const then = which === "then" && room.then, { carry, pace, ...r } = then || room.room, where = (then && room.thenWhere) || room.where;
      return { ...r, ...(carry && { carry }), ...(pace && { pace }), ...(where && where !== "unknown" && { products: where }) };
    }
    // the crew of an answer and when its last order is packed, in the form's words
    function crewOf(d) {
      const w = RMW(page.lang()), row = d.shown && (d.rows || []).find((x) => x.pickers === d.shown && (x.packers === undefined || x.packers === d.packers));
      if (!w || !w.crewAt) return null;
      if (!row || !row.packed) return w.crewNone;
      const at = d.originClock ? (([h, m]) => h * 60 + m)(d.originClock.split(":").map(Number)) + Math.round(row.packed.mean) : null;
      return w.crewAt(d.shown, at === null ? W().duration(Math.round(row.packed.mean)) : `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`);
    }
    function sayBoth() {
      const n = asked.now, t = asked.then, w = RMW(page.lang()), now = (x) => x && JSON.stringify(x.room) === JSON.stringify(people(x.which));
      if (both) both.textContent = n && t && w && n.name === t.name && now(n) && now(t) ? w.bothRooms(n.crew, t.crew) : "";
    }
    // "How many people does this room need?": the visitor's own file shown above in their room, or the example's orders when
    // they gave none yet. Every later file is asked in the room too (page.js run).
    function ask(which = "now") {
      const request = page.request(), own = request && page.state().label !== "example" && !request.exampleOrders;
      const field = document.getElementById("ask-room-deadline"), pageField = document.getElementById("ask-deadline"), hint = document.getElementById("ask-room-deadline-hint");
      if (field && pageField) pageField.value = field.value;
      const due = page.deadline();
      if (due === undefined) { // said beside both fields; the visitor is at the form's
        if (field) { field.setAttribute("aria-invalid", "true"); hint.textContent = W().deadlineBad(field.value.trim()); field.focus(); }
        return;
      }
      if (field) { field.setAttribute("aria-invalid", "false"); hint.textContent = W().roomStep.deadlineHint; }
      const unit = page.room().unit, room = people(which), changed = which === "then";
      // the answer kept for the line on both rooms, once it is final and for one day
      const kept = (name) => () => { const s = page.state(); if (s.kind === "final" && s.answer && s.answer.decision && !s.answer.parts) asked[which] = { which, name, room, crew: crewOf(s.answer.decision) }; sayBoth(); };
      if (own) return void page.run({ ...request, changed, options: { ...request.options, deadline: due, room, unit } }).then(kept(request.name));
      fetch(page.exampleFile).then((r) => r.text()).then((text) => page.run({ text, name: page.exampleName, exampleOrders: true, changed, options: { deadline: due, room, unit } }).then(kept(page.exampleName)),
        (e) => page.show({ label: "yours", inRoom: true, exampleOrders: true, kind: "error", error: e.message }));
    }
    /** A room in the address (?room=, the visitor's own, from a link or a reload): said in step 2 before the form opens. */
    function ofAddress() {
      files().then(() => {
        const rc = window.AskRoomLab.rc, d = window.AskRoom.decode(rc, page.params.get("room"));
        if (d && !page.room()) page.setRoom({ room: { ...window.AskRoom.formOfRoom(rc, d.room), carry: d.room.carry, pace: d.room.pace }, unit: d.unit || "m", where: d.products });
      }, () => {});
    }
    return { form, people, ofAddress };
  };
})();
