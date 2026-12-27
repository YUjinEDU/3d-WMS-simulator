// The words of the day played through (race.js), in English: loaded with it, after the page is there, so they are not in the
// first download. race.words.ko.js has the same keys (scripts/test_ask_page.js checks); page.js gives race.js these over the
// page's own words (W.duration and the rest).
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_RACE_WORDS = root.ASK_RACE_WORDS || {}).en = words;
})(this, {
  raceHead: "The same orders, the same clock",
  raceTime: "Time of day",
  racePreparing: "The same day is being played through again for this picture, crew beside crew; it comes here shortly.",
  racePlay: "Play", racePause: "Pause", raceAgain: "Again",
  raceKey: { trip: "picking", wait: "waiting", idle: "nothing to do", packedKey: "orders packed", cameKey: "ordered, not packed yet" },
  racePacked: (k, total) => `${k}/${total}`,
  raceLater: (d, n) => `${d} min later than ${n}`,
  raceEarlier: (d, n) => `${d} min earlier than ${n}`,
  raceSame: (n) => `the same minute as ${n}`,
  raceShort: (d) => (d === 0 ? "±0 min" : `${d > 0 ? "+" : "−"}${Math.abs(d)} min`),
  raceOne: (k) => (k ? `Each crew with ${k} packer${k === 1 ? "" : "s"}, on one try.` : "One try of each crew."),
  raceCaption: (tries, off) => `One of the ${tries} tries, the one nearest to the answer above, which is the mean of all ${tries}${off ? ` (this try ${off.shown}, the mean ${off.mean})` : ""}.`,
  raceFresh: (list, k) => `The answer did not try ${list.join(" and ")} picker${list.length === 1 && list[0] === 1 ? "" : "s"} with ${k} packer${k === 1 ? "" : "s"}; here ${list.length === 1 ? "that crew is" : "they are"} played with ${k}, on this try.`,
  raceExtra: (list) => `The answer tried ${list.join(" and ")} picker${list.length === 1 && list[0] === 1 ? "" : "s"} on another try only; here ${list.length === 1 ? "that crew is" : "they are"} played on this one.`,
  // A day that climbs: the rooms are the crews named, each with its packers, set against the first.
  raceCrew: (p, k) => `${p} picker${p === 1 ? "" : "s"} and ${k} packer${k === 1 ? "" : "s"}`,
  raceVersusCrew: (d, crew) => (d > 0 ? `${d} min later than ${crew}` : d < 0 ? `${-d} min earlier than ${crew}` : `the same minute as ${crew}`),
  raceSummaryCrews: (rows) => `A plan of the warehouse for each crew, played through the day under one clock: ${rows.map(([crew, at]) => `with ${crew} the last order is packed at ${at}`).join(", ")}.`,
  raceSummary: (rows) => `A plan of the warehouse for each crew, played through the day under one clock: ${rows.map(([n, at]) => `with ${n} picker${n === 1 ? "" : "s"} the last order is packed at ${at}`).join(", ")}.`,
});
