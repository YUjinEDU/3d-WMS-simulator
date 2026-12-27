// The sentences beside "Watch this day in 3D" other than the example's (page.js watchLine), in English: loaded when one is
// wanted, so they are not in the first download. watch.words.ko.js has the same keys. not: why an answer has no day to play
// (engine/index.js watchNot).
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_WATCH_WORDS = root.ASK_WATCH_WORDS || {}).en = words;
})(this, {
  room: "Plays one try of the answer above in the room you drew, with the crew the answer names. The day stays in this browser: nothing is sent.",
  busiest: (day) => `Plays one try of the busiest day, ${day}, as the answer above has it, with the crew it names. The day stays in this browser: nothing is sent.`,
  not: { none: "This answer names no crew that finishes the day, so there is no day to play in 3D.", room: "The 3D view cannot place this room's products on its shelves, so its day is not played there.", packing: "The 3D view does not build this room yet (its packing table stands elsewhere than the middle of the front), so its day is not played there." },
});
