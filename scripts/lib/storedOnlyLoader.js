"use strict";
// A webpack loader for src/core/words/file.en.js: of ko.js only the "stored.*" sentences (the Korean the engine stores), as the module.
module.exports = function storedOnly(source) {
  const m = { exports: {} };
  new Function("module", "exports", source)(m, m.exports);
  const kept = Object.fromEntries(Object.entries(m.exports).filter(([key]) => key.startsWith("stored.")));
  if (!Object.keys(kept).length) throw Error("no stored.* key in ko.js");
  return "module.exports = " + JSON.stringify(kept) + ";";
};
