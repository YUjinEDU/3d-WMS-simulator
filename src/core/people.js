// Where the people page ("My orders", ask/) is, seen from the simulator (docs/design/static-site.md): the simulator is the page at the root of the site, the people page
// is ask/ under it, so every address here is relative and works at the root of a host, under a sub-path and in the npm package.
// Plain CommonJS, as OwnDay.js, so that scripts/test_watch_day.js reads it in Node.
"use strict";
const { getLang } = require("./words");

// what the answer page leaves (src/ask/watch.js, ANSWER_KEY) when it hands a day over: its own address, with the room behind the #, in this tab only
const ANSWER_KEY = "warehouse-answer";

/** The people page in the language of this page, as an address relative to the simulator. */
const peopleAddress = () => `ask/?lang=${getLang()}`;

/**
 * Back to the answer: the address the answer page left (its room is behind the #), in the language of this page; or the people page, when nothing is kept, the storage is refused
 * or what is kept is not this site's ask/ page. `store` and `here` are the browser's session storage and address (arguments for the test).
 */
function answerAddress(store = typeof sessionStorage === "undefined" ? null : sessionStorage, here = typeof location === "undefined" ? "" : location.href) {
  try {
    const kept = store && here && store.getItem(ANSWER_KEY);
    if (kept) {
      const u = new URL(kept, here);
      if (u.origin === new URL(here).origin && u.pathname === new URL("ask/", here).pathname) { u.searchParams.set("lang", getLang()); return u.href; }
    }
  } catch (e) { /* nothing kept, or the storage is refused: the plain page below */ }
  return peopleAddress();
}

module.exports = { ANSWER_KEY, peopleAddress, answerAddress };
