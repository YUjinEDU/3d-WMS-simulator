"use strict";
// The Korean table for whyWords.js (registered there as LANGS.ko): the same keys as its EN table (lab/test/test_lab.js
// checks). Clock, duration, crew and stock sentences come from crewWords.ko.js, as in English.
const { BREAK_MIN, EVERY_H } = require("./breaks");
const crew = require("./crewWords");

const KO = {
  orders: (n) => `주문 ${n}건`,
  tries: (n) => `시도 ${n}번`,
  pct: (x) => `${Math.round(100 * x)}%`,
  cause: {
    pickers: "빈 피커를 기다림",
    packing: "포장을 기다림",
    gather: "피킹 이동이 채워지기를 기다림",
    trips: "긴 피킹 이동",
    aisles: "통로에서 기다림",
    work: "주문 자체의 피킹",
    records: "피킹 확인을 기다림",
    held: "예외로 보류됨",
    rest: "엔진이 기록하지 않는 시간",
  },
  stage: {
    pickers: "빈 피커를 기다림", packing: "포장대에서 기다리고 포장됨", gather: "피킹 이동이 채워지기를 기다림(그 이동의 다른 주문)",
    trips: "걷기, 그리고 같은 이동에 있는 다른 주문의 정지",
    aisles: "통로에서 다른 사람을 기다리며 서 있음", work: "자기 줄을 피킹, 이동 시작과 내려놓기", records: "WMS가 피킹 확인을 받기를 기다림",
    held: "예외로 보류됨(포장에서 짝이 있는 줄이 모자라거나, 상자가 거부됨)", rest: "엔진이 기록하지 않음",
  },
  change: {
    "pickers+1": (q) => `피커 한 명 더(${q.pickers + 1}명)`, "packers+1": (q) => `포장 인원 한 명 더(${q.packers + 1}명)`,
    "smaller-trips": (q) => `절반 크기의 피킹 이동(최대 ${Math.max(1, Math.floor(q.linesPerWave / 2))}개 또는 주문 ${Math.floor(q.waveWindowMin / 2)}분치)`,
    spread: () => "다른 사람이 있을 통로를 피하는 경로",
  },
  untestable: {
    "most-pickers": "이 모델의 피커는 최대 8명이라, 한 명 더는 해 볼 수 없습니다",
    "most-packers": "이 모델의 포장 인원은 최대 8명이라, 한 명 더는 해 볼 수 없습니다",
    "named-waves": "파일이 자기 피킹 묶음을 정해 두어서, 파일을 바꾸지 않고는 더 작은 이동을 해 볼 수 없습니다",
    "smallest-trips": "피킹 이동이 이미 가장 작습니다",
    nothing: "여기서 해 볼 수 있는 것이 없습니다",
  },

  perTry: (xs) => { const lo = Math.min(...xs), hi = Math.max(...xs); return lo === hi ? `시도마다 ${lo}건` : `시도마다 ${lo}~${hi}건`; },
  onTime: (w, last, room, deadline, n) => `늦은 주문이 없습니다: ${w.tries(n)} 모두 마지막 주문이 ${last} 포장되어, 마감 ${deadline}보다 ${room} 이릅니다.`,
  arriveLate: (w, per, deadline) => `몇몇 주문은 마감 ${deadline}이 지나서야 들어오므로(${w.perTry(per)}) 무엇으로도 제시간에 맞출 수 없습니다. 나머지 주문은 모두 제시간에 포장됩니다.`,
  found: (w, cause, change, rescued, late, n, newly) => `${cause}. ${change}이면 늦은 주문 ${late}건 중 ${rescued}건이 제시간에 맞습니다(같은 ${w.tries(n)})` +
    `${late > rescued ? `. ${late - rescued}건은 여전히 늦습니다` : ""}${newly ? `. 대신 ${w.orders(newly)}이 늦어집니다` : ""}.`,
  notFound: (w, cause) => `늦은 주문은 대부분의 시간을 이것에 씁니다: ${cause}. 해 본 변화 중 충분히 많은 주문을 제시간에 맞추는 것은 없습니다.`,
  untested: (w, cause, why) => `늦은 주문은 대부분의 시간을 이것에 씁니다: ${cause}. 해 보지 않았습니다: ${why}.`,
  nothing: () => "쓸 수 있는 결과를 준 시도가 없습니다. 아래의 잘못된 실행을 보세요.",
  lateCount: (w, late, total, n, deadline) => `${w.tries(n)}에 걸친 주문 ${total}건 중 ${late}건이 ${deadline} 뒤에 포장됩니다.`,
  tenth: (w, leadMin) => `마감을 주지 않았으므로, 여기서 "늦음"은 가장 느린 10%의 주문을 뜻합니다: 들어와서 포장될 때까지 ${leadMin} 이상.`,
  lost: (w, per) => `마감 뒤에 들어오는 주문(${w.perTry(per)})은 제시간에 맞을 수 없어 아래에서 뺐습니다.`,
  allPacked: (w, n) => `파일의 모든 주문이 ${n === 1 ? "그 시도에서" : `시도 ${n}번 모두에서`} 포장됩니다.`,
  notAllPacked: (w, parts) => `파일의 모든 주문이 포장되지는 않습니다: ${parts.join("; ")}.`,
  neverShort: (w, per) => `${w.perTry(per)}은 모든 줄이 모자람(포장할 것이 없음)`,
  neverOpen: (w, per) => `${w.perTry(per)}은 실행이 끝날 때 아직 열려 있음`,
  neverHeld: (w, per) => `${w.perTry(per)}은 포장에서 예외로 보류됨`,
  held: (w, per, why) => `몇몇 주문은 끝내 포장되지 않습니다(${w.perTry(per)}): 포장에서 보류됩니다${why.length ? `(${why.map((x) => `"${x}"`).join(", ")})` : ""}. 인원이나 이동을 바꿔도 도움이 안 되므로 아래에서 뺐습니다.`,

  triedNot: (w, change, rescued, late, newly) => `${change}이면 늦은 주문 ${late}건 중 ${rescued}건만 제시간에 맞고${newly ? ` 다른 ${newly}건이 늦어지므로` : "므로"}, 그것이 원인은 아닙니다.`,
  cannot: (w, cause, why) => `${cause}: ${why}.`,
  next: (w, cause) => `그다음으로 큰 몫은 해 보지 않았습니다: ${cause}.`,
  againstControl: "그 규칙은 각 경로를 처음에 정해 두기도 하므로, 경로는 그 규칙 없이 같은 고정 경로와 비교했습니다.",
  agree: (w, cause, k, n) => `늦은 주문이 있는 ${w.tries(n)} 중 ${k}번에서 늦은 주문의 시간 중 가장 큰 몫은 이것입니다: ${cause}.`,
  helpedOn: (w, k, n) => `이 변화는 늦은 주문이 있는 ${w.tries(n)} 중 ${k}번에 도움이 됩니다.`,
  fewTries: (w, k, n) => `주문이 늦는 것은 ${w.tries(n)} 중 ${k}번뿐입니다. 나머지에서는 모두 제시간입니다.`,
  disagree: (w, list) => `원인이 하나가 아닙니다: 시도마다 다릅니다(${list}).`,
  disagreeHelps: (w, k, n) => `이 변화는 ${n}번 중 ${k}번에 도움이 됨`,
  disagreeShares: (w, causes) => `가장 큰 몫: ${causes.join("; ")}`,
  failedTries: (w, n) => `변화를 준 ${w.tries(n)}은 쓸 만하게 끝나지 않아 뺐습니다.`,

  place: (s, racks) => s.kind === "aisle" ? `랙 ${racks.join(", ")} 사이 통로` : s.kind === "corridor" ? `${({ LC: "서쪽", CC: "가운데", RC: "동쪽" })[s.id]} 복도` : s.kind === "packing" ? "포장대" : s.kind === "start" ? "출발점, 빈 피커 없음" : "빈 바닥",
  stretch: (w, cause, place, from, to, covered, orders, seed, tick) => `가장 나쁜 구간: ${place}, ${from}~${to}(기다림 ${covered}), 늦은 ${w.orders(orders)}, 시도 ${seed}.`,
  pickerStretch: (w, from, to, orders, seed, tick) => `늦은 주문에 빈 피커가 없던 가장 긴 구간: ${from}~${to}, 기다린 ${w.orders(orders)}, 시도 ${seed}.`,
  aislesWorst: "통로 대기는 가장 나쁜 경우입니다: 여기 통로는 1.47 m이고 아무도 지나칠 수 없습니다. 실제 피킹 기록과 비교하면, 서로 마주치는 데 드는 시간은 이 모델보다 훨씬 적었습니다.",

  head: ["늦은 주문의 시간이 간 곳", "늦은 주문 하나당", "몫"],
  tableNote: (n, kind) => `${n === 1 ? "그 시도" : `시도 ${n}번 모두`}의 늦은 주문${kind === "tenth" ? "(가장 느린 10%)" : ""}에 대한 평균이며, 파일에 적힌 주문 시각부터 포장까지입니다. 단계를 더하면 그 시간과 정확히 같습니다.`,
  tryProblem: (w, p) => `시도 ${p.seed}: ${p.status === "stuck" ? "피커들이 통로에서 멈췄습니다. 이 시도는 뺐습니다" : p.error ?? p.status}`,

  assumedHead: "가정:",
  rule: (w, helps) => `같은 시도에서 늦은 주문의 ${w.pct(helps)} 이상이 제시간에 포장되면(대신 늦어지는 주문을 빼고) 그 변화가 "주문을 제시간에 맞춘다"고 봅니다.`,
  trials: (n) => `설정마다 운(걷는 속도, 끊김)을 바꿔 ${n}번 시도하고, 변화도 같은 시도에서 돌립니다.`,
  crewGiven: (w, p, k) => `준 대로의 인원: ${crew.words("ko").pickers(p)}과 ${crew.words("ko").packers(k)}, 처음부터 끝까지 있습니다. 피커는 약 ${EVERY_H}시간마다 ${BREAK_MIN}분 쉬고, 한가한 때가 있으면 그때 쉽니다. 포장 인원은 쉬지 않고 일합니다.`,
};

module.exports = KO;
