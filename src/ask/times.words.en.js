// The words of the shop's working day under the answer (times.js), in English: loaded with it, only for an answer whose
// times run round the clock (a web shop's export), so they are not in the first download. times.words.ko.js has the same keys.
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_TIMES_WORDS = root.ASK_TIMES_WORDS || {}).en = words;
})(this, {
  timesAssumed: "Your file's times run round the clock, as a web shop's do: they are when customers ordered, not when your people work, so the answer assumed your working day. Say yours and play it again.",
  timesGiven: "Your working day, as you gave it. It stays for every later file and for your room.",
  timesStart: "Work starts at",
  timesStartHint: "A clock time such as 07:00. Orders placed earlier wait for your people.",
  timesCutoff: "Same-day cutoff: orders placed until this time go out that day",
  timesCutoffHint: "A clock time such as 14:00. Later orders go out the next day; in a file of one day they wait for the start, as last evening's.",
  timesRun: "Play it with these times",
  timesBad: (v) => `"${v}" is not a clock time: write it as 07:00.`,
});
