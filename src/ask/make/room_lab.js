"use strict";
// The lab's room counting for the page's room form (src/ask/room.js): roomCount, rooms, roomWords with its Korean table, and
// the order reader. Built by webpack into ask/roomlab.js (webpack.config.js, askEngine); room.js loads it when it is missing.
// No engine and no simulator: the count is pure and runs on every key press.
self.AskRoomLab = {
  rc: require("../../../lab/lib/roomCount"),
  rooms: require("../../../lab/lib/rooms"),
  roomWords: require("../../../lab/lib/roomWords"),
  readTable: require("../../../lab/lib/orders").readTable,
};
