// The page's half of step 2, "Your warehouse", loaded when the form opens or the address has a room (page.js step()), so it
// is not in the first download: the form mounted (room.js, its count roomlab.js, room.css and room.words.<lang>.js load
// with it), the visitor's room kept, the deadline once more before the people button, and the answer asked in the room.
// window.AskRoomStep(page) -> { form(orders), people(), ofAddress() }; page: what page.js shares (see page.js step()).
(function () {
  "use strict";
  window.AskRoomStep = function (page) {
    const W = page.W, RMW = (l) => (window.ASK_ROOM_WORDS || {})[l];
    let style = null, shown = null, orders = null, both = null;
    // The last answer asked in each room (the people buttons): { which, key (keyOf), room as asked, crew and finish in words };
    // both said under the changed room's button when all but the room was the same and the rooms are still as asked.
    const asked = { now: null, then: null };
    // A link inside the page (#ask-step-room, #ask-answer, #ask-yours) while the address holds the room (#room=, room.js
    // addressWith): it goes to its place, scrolled to and focused, without changing the address, so the room stays in it for a
    // reload or a link sent on. Without a room in the address the link does what links do.
    document.addEventListener("click", (e) => {
      const a = e.target && e.target.closest ? e.target.closest("a") : null, href = a && a.getAttribute("href");
      if (!href || !/^#ask-[\w-]+$/.test(href) || !/(^#|&)room=/.test(location.hash) || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const to = document.getElementById(href.slice(1));
      if (!to) return;
      e.preventDefault();
      if (to.scrollIntoView) to.scrollIntoView();
      if (to.getAttribute("tabindex") === null) to.setAttribute("tabindex", "-1"); // a section takes the focus, as the link's own jump gives it
      to.focus();
    });
    const files = () => {
      style = style || document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href: page.at("room.css") }));
      const l = page.lang();
      return Promise.all([page.script("room.js", () => window.AskRoom), page.script("roomlab.js", () => window.AskRoomLab), page.script(`room.words.${l}.js`, () => RMW(l))]);
    };
    const same = (a, b) => a === b || (!!a && !!b && a.text === b.text && JSON.stringify(a.columns) === JSON.stringify(b.columns));
    // The form writes its room into the address at once (behind the #); its first guess is taken out again, so that a reload or
    // the form mounted again for a later file does not call it the visitor's. A # without = (a place in the page) stays.
    const unsaid = () => {
      const q = new URLSearchParams(location.search), ours = /=/.test(location.hash), h = new URLSearchParams(ours ? location.hash.slice(1) : "");
      for (const p of [q, h]) { p.delete("room"); p.delete("then"); }
      history.replaceState(history.state, "", `?${q}${ours ? (`${h}` ? `#${h}` : "") : location.hash || ""}`);
    };

    /** The form in its slot, with the orders of the visitor's file (undefined: the ones it has). The room is the visitor's once
     * they changed a number of it or the address had one; until then it is the form's guess, kept only to say it and to ask in
     * it when the people button is pressed, out of the address, and guessed again for every file (page.js run asks a later file
     * in the visitor's room only). */
    // whatIf: with "What if I change it?" open (the page's "Try a change")
    function form(o, whatIf) {
      if (o !== undefined) orders = o;
      const slot = document.getElementById("ask-room-form"), lang = page.lang();
      if (!page.open() || !slot) return;
      if (shown && shown.slot === slot && same(shown.orders, orders) && shown.lang === lang) {
        const a = shown.api, s = a && (a.inner ? a.inner() : a), dayOf = (x) => (x && x.day) || undefined;
        if (dayOf(shown.orders) !== dayOf(orders) && s && s.setDay) s.setDay(dayOf(orders)); // the same file, another day chosen in the answer
        shown.orders = orders;
        if (whatIf && s && s.whatIf) s.whatIf();
        return;
      }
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
      const input = el("input", { id: "ask-room-deadline", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: w.deadlineExample, "aria-describedby": "ask-room-deadline-hint", size: "6" });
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
    /** The visitor's list of where products stand, as people takes it (room.js payload list: { text, parts?, numbering?,
     * columns? }), or null: while the form uses it, for both rooms (people place it on the room now, roomNow of the changed
     * room, and carry the products into the changed one). which: as people(), the same list for both. */
    function list(which) {
      const r = page.room();
      return (r && r.list) || null;
    }
    /** What a later file is asked with in the visitor's room (page.js run). */
    const options = () => ({ room: people("now"), unit: page.room().unit, ...(list("now") && { where: list("now") }) });
    // the answer's own crew (not a chart row: those may be at other packers) and when its last order is packed, in the form's words
    function crewOf(d, ctx) {
      const w = RMW(page.lang()), c = d.crew;
      if (!w || !w.crewAt) return null;
      if (!c || !c.packed) return w.crewNone((ctx && ctx.hi) || 8); // the most pickers tried: 8, or what the room has space for
      const t = Math.round(c.packed.mean), at = d.originClock ? (([h, m]) => h * 60 + m)(d.originClock.split(":").map(Number)) + t : null;
      return w.crewAt(c.pickers, c.packers, at === null ? W().duration(t) : `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`);
    }
    // What an answer was asked with besides the room: the same File (or text), deadline, day, columns, day of work.
    const keyOf = (r) => { const { room, unit, where, ...o } = r.options || {}; return { file: r.file, text: r.text, o: JSON.stringify(o) }; };
    const sameAsk = (a, b) => a.file === b.file && a.text === b.text && a.o === b.o;
    const now = (x) => !!x && JSON.stringify(x.room) === JSON.stringify(people(x.which)) && JSON.stringify(x.where || null) === JSON.stringify(list(x.which));
    /** A pace the answer refused (engine code paceHigh, paceLow): said at the form's pace field too, as the form says its own
     * wrong entries (aria-invalid, the sentence under the field), and the focus moved there; the answer keeps its sentence. */
    function paceAt(s) {
      const a = s && s.kind === "final" && s.answer, input = document.getElementById("rm-pace"), say = document.getElementById("rm-pace-ask");
      if (!a || !/^pace(High|Low)$/.test(a.code || "") || !input || !say) return;
      const w = a.words && a.words[page.lang()];
      input.setAttribute("aria-invalid", "true");
      say.textContent = (w && w.refused) || a.refused;
      input.focus();
    }
    function sayBoth() {
      const n = asked.now, t = asked.then, w = RMW(page.lang());
      const r = page.request(), of = r && keyOf(r); // of the file and settings on the page now: another file's pair goes
      if (both) both.textContent = n && t && w && of && sameAsk(n.key, t.key) && sameAsk(n.key, of) && now(n) && now(t) ? w.bothRooms(n.crew, t.crew) : "";
    }
    /** An answer in the visitor's room after the room (or what people carry, the pace, where products stand) changed: said
     * at its head, with the button to ask again; gone when the room is as asked again. page.js roomLine calls it. */
    function mark() {
      sayBoth();
      const slot = document.getElementById("ask-answer"), sec = slot && slot.firstChild, s = page.state(), r = page.request(), w = RMW(page.lang());
      const old = sec && sec.firstChild;
      if (old && old.getAttribute && old.getAttribute("id") === "ask-stale") sec.removeChild(old);
      if (!sec || !w || !w.stale || !s.inRoom || !/^(final|running)$/.test(s.kind) || !r || !r.options || !r.options.room) return;
      const which = r.changed ? "then" : "now";
      if (now({ room: r.options.room, where: r.options.where, which })) return;
      const el = window.AskView.maker(document), again = el("button", { type: "button", class: "secondary" }, w.staleAgain);
      again.addEventListener("click", () => ask(which));
      sec.insertBefore(el("p", { id: "ask-stale", class: "notice", role: "status" }, w.stale, " ", again), sec.firstChild);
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
      const unit = page.room().unit, room = people(which), changed = which === "then", where = list(which), w = where ? { where } : {};
      // the answer run() gives for this request (none when a newer one took over), kept once it is final and for one day
      const kept = (got) => { const s = got && got.state; if (s && s.kind === "final" && s.answer && s.answer.decision && !s.answer.parts) asked[which] = { which, key: keyOf(got.request), room, where, crew: crewOf(s.answer.decision, s.answer.ctx) }; paceAt(s); sayBoth(); };
      if (own) return void page.run({ ...request, changed, options: { ...request.options, where: undefined, deadline: due, room, unit, ...w } }).then(kept);
      const shown = page.state(), still = () => page.request() === request && page.state() === shown; // a file dropped (or Back) while the example's comes is newer
      fetch(page.exampleFile).then((r) => r.text()).then((text) => still() && page.run({ text, name: page.exampleName, exampleOrders: true, changed, options: { deadline: due, room, unit, ...w } }).then(kept),
        (e) => still() && page.show({ label: "yours", inRoom: true, exampleOrders: true, kind: "error", error: e.message }));
    }
    /** A room in the address (#room=, the visitor's own, from a link or a reload; ?room= of an older link): said in step 2 before the form opens. */
    function ofAddress() {
      files().then(() => {
        const rc = window.AskRoomLab.rc, d = window.AskRoom.decode(rc, new URLSearchParams(location.hash.slice(1)).get("room") || page.params.get("room")); // behind the #, or ?room= of an older link
        if (d && !page.room()) page.setRoom({ room: { ...window.AskRoom.formOfRoom(rc, d.room), carry: d.room.carry, pace: d.room.pace }, unit: d.unit || "m", where: d.products });
      }, () => {});
    }
    return { form, people, list, options, ofAddress, mark };
  };
})();
