"use strict";
// Where the A-J demo depots come from. A static host has no server, so the answer is "nowhere" unless someone says
// otherwise: ?api=<url> in the address, or the <meta name="wms-api"> tag that mock-server.js adds to the page it serves.
// The footwear depots never use this: they open from the files next to the page (footwearLayout.js).
function apiBaseFrom(search, metaContent) {
  return new URLSearchParams(search || "").get("api") || metaContent || null;
}
module.exports = { apiBaseFrom };
