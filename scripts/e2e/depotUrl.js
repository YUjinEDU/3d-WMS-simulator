// The address of a warehouse of the simulator, for the checks that start in one: /?depot=FOOTWEAR-RANDOM stands still at the start, as it did after a click on the list
// (the address without a name opens the class-based warehouse and starts the day: that is src/core/Page.js's welcome, checked by welcome.js).
"use strict";
module.exports = (url, depot) => { const u = new URL(url.href || url); u.searchParams.set("depot", depot); return u.href; };
