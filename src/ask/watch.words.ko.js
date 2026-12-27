// The sentences beside "Watch this day in 3D" (page.js watchLine), in Korean; watch.words.en.js says what they are.
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_WATCH_WORDS = root.ASK_WATCH_WORDS || {}).ko = words;
})(this, {
  room: "위 답의 시도 하나를, 답이 말한 인원 그대로 그린 우리 창고에서 재생합니다. 이 하루는 이 브라우저 안에만 있고, 어디로도 보내지 않습니다.",
  busiest: (day) => `가장 바쁜 날(${day})의 시도 하나를, 답이 말한 인원 그대로 재생합니다. 이 하루는 이 브라우저 안에만 있고, 어디로도 보내지 않습니다.`,
  not: { none: "이 답에는 하루를 끝내는 인원이 없어서 3D로 재생할 하루가 없습니다.", room: "3D 화면은 이 창고의 상품을 선반에 놓지 못해서 이 하루를 재생하지 않습니다.", packing: "3D 화면은 아직 이 창고를 그리지 못합니다(포장대가 앞쪽 가운데가 아닌 곳에 있음). 그래서 이 하루는 거기서 재생하지 않습니다." },
});
