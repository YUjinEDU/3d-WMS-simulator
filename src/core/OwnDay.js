// The visitor's own day in the 3D page (docs/design/see-your-day.md): finding it, saying whose it is, locking what would make it another day, and
// saying how it ended. The day stays on the visitor's computer: the answer page leaves it in localStorage under one key, this page reads it once
// and removes it; nothing about it is in the address and nothing is sent anywhere.
//
//   const seen = takeDay();            // { ok: true, depot, ... readDay's day } | { ok: false, why, sentence }
//   seen.ok: Page.open(seen.depot) with the day's waves, replay.day = seen, replay.startDay(play)
//
// What kind of floor a day can be shown on is decided in one place, floorOf(): today the hall of the dataset (the class-based warehouse, the only one the
// answers use). A second kind (a room of one's own, src/room3d on YUjinEDU/product-room3d) comes in here: the payload would name it and floorOf would
// give the scene that builds it; the card, the lock, the end and the reading stay as they are.
// Plain CommonJS, as session/yourDay.js, so that scripts/test_own_day.js reads it in Node.
"use strict";
const { readDay, clockOf, KEY } = require("./session/yourDay");
const { t, getLang } = require("./words");

const DAY_KEY = KEY;
const WHY = { damaged: "day.why.damaged", size: "day.why.size", format: "day.why.format", version: "day.why.version", floor: "day.why.floor" };

/** The depots of the 3D page a day can be shown in, by the strategy of its scenario. null: no scene for that day yet. */
function floorOf(seen) {
  if (seen.floor) return seen.floor.kind === "room" ? "ROOM" : null; // the visitor's own room: its own scene (src/core/room/openRoom.js)
  return { "CLASS-BASED": "FOOTWEAR-CLASS-BASED" }[seen.initial.strategy] || null;
}

const versions = () => (typeof __BUILD_INFO__ !== "undefined" ? __BUILD_INFO__ : null);

/** Reads the key once and removes it. Never throws; why "none" says no day was handed over (the page opens as usual). */
function takeDay(storage, build = versions()) {
  let text = null;
  try {
    storage = storage || localStorage;
    text = storage.getItem(DAY_KEY);
    if (text !== null) storage.removeItem(DAY_KEY);
  } catch (e) { return { ok: false, why: "none", sentence: "" }; } // a browser that keeps nothing between pages hands over nothing
  if (!build) return { ok: false, why: text === null ? "none" : "version", sentence: "" };
  const seen = readDay(text, build);
  if (!seen.ok) return seen;
  const depot = floorOf(seen);
  return depot ? { ...seen, depot } : { ok: false, why: "floor", sentence: "" };
}

/** "Your day could not be opened (…)": the sentence for a key that was there and could not be read; "" when there was none. */
const cannot = (seen) => (seen.ok || seen.why === "none" ? "" : t("day.cannot", { why: t(WHY[seen.why] || WHY.damaged) }));

const number = (n) => n.toLocaleString(getLang() === "ko" ? "ko-KR" : "en-US");
/** A finish as the page says it: the clock of the file, or minutes after the first order when the file has none. */
const finishText = (clock, minutes) => clock || t("day.after", { min: Math.round(minutes) });

/** The orders of the day, counted as the sim counts them. */
const ordersIn = (seen) => seen.day.waves.reduce((n, w) => n + w[3].length, 0);

// What changes the run while a day plays: the crew, the rules, Step and Release, the settings, the disruptions, a file of another run. A changed crew
// would still stop at the try's tick, unfinished, and the end would say it is not the answer's try; locking says so before.
const LOCKED = ["[data-pickers]", "[data-packers]", "[data-step]", "[data-release]", "[data-autorelease]", "[data-realism]", "[data-profile]", "[data-pick]",
  ".fw_sup_params input", ".fw_sup_params select", ".fw_params_list input", ".fw_params_list select", "[data-storage]",
  ".wh_session [data-open-run]", ".wh_session [data-new]", ".wh_session [data-field-mode]", ".wh_session [data-rule]", ".wh_session [data-seed]", ".wh_session [data-stock]",
  ".wh_session [data-lifts]", ".wh_session [data-policy]", ".wh_session [data-pack-flow]"];
// The comparison, the repeat and the disruption windows read waves.json themselves (a worker): they would compare the dataset's day, not this one.
const HIDDEN = [".wh_session [data-pane-tab='lab']", ".wh_session [data-pane-tab='fresh']", ".wh_session [data-pane='lab']", ".wh_session [data-pane='fresh']", "[data-disruptions]"];

function lockDay(root = document) {
  for (const sel of LOCKED) for (const el of root.querySelectorAll(sel)) { el.disabled = true; el.title = t("day.locked"); }
  for (const sel of HIDDEN) for (const el of root.querySelectorAll(sel)) el.hidden = true;
}

/**
 * The card: whose day it is and what the answer said, and after the end how it ended. Returns { element, finish(end) }.
 * home: where the answer page is (the page's base: "./"); again: start the day again.
 */
function dayCard(seen, { home = "./", again, reduced = false } = {}) {
  const card = document.createElement("aside"), close = document.createElement("button"), line = document.createElement("p"), note = document.createElement("p"), go = document.createElement("p");
  card.className = "fw_welcome fw_day";
  card.setAttribute("aria-label", t("day.label"));
  close.className = "close"; close.textContent = "×"; close.setAttribute("aria-label", t("welcome.close")); close.onclick = () => { card.hidden = true; };
  line.className = "line";
  line.textContent = t("day.line", { pickers: seen.crew.pickers, packers: seen.crew.packers, orders: number(ordersIn(seen)) });
  note.className = "note";
  const clock = clockOf(seen.minute, seen.origin), sd = seen.said;
  const s = sd && { tries: sd.tries, mean: clockOf(sd.mean, seen.origin), lo: clockOf(sd.lo, seen.origin), hi: clockOf(sd.hi, seen.origin), meanMin: sd.mean, loMin: sd.lo, hiMin: sd.hi };
  const saidText = () => (s ? " " + t("day.said", { tries: s.tries, mean: finishText(s.mean, s.meanMin), lo: finishText(s.lo, s.loMin), hi: finishText(s.hi, s.hiMin) }) : "");
  const finish = finishText(clock, seen.minute);
  note.textContent = t("day.note", { finish }) + saidText() + (reduced ? " " + t("welcome.still") : "");
  const play = document.createElement("button"), back = document.createElement("a");
  play.className = "primary"; play.setAttribute("data-day-again", ""); play.textContent = t("day.again"); play.hidden = true; play.onclick = () => again();
  back.href = home; back.setAttribute("data-day-back", ""); back.textContent = t("day.back");
  go.className = "go"; go.append(play, back);
  card.append(close, line, note, go);
  return {
    element: card,
    /** At the try's end: matched says the sim is at the try's last tick with its checkpoint, the claim is made only then. */
    finish(end) {
      card.hidden = false;
      card.dataset.end = end.matched ? "matched" : "mismatch";
      line.textContent = end.matched ? t("day.end", { finish: finishText(end.clock, end.minute) }) : t("day.mismatch");
      note.textContent = end.matched ? saidText().trim() : "";
      play.hidden = false;
      play.textContent = t("day.again");
    },
    /** The card of a day that comes again. */
    reopen() { card.hidden = false; card.removeAttribute("data-end"); line.textContent = t("day.line", { pickers: seen.crew.pickers, packers: seen.crew.packers, orders: number(ordersIn(seen)) }); note.textContent = t("day.note", { finish }) + saidText(); play.hidden = true; },
  };
}

module.exports = { DAY_KEY, floorOf, takeDay, cannot, ordersIn, lockDay, dayCard };
