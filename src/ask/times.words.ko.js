// The words of the shop's working day under the answer (times.js), in Korean: the same keys as times.words.en.js.
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_TIMES_WORDS = root.ASK_TIMES_WORDS || {}).ko = words;
})(this, {
  timesAssumed: "파일의 시각이 웹 쇼핑몰처럼 하루 종일에 걸쳐 있습니다. 직원이 일한 시각이 아니라 손님이 주문한 시각이어서, 답은 작업 시간을 짐작했습니다. 실제 시각을 적고 다시 계산해 보세요.",
  timesGiven: "알려 주신 작업 시간입니다. 다음 파일과 우리 창고에도 그대로 씁니다.",
  timesStart: "작업 시작",
  timesStartHint: "07:00처럼 적습니다. 그 전에 들어온 주문은 직원이 올 때까지 기다립니다.",
  timesCutoff: "당일 출고 마감: 이 시각까지 들어온 주문은 그날 나갑니다",
  timesCutoffHint: "14:00처럼 적습니다. 더 늦은 주문은 다음 날 나갑니다. 하루치 파일에서는 어젯밤 주문으로 보고 작업 시작 때 기다립니다.",
  timesRun: "이 시각으로 다시 계산",
  timesBad: (v) => `"${v}"는 시각이 아닙니다. 07:00처럼 적어 주세요.`,
});
