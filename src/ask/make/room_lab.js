"use strict";
// The lab's room counting for the page's room form (src/ask/room.js): roomCount, rooms, roomWords with its Korean table, the
// order reader and the pace arithmetic (lab/lib/pace.js, the form's "about N here"). Built by webpack into ask/roomlab.js
// (webpack.config.js, askEngine); room.js loads it when it is missing.
// No engine and no simulator: the count is pure and runs on every key press.
//
// The visitor's own list of where products stand (lab/lib/listForm.js; the same reader, questions and refusals as
// `people --where`):
//
//   const f = AskRoomLab.listForm(listText, AskRoomLab.readTable(orderText).items, { parts, numbering, columns });
//
//   f.ok            true: the form can be filled from the list (f.room); false: f.refused, f.columns or f.parts says why
//   f.refused       null | { code, words: { en, ko } }         the list cannot be used yet, in the page's words (no setting to type)
//   f.columns       null | [{ field: "product" | "place" | "qty", label, choices: [{ column, samples, columns }], best }]
//                   a column the reader is not sure of: ask again with { columns: choice.columns }
//   f.parts         null | { code, cut, samples, questions: [{ role: "aisle" | "bay" | "level", choices: [{ part, text }], none, best }],
//                   best, guess, words: { en, ko } }           the codes do not say which part is the aisle, the bay along it and
//                   the shelf: one question per role, a choice per part of `code` (part counted from 0) or none; ask again with
//                   { parts: AskRoomLab.partsSetting({ aisle, bay, level }) } (guess: the reader's own guess, already in that form)
//   f.room          { aisles, aisleNames, bays: { along, facing, taken, sides, sidesGiven }, shelves, perShelf, words: { en, ko } }
//                   what the list says: aisles; bays along an aisle (along: each side counted on its own; facing: odd and even
//                   facing each other, half as many; taken: the one people uses, odd and even facing unless numbering says
//                   otherwise); shelves one above the other; perShelf: the most products the list puts on one shelf of a bay
//   f.measure       ["bayLength", "aisleWidth"]                what a list cannot say and the visitor measures
//   f.read          { code, aisle, bay, shelf, words: { en, ko } }   one of the visitor's codes as read ("B-03-4" was read as
//                   aisle B, bay 3, shelf 4); the answer says it again with where it stands in the room (answer.words.*.listRead)
//   f.counts        { placed, unplaced, several, notFollowing, listOnly }   ordered products with a place, without one, at several
//                   places; codes unlike the others; listed products nobody ordered
//   f.where         { text, parts?, numbering?, columns? }     the list as AskEngine.ask(file, { room, where }) takes it (room:
//                   aisleLengthM or bays and aisleWidthM; its aisles and shelves come from the list unless given)
self.AskRoomLab = {
  rc: require("../../../lab/lib/roomCount"),
  rooms: require("../../../lab/lib/rooms"),
  roomWords: require("../../../lab/lib/roomWords"),
  pace: require("../../../lab/lib/pace"),
  readTable: require("../../../lab/lib/orders").readTable,
  splitDays: require("../../../lab/lib/orderDay").splitDays, dayPlan: require("../../../lab/lib/orderDay").plan, // the day people count a pace on
  ...require("../../../lab/lib/listForm"), // listForm, partsSetting
  ...require("../../../lab/lib/listPlace"), // listWhere, listOn: the list read once and placed on each room the form counts
};
