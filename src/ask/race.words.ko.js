// 하루를 돌려 보는 그림(race.js)의 문구(한국어). race.words.en.js와 키가 같다(scripts/test_ask_page.js가 확인).
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_RACE_WORDS = root.ASK_RACE_WORDS || {}).ko = words;
})(this, {
  raceHead: "같은 주문, 같은 시계",
  raceTime: "하루 중 시각",
  racePreparing: "같은 날을 인원별로 나란히 다시 돌려 이 그림을 만드는 중입니다. 곧 여기에 나옵니다.",
  racePlay: "재생", racePause: "멈춤", raceAgain: "다시",
  raceKey: { trip: "피킹 중", wait: "기다림", idle: "할 일 없음", packedKey: "포장된 주문", cameKey: "주문됨, 아직 포장 안 됨" },
  racePacked: (k, total) => `${k}/${total}`,
  raceLater: (d, n) => `${n}명보다 ${d}분 늦음`,
  raceEarlier: (d, n) => `${n}명보다 ${d}분 이름`,
  raceSame: (n) => `${n}명과 같은 분`,
  raceShort: (d) => (d === 0 ? "±0분" : `${d > 0 ? "+" : "−"}${Math.abs(d)}분`),
  raceOne: (k) => (k ? `포장 인원은 모두 ${k}명, 한 번 돌려 본 결과입니다.` : "인원마다 한 번씩 돌려 본 결과입니다."),
  raceCaption: (tries, off) => `시도 ${tries}번 중, 위의 답(${tries}번의 평균)에 가장 가까운 한 번입니다${off ? `(이 시도 ${off.shown}, 평균 ${off.mean})` : ""}.`,
  raceFresh: (list, k) => `답은 피커 ${list.join("명과 ")}명을 포장 인원 ${k}명으로는 해 보지 않았고, 여기서는 ${k}명으로 이 시도에 돌렸습니다.`,
  raceExtra: (list) => `답은 피커 ${list.join("명과 ")}명을 다른 시도에서만 해 보았고, 여기서는 이 시도로 돌렸습니다.`,
  raceCrew: (p, k) => `피커 ${p}명과 포장 인원 ${k}명`,
  raceVersusCrew: (d, crew) => (d > 0 ? `${crew}보다 ${d}분 늦음` : d < 0 ? `${crew}보다 ${-d}분 이름` : `${crew}과 같은 분`),
  raceSummaryCrews: (rows) => `인원마다 창고 평면도 하나씩, 같은 시계로 하루를 돌린 그림입니다: ${rows.map(([crew, at]) => `${crew}이면 마지막 주문이 ${at}에 포장됩니다`).join(", ")}.`,
  raceSummary: (rows) => `인원마다 창고 평면도 하나씩, 같은 시계로 하루를 돌린 그림입니다: ${rows.map(([n, at]) => `피커 ${n}명이면 마지막 주문이 ${at}에 포장됩니다`).join(", ")}.`,
});
