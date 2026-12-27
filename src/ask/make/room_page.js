// The room form on a page of its own (room.html): ?lang=en|ko, ?file=<name> fetches one of the files scripts/e2e/room.js
// serves beside the page, ?room= and ?then= are the form's own, ?locale= stands for the browser's language (feet in en-US; the checks pin it). A file chosen with the field is read here and never sent.
(function () {
  "use strict";
  const params = new URLSearchParams(location.search), lang = params.get("lang") === "ko" ? "ko" : "en";
  const slot = document.getElementById("rm-slot"), pick = document.getElementById("rm-try-file");
  document.documentElement.lang = lang;
  const show = (orders) => {
    document.body.removeAttribute("data-ready");
    const api = AskRoom.mount(slot, orders, { lang, words: window.ASK_ROOM_WORDS[lang], address: true, locale: params.get("locale") || undefined });
    Promise.resolve(api.settle && api.settle()).then(() => document.body.setAttribute("data-ready", slot.getAttribute("data-room") || "yes"));
  };
  pick.addEventListener("change", () => { const f = pick.files && pick.files[0]; if (f) f.text().then((text) => show({ text })); });
  const name = (params.get("file") || "").replace(/[^a-z0-9-]/g, "");
  if (!name) show(null);
  else fetch(`files/${name}.csv`).then((r) => (r.ok ? r.text() : Promise.reject(Error(r.status)))).then((text) => show({ text }), () => show(null));
})();
