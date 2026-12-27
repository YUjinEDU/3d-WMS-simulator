"use strict";
// The visitor's list of where products stand, made ready for the page's room form (src/ask/make/room_lab.js gives it to the
// page; the shape is written there). Pure: the list's text and the order file's items in, plain data out (no functions, no
// files), in both languages. The same reader, questions and refusals as `rooms --where` and `people --where`
// (locations.js, roomWhere.js, roomWords.js), so the form and the answer cannot read one list two ways.
const { readLocations } = require("./locations");
const { whereOf } = require("./roomWhere");
const { partsOf, numberingOf, RoomError, WAYS } = require("./rooms");
const roomWords = require("./roomWords");

const LANGS = ["en", "ko"];
const both = (say) => Object.fromEntries(LANGS.map((l) => { const w = roomWords.words(l, { page: true }); return [l, say(w, l)]; }));

/** The parts a visitor chose, as people takes them (--parts, where.parts): { aisle, bay, level } counted from 0, null where none; cut: the widths when the code has no marks. */
const partsSetting = ({ aisle = null, bay = null, level = null, cut = null }) => roomWords.partsText({ best: { aisle, bay, level, ...(cut && { cut }) } });

function listForm(text, items, { parts, numbering, columns } = {}) {
  const out = { ok: false, refused: null, columns: null, parts: null, room: null, measure: ["bayLength", "aisleWidth"], read: null, counts: null, where: null };
  let places, way;
  try { places = partsOf(parts); way = numberingOf(numbering); }
  catch (e) { if (!(e instanceof RoomError)) throw e; out.refused = { code: e.code, words: both((w, l) => roomWords.errorWords(e, l, { page: true })) }; return out; }
  const L = readLocations(text, { ...(columns && { columns }), ...(places !== undefined && { places }) });
  const w = whereOf(L, items, { gapsEmpty: way.gaps });
  out.where = { text, ...(parts !== undefined && { parts }), ...(numbering !== undefined && { numbering }), ...(columns && { columns }) };
  if (w.refused) {
    const e = new RoomError(w.refused.code, w.refused);
    out.refused = { code: e.code, words: both((v, l) => roomWords.errorWords(e, l, { page: true })) };
    // A column the reader is not sure of: its question as data, one choice per column that could be meant (the answer goes to where.columns).
    const asked = (w.refused.ask ?? []).filter((a) => a.kind === "column" || a.candidates);
    if (asked.length) out.columns = asked.map((a) => ({ field: a.field, label: a.label, choices: a.candidates.map((c) => ({ column: c.column, samples: c.samples ?? [], columns: { [a.field]: c.column } })), best: a.option ?? null }));
    return out;
  }
  if (w.ask) {
    // The codes do not say which part is the aisle, the bay along it and the shelf: the question with its choices.
    const a = w.ask;
    out.parts = { code: a.code, cut: a.parts, samples: a.samples ?? [], questions: a.questions.map((q) => ({ role: q.role, choices: q.choices.map((c) => ({ part: c.part, text: c.text })), none: true, best: q.best })),
      best: a.best, guess: partsSetting(a.best), words: both((v) => `${v.listAsk(v, a)} ${v.listAskHow(v)}`) };
    return out;
  }
  // What the list says about the room. Bays: counted along each side, or (odd and even facing each other) half of that; the
  // form takes the second unless the visitor says otherwise, as people does (rooms.js WAYS[0]).
  const sides = way.way?.sides ?? WAYS[0].sides, shared = new Map();
  for (const it of L.items) { const p = L.parts?.[it.place]; if (p && p.aisle !== null) { if (!shared.has(it.place)) shared.set(it.place, new Set()); shared.get(it.place).add(it.product); } }
  out.room = { aisles: w.room.aisles, aisleNames: w.room.aisleNames, bays: { along: w.room.bays.along, facing: w.room.bays.parity, taken: sides === "odd-even" ? w.room.bays.parity : w.room.bays.along, sides, sidesGiven: !!way.way?.sides },
    shelves: w.room.shelves, perShelf: Math.max(1, ...[...shared.values()].map((s) => s.size)),
    words: both((v) => `${v.listRoom(v, w.room)} ${v.listRoomSides(v, w.room)}`) };
  out.read = w.read && { code: w.read.code, aisle: w.read.aisle, bay: w.read.bay, shelf: w.read.shelf, words: both((v) => v.listRead(v, { ...w.read, in: null })) };
  out.counts = { placed: w.places.size, unplaced: w.unplaced.length, several: w.several, notFollowing: w.notFollowing.length, listOnly: w.listOnly };
  out.ok = true;
  return out;
}

module.exports = { listForm, partsSetting };
