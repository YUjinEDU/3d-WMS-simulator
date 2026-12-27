"use strict";
// The Korean table for crewWords.js (registered there as LANGS.ko): the same keys as its EN table (lab/test/test_lab.js checks), so that
// render(decision, ctx, "ko") words the people answer in Korean. The answer page gets it inside its engine bundle.
const clock = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const where = (hi) => (hi < 8 ? "지정한 범위의" : "이 모델로 시뮬레이션할 수 있는");
const crew = {
  clock,
  duration: (min) => { const m = Math.round(min); return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, "0")}분`; },
  when: (t, k) => (k ? `${t}에` : `${t} 뒤에`),
  by: (t, k) => (k ? `${t}까지` : `${t} 안에`),
  hours: (h) => `${h.toFixed(1)}시간`,
  minutes: (min) => (min === Infinity ? "실행 시간 전체보다 많이" : `${Math.round(min)}분`),
  pickers: (n) => `피커 ${n}명`,
  packers: (n) => `포장 인원 ${n}명`,
  crew: (w, n, pk) => (pk === null || pk === undefined ? w.pickers(n) : `${w.pickers(n)}과 ${w.packers(pk)}`),
  many: (n, pk) => n + (pk ?? 0) > 1,
  ordinal: (n) => `${n}번째`,
  range: (a, b, n) => ` (${n}번 시도에서 ${a}~${b})`,

  atMost: (w, n, t, range, k, pk) => `${w.pickers(n)}이 이 모델로 시뮬레이션할 수 있는 최대인데, 사람이 더 있으면 여전히 빨라집니다: ${pk === null || pk === undefined ? `${n}명` : w.crew(w, n, pk)}이면 마지막 주문은 ${w.when(t, k)} 포장됩니다${range}.`,
  longDay: (t) => `피킹에 ${t}이 걸려 하루 근무보다 깁니다: 두 교대로 나누거나, 주문을 여러 날로 나누세요.`,
  untrusted: (w, pct) => `이 답은 믿을 수 없어서 시간을 주지 않습니다: 몇몇 시도에서 피킹의 ${pct}%가 재고를 찾지 못했고, 그러면 모든 완료가 너무 이르게 나옵니다. 보통 파일의 몇몇 SKU가 이 창고에 피킹 위치가 없어서입니다. check_orders가 그 목록을 보여 줍니다.`,
  enough: (w, n, t, range, k, pk) => `${w.crew(w, n, pk)}이면 충분합니다: 마지막 주문은 ${w.when(t, k)} 포장됩니다${range}.`,
  meets: (w, n, latest, earliest, deadline, k, pk) => `${w.crew(w, n, pk)}을 계획하세요: 모든 시도에서 마지막 주문이 ${w.by(latest, k)} 포장되므로${earliest ? `(가장 좋은 시도에서는 ${earliest})` : ""} 마감(${deadline})을 지킵니다.`,
  fewerMiss: (w, n, t, k) => `${w.pickers(n)}이면 ${w.when(t, k)} 끝나서 늦습니다.`,
  fewerMissSome: (w, n, late, of) => `${w.pickers(n)}이면 ${of}번 중 ${late}번 늦습니다.`,
  oneMoreLittle: (w, n, saved, little, bad) => bad
    ? `${w.ordinal(n)} 피커를 더 두면 평균 ${saved} 앞당겨져 효과가 작지만(${little} 미만), 시도 ${bad.of}번 중 ${bad.count}번은 ${bad.most} 앞당겨집니다: 늦은 주문이 손해라면 그날에 맞춰 계획하세요.`
    : `${w.ordinal(n)} 피커를 더 두어도 ${saved} 앞당겨질 뿐이라 효과가 작습니다(${little} 미만).`,
  impossible: (w, deadline, last, k) => `어떤 인원으로도 모든 주문을 ${w.by(deadline, k)} 포장할 수 없습니다: 마지막 주문이 ${w.when(last, k)}야 들어옵니다.`,
  noneMeets: (w, hi, deadline, top, k, pk) => `${w.pickers(hi)}까지 어떤 인원으로도 모든 주문을 ${w.by(deadline, k)} 포장하지 못합니다: ${w.crew(w, hi, pk)}도 ${w.when(top, k)} 끝납니다.`,
  earliest: (w, n, t, range, k, pk) => `가장 좋은 계획은 ${w.crew(w, n, pk)}이고, ${w.when(t, k)} 끝납니다${range}. 그보다 사람을 늘려도 줄어드는 시간이 작습니다.`,
  addsUp: (w, n, pk, saved, t, one, k) => `하지만 작은 차이도 쌓입니다: ${w.crew(w, n, pk)}이면 ${saved} 이른 ${w.when(t, k)} 포장됩니다${one ? "(시도 1번)" : ""}.`,
  earliestTried: (w, n, pk, saved, t, one, k) => `시도한 것 중 가장 이른 완료는 ${w.crew(w, n, pk)}으로 ${t}${k ? "" : " 뒤"}입니다${one ? "(시도 1번)" : ""}.`,
  nearBelow: (w, n, later, noise, one) => `${w.pickers(n)}이면 마지막 주문이 ${later} 늦게 포장됩니다${one ? "(시도 1번)" : ""}. 시도끼리 차이 나는 ${noise} 안입니다.`,
  fewerPackers: (w, pk, later, t, one, k) => `${w.packers(pk)}이면 ${later} 늦은 ${w.when(t, k)} 끝납니다${one ? "(시도 1번)" : ""}.`,
  fewerPeople: (w, n, k, fewer, later, one) => `${w.crew(w, n, k)}이면 ${fewer}명 적고, 마지막 주문은 ${later >= 1 ? `${w.minutes(later)} 늦게` : "늦지 않게"} 포장됩니다${one ? "(한 번의 시도)" : ""}.`,
  bothJobs: (w, n, pk) => `이렇게 작은 곳에서는 한 사람이 피킹과 포장을 함께 하기도 합니다. 이 모델은 두 일을 나눠 두므로, ${w.crew(w, n, pk)}은 여기서 ${n + pk}명이지, 한 사람이 나눠 맡는 일 ${n + pk}개가 아닙니다.`,
  workday: (d) => (d.roundTheClock ? `주문이 하루 종일 들어옵니다(22:00~06:00 사이가 ${d.nightPct}%). 그래서 이 시각은 일하는 시각이 아닙니다. 작업 시작 시각과, 그날 나가는 주문의 마감 시각을 알려 주세요.` : ""),
  ifDay: (s, d) => { const a = d.assumed.start ? `작업이 ${d.start}에 시작` : null, b = d.assumed.cutoff ? `${d.cutoff} 이후 주문이 다음 날 나간` : null; return `${a && b ? `${a}하고 ${b}다면` : a ? `${a}한다면` : `${b}다면`}, ${s}`; },
  workdayDetail: (d) => {
    const as = (x) => (x ? "(가정)" : "");
    return [d.start !== null && `작업은 ${d.start}${as(d.assumed.start)}에 시작하고, 그 전에 들어온 주문은 그때 기다리고 있습니다.`,
      d.cutoff !== null && (d.oneDay ? (d.carried ? `주문 ${d.orders}건 중 ${d.carried}건은 마감 ${d.cutoff}${as(d.assumed.cutoff)} 뒤에 들어와 어젯밤 주문으로 보고, 역시 시작 때 기다립니다.` : "")
        : `마감 ${d.cutoff}${as(d.assumed.cutoff)} 뒤에 들어온 주문은 다음 날 나갑니다.` + (d.carried ? ` 그래서 이 날의 주문 ${d.orders}건 중 ${d.carried}건은 전날 들어온 것으로, 시작 때 기다립니다.` : "")),
      ].filter(Boolean).join(" ");
  },
  climbAt: (t, k) => (k ? `${t}까지` : `${t} 안에`),
  climb: (w, crews, k, fewerOut, close) => `이날 주문은 ${crews.map((c, i) => `${i === 0 ? w.crew(w, c.n, c.pk) : c.pk === null || c.pk === undefined ? `${c.n}명` : `${c.n}명과 ${c.pk}명`}이면 ${w.climbAt(c.t, k)}${i === 0 && fewerOut ? "(이보다 적으면 하루 근무 안에 끝나지 않습니다)" : ""}`).join(", ")} 모두 포장됩니다${close ? `. ${w.closeWho(w, close)} 기준선에 걸쳐 있습니다` : ""}. 언제까지 내보내야 하는지 알려 주시면 그에 맞는 인원을 답합니다.`,
  climbNone: (w, n, pk, t, k, little, top, hi = 8, kMax = 8, room = false) => `${pk === null || pk === undefined ? w.pickers(hi) : `피커 ${hi}명과 포장 인원 ${kMax}명`}까지 어떤 인원도 이날 주문을 하루 근무 8시간 안에 내보내지 못합니다. ${top ? (room ? "이 공간에 들어가는 가장 큰 인원인" : "이 모델의 가장 큰 인원인") : "아직 도움이 되는 가장 큰 인원인"} ${w.crew(w, n, pk)}이면 ${w.when(t, k)} 끝납니다.`,
  closeWho: (w, c) => `${c.n}번째 ${c.role === "picker" ? "피커를" : "포장 인원을"} 더 둘지는`, // with its particle
  closeCall: (w, s, c) => s.replace(/\.$/, `. ${w.closeWho(w, c)} 기준선에 걸쳐 있습니다.`),
  shortDay: (w, n, k, by, one) => `${w.crew(w, n, k)}이면 ${by} 끝납니다${one ? "(한 번의 시도)" : ""}.`,
  unfinishedArrivals: (w, hi, hours, last, after, start) => `${w.pickers(hi)}으로도 시뮬레이션 ${hours}시간 안에 모든 주문을 포장하지 못합니다. 주문이 ${last}까지 계속 들어오기 때문이며, 작업 시작 ${start}에서 ${after} 뒤입니다. 이 시각이 고객의 주문 시각이라면 작업 시작 시각과 그날 주문 마감 시각을 알려 주세요(start와 cutoff).`,
  also: (list) => `이렇게도 말할 수 있습니다: ${list.map((o) => `--${o.option} ${o.example}(${({ start: "작업 시작 시각", cutoff: "그날 주문 마감 시각", perShoeBox: "신발 상자 하나에 들어가는 상품 수", day: "파일의 다른 날", unitSec: "행의 수량 하나가 더하는 초" })[o.option]})`).join(", ")}.`,
  unfinished: (w, hi, hours) => `${w.pickers(hi)}으로도 시뮬레이션 ${hours}시간 안에 모든 주문을 포장하지 못합니다. 파일을 나누거나 check_orders로 확인하세요.`,
  nothing: () => "쓸 수 있는 결과를 준 인원이 없습니다. 아래의 잘못된 실행을 보세요.",

  arrivals: (w, last, after, top, k, saves, pk, one) => `완료는 주문 자체가 정합니다: 마지막 주문이 ${w.when(last, k)} 들어오고 약 ${after} 뒤에 포장됩니다. ${w.evenTop(w, top, saves, pk, one)}`,
  lastOrders: (w, g, at, k) => `${g.count === 1 ? "마지막 주문이" : `주문 ${g.count}건이 한꺼번에`} ${w.when(at(g.atMin), k)} 들어오고, ` +
    (w.mostOf(g.lastOrder.stages) ? `${g.count === 1 ? "그 주문은" : "그중 마지막 주문은"} ${w.mostOf(g.lastOrder.stages)}.` : `인원이 ${g.count === 1 ? "그것을" : "이를"} 끝까지 처리합니다.`),
  mostOf: (s) => { const total = Object.values(s).reduce((n, x) => n + x, 0), [key, min] = Object.entries(s).reduce((a, e) => (e[1] > a[1] ? e : a), ["", 0]), m = Math.round(min);
    if (!(total > 0) || min * 2 <= total || m < 1) return null;
    return { picker: `빈 피커를 ${m}분 기다립니다`, walk: `피커의 이동에 ${m}분을 씁니다`, handle: `선반에서 ${m}분을 씁니다`, others: `피커가 다른 주문을 처리하는 동안 ${m}분 기다립니다`,
      blocked: `통로에서 ${m}분 막힙니다`, bench: `포장을 ${m}분 기다립니다`, packing: `포장에 ${m}분 걸립니다`, held: `포장에서 ${m}분 보류됩니다`, records: `기록을 ${m}분 기다립니다` }[key] ?? null; },
  lastOrdersMore: (w, g, top, at, k) => `${w.pickers(top.pickers)}이면 이 주문의 절반이 ${at(g.atMin + g.medianMin)} 대신 ${at(top.atMin + top.medianMin)}${k ? "까지" : " 안에"} 포장되지만, 맨 마지막 주문은 거의 당겨지지 않습니다.`,
  lastOrdersSame: (w, top, saves, pk, one) => w.evenTop(w, top, saves, pk, one),
  evenTop: (w, top, saves, pk, one) => (saves === null || saves === undefined || Math.round(saves) <= 0 ? `${w.crew(w, top, pk)}도 더 일찍 끝나지 않습니다.` : `${w.crew(w, top, pk)}도 ${w.minutes(saves)} 일찍 끝날 뿐입니다${one ? "(그 인원으로 해 본 한 번의 시도)" : ""}.`),
  packing: (w, picked, packed, n, more, k) => `완료는 포장이 정하므로, 답은 포장 인원 한 명 더입니다: 피킹은 ${w.when(picked, k)} 끝나지만, ${w.packers(n)}으로는 마지막 주문이 ${w.when(packed, k)}야 포장됩니다. ${w.packers(n + 1)}이면 ${w.when(more, k)} 포장됩니다.`,
  packingTaken: (w, picked, packed, n, more, k, answer) => `완료는 포장이 정하므로, 답에 ${answer === n + 1 ? "포장 인원 한 명을 더" : `포장 인원 ${answer}명을`} 넣었습니다: 피킹은 ${w.when(picked, k)} 끝나고, ${w.packers(n)}이면 마지막 주문이 ${w.when(packed, k)}야, ${w.packers(n + 1)}이면 ${w.when(more, k)} 포장됩니다.`,
  packingTail: (w, picked, packed, n, k) => `피킹이 끝난 뒤에도 포장이 이어지지만(피킹은 ${w.when(picked, k)}, 포장은 ${w.packers(n)}으로 ${w.when(packed, k)} 끝남), 포장 인원 한 명을 더 두어도 피커 한 명을 더 두는 것보다 낫지 않습니다.`,
  packingUntested: (w, picked, packed, n, k, tables, said) => `피킹이 끝난 뒤에도 포장이 이어집니다(피킹은 ${w.when(picked, k)}, 포장은 ${w.packers(n)}으로 ${w.when(packed, k)} 끝남)${said ? "" : tables ? `. 이 방에는 포장대 ${tables}개가 설 자리가 있습니다` : ". 이 모델의 포장 인원은 최대 8명입니다"}.`,
  roomTables: (w, k) => `이 방에는 포장대 ${k}개가 설 자리가 있어서, 포장 인원을 더 늘려 보지 않았습니다.`,
  roomHolds: (w, k, n) => `이 방에는 포장대 ${k}개와 ${w.pickers(n)}이 설 자리가 있어서, 더 큰 인원은 시도하지 않았습니다.`,
  mostPickers: (w, hi) => `피커가 더 있으면 여전히 빨라집니다: ${w.pickers(hi)}이 ${where(hi)} 최대입니다.`,
  lastHelped: (w, n, saved) => `${w.ordinal(n)} 피커도 완료를 ${saved} 앞당깁니다.`,
  noRoom: (w, n, range) => `${w.pickers(n)}이 ${range ? "지정한 범위의" : "이 모델로 시뮬레이션할 수 있는"} 최대라서, 더 큰 인원으로 여유를 둘 수 없습니다.`,
  nextHelps: (w, n, saved) => `여유를 두고 싶다면, ${w.ordinal(n)} 피커가 완료를 ${saved} 더 앞당깁니다.`,
  beyondPacking: (w, n, picked, packed, k) => `그 이상은 포장이 이득을 삼킵니다: ${w.pickers(n)}이면 피킹은 ${w.when(picked, k)} 끝나지만, 마지막 주문은 여전히 ${w.when(packed, k)} 포장됩니다. 피커가 아니라 포장 인원을 늘려야 앞당겨집니다.`,
  beyondAisles: (w, from, to) => `그 이상은 피커들이 통로에서 서로를 기다립니다: 일하는 시간의 ${from}%, 한 명 더 있으면 ${to}%입니다.`,
  beyondWork: (w, n, pct) => `그 이상은 한 명을 더 두어도 할 일이 적습니다: ${w.pickers(n)}일 때 가장 한가한 사람은 평균의 ${pct}%만 피킹합니다. 주문을 한꺼번에 더 많은 피킹 이동으로 나눌 수 없기 때문입니다.`,
  narrow: (pct) => `${pct === null ? "이것은" : `여기서 피커는 일하는 시간의 ${pct}%를 통로에서 기다리는데, 이것은`} 아무도 지나칠 수 없는 좁은 통로의 가장 나쁜 경우입니다: 지나칠 수 있을 만큼 넓은 통로에서는 서로 덜 막으므로, 피커를 늘리는 가치가 보이는 것보다 큽니다.`,
  beyondUnclear: () => "그 이상은 한 명을 더 두어도 줄어드는 시간이 작고, 뚜렷한 원인 하나가 보이지 않습니다: 포장, 통로 대기, 일의 몫이 거의 그대로입니다.",
  noneMeetsAll: (w, hi, deadline, k) => `${w.pickers(hi)}까지 어떤 인원도 모든 시도에서 모든 주문을 ${w.by(deadline, k)} 포장하지 못합니다.`,
  dateOnly: (col) => `"${col}" 열에는 시각 없이 날짜만 있습니다: 그날의 주문이 모두 처음부터 있고, 피커가 비는 대로 나갑니다.`,
  scout: "1 (길 찾기용)",

  headClimb: ["피커", "포장 인원", "마지막 피킹", "마지막 주문 포장", "지급 근무시간", "시도별 범위", "마지막 한 명이 줄인 시간", "통로 대기", "시도"],
  head: ["피커", "포장 인원", "마지막 피킹", "마지막 주문 포장", "지급 근무시간", "시도별 범위", "마지막 한 명이 줄인 시간", "통로 대기", "시도"],
  none: "–",
  tries: (row) => row.tried === 1 && !row.complete && !row.stuck && !row.failed && !row.unfinished ? "1 (길 찾기용)" : `${row.tried - row.stuck - row.failed - row.unfinished}번 정상` + (row.stuck ? `, ${row.stuck}번 멈춤` : "") + (row.failed ? `, ${row.failed}번 실패` : "") + (row.unfinished ? `, ${row.unfinished}번 미완료` : ""),
  tableNote: (k) => `시간은 ${k ? "시각" : "피킹 시작부터 센 시간"}이고, 시도의 평균입니다. 시도가 1번인 인원은 길을 찾는 데만 썼고, 줄인 시간은 모든 시도를 마친 인원끼리만 보여 줍니다. "완료"는 마지막 주문이 포장되어 출고 준비가 된 때입니다: 피킹했지만 포장을 기다리는 주문은 고객에게는 아직 끝나지 않은 것입니다. 지급 근무시간: 피커와 포장 인원을 합한 수에 시작부터 마지막 주문 포장까지의 시간을 곱한 것입니다.`,

  problem: (w, p) => `${w.pickers(p.pickers)}, ${w.packers(p.packers)}, 시도 ${p.seed}: ` + (p.status === "error" ? `시뮬레이션이 실패했습니다(${p.error})` : p.status === "stuck" ? "피커들이 통로에서 꼼짝 못 했습니다. 이 시도는 시간이 아니라 실패로 셉니다" : "실행이 끝날 때까지 다 끝나지 않았습니다"),
  problemsHead: "잘못된 실행(평균에 섞지 않고 따로 둡니다):",

  assumedHead: "가정:",
  layout: "창고는 여러분의 창고가 아니라 공개 데이터셋의 신발 창고입니다(통로 세 개, 폭 1.47 m 통로, 가운데 포장). 정확한 시각보다 인원끼리의 차이를 보세요. 자기 창고는 --room으로 넣을 수 있습니다(통로, 길이, 선반; docs/your-warehouse.md).",
  layoutPage: "창고는 여러분의 창고가 아니라 공개 데이터셋의 신발 창고입니다(통로 세 개, 폭 1.47 m 통로, 가운데 포장). 정확한 시각보다 인원끼리의 차이를 보세요. 자기 창고는 \"우리 창고\"에서 그릴 수 있습니다.",
  encoding: (name) => (name === "UTF-16" ? "파일 앞부분이 UTF-16이라고 알려 주어 UTF-16 텍스트로 읽었습니다." : `파일이 UTF-8이 아니라서, 알려진 열 이름이 나오는 인코딩인 ${name}(으)로 읽었습니다.`),
  units: (sec, given) => `행 하나는 그 선반에 한 번 가는 것입니다: 걸어가기, 찾기, 스캔, 확인은 한 번만 세고, 그 행의 수량이 하나 늘 때마다 ${sec}초가 더해집니다(${given ? "지정한 값" : "실제 피킹 기록에서 낱개로 잰 값. 박스째나 큰 상품은 더 걸려 약 4.3초입니다"}).`,
  timesFrom: (col, first) => `주문은 "${col}" 열의 시각부터 셉니다. 주문이 들어오고 피커가 비어 있으면 피킹할 수 있습니다. 첫 피킹 이동은 ${first}에 나갑니다.`,
  startClamp: (start, n) => `피커는 ${start}에 시작합니다. 그보다 앞선 주문 행 ${n}개는 그때 기다리고 있습니다.`,
  noStart: (first) => `다른 시작 시각을 말하지 않아서, 피커는 첫 피킹 이동과 함께 ${first}에 시작합니다.`,
  noTimes: (start) => `파일에 주문 시각이 없습니다: 모든 주문이 처음부터${start ? `(${start})` : ""} 있고, 피커가 비는 대로 나갑니다.`,
  waves: (lines, min, perBox = 1) => `피킹 이동 한 번은 주문이 ${lines}개 또는 ${min}분 동안 들어오거나, 카트가 차면(신발 상자 자리 27개에 ${Math.floor(27 * perBox)}개, 주문 8건) 그중 먼저 오는 때에 끝납니다: 피커는 카트가 다 찰 때까지 기다리지 않고, 더 큰 주문은 여러 번에 나눠 나갑니다.`,
  space: (given, perBox) => given === null ? "다른 말이 없어서 상품 하나가 카트에서 신발 상자 하나만큼의 자리를 차지한다고 봅니다(33 x 20 x 12 cm). 상품이 더 작아 신발 상자 하나에 여러 개 들어가면, 한 번에 더 많이 담기므로 필요한 인원이 줄어듭니다."
    : given === 0.5 ? "지정한 대로 상품 하나가 카트에서 신발 상자 두 자리를 차지합니다(한 자리 33 x 20 x 12 cm). 택배 상자나 카톤에도 절반만 들어갑니다."
    : given === 1 ? "지정한 대로 상품 하나가 카트에서 신발 상자 하나만큼의 자리를 차지합니다(33 x 20 x 12 cm)."
    : `지정한 대로 카트의 신발 상자(33 x 20 x 12 cm) 한 자리에 ${perBox}개가 들어갑니다. 택배 상자나 카톤에도 ${perBox}배 들어갑니다.`,
  unpackedWhy: { held: "포장에서 예외로 보류", nothing: "모든 줄이 결품", packing: "실행이 끝날 때 포장되지 않음", picking: "실행이 끝날 때 피킹되지 않음", "not-released": "한 번도 내보내지 않음", other: "집계가 모르는 상태" },
  allPacked: "파일의 모든 주문이 모든 시도에서 포장됩니다; 완료는 그 마지막 주문입니다.",
  someUnpacked: (u) => `파일의 주문 ${u.min === u.max ? u.min : `${u.min}~${u.max}`}건은 ${u.min === u.max ? "시도마다" : "어떤 시도에서"} 포장되지 않습니다: 모든 줄이 결품입니다. 완료 시각에서는 빼고 봅니다.`,
  mapping: "여러분의 SKU는 이 창고에 없어서, 각 SKU가 같은 인기 순위의 창고 SKU 자리에 섭니다(by-demand). 이 답은 상품이 어디 있는지가 아니라 주문의 크기와 모양에 대한 것입니다.",
  stock: "재고: 주문한 상품은 모두 처음부터 주문 수량만큼 피킹 선반에 있습니다. 떨어지지도, 다시 채우지도, 입고하지도 않고, 리치 트럭도 다니지 않습니다.",
  staff: (n, minutes, hours) => `포장 인원 ${n}명, 처음부터 끝까지 있습니다. 피커는 약 ${hours}시간마다 ${minutes}분 쉬며, 한가한 때가 있으면 그때 쉽니다. 포장 인원은 쉬지 않고 일합니다.`,
  staffFound: (n, little, minutes, hours) => `포장 인원: 따라갈 수 있는 가장 적은 수로, 여기서는 ${n}명입니다. 피커가 가장 많을 때와 답의 피커 수일 때 모두, 한 명 적으면 ${little} 이상 늦게 끝나거나 마감을 놓칩니다. 모두 처음부터 끝까지 있습니다. 피커는 약 ${hours}시간마다 ${minutes}분 쉬며, 한가한 때가 있으면 그때 쉽니다. 포장 인원은 쉬지 않고 일합니다.`,
  staffClimb: (from, little, minutes, hours) => `포장 인원은 피커와 함께 셉니다: ${from}에서 시작해 한 명씩 늘리되, 마지막 피킹 뒤에도 포장이 이어지면 포장 인원을, 아니면 피커를 늘리고(어느 쪽을 늘려도 효과가 작으면 둘을 함께 늘려 봅니다), 한 명을 더 두어도 ${little}보다 덜 앞당겨지면 멈춥니다. 모두 처음부터 끝까지 일합니다. 피커는 약 ${hours}시간마다 ${minutes}분 쉬며, 한가한 때가 있으면 그때 쉽니다. 포장 인원은 쉬지 않고 일합니다.`,
  stations: "포장 인원이 2명 이상이면 절반은 웹 주문(3줄까지, 택배 상자)을, 절반은 매장 주문(카톤)을 포장합니다. 할 일이 없는 사람은 반대편에 주문 4건이 기다리면 그쪽을 돕습니다. 1명이면 둘 다 포장합니다.",
  shortSeen: (pct) => `피킹의 ${pct}%는 여전히 재고를 찾지 못했습니다(피킹 위치가 없는 SKU). 이 피킹은 끝난 것으로 세므로, 완료가 그만큼 이릅니다.`,
  triesNote: (n) => `인원마다 운을 바꿔(걷는 속도, 끼어드는 일) ${n}번씩 시도합니다. 마감은 모든 시도에서 지킬 때만 지킨다고 봅니다.`,
  day: (used, by, list) => `파일에 ${list.length}일의 주문이 있습니다(${list.map((d) => `${d.day}: ${d.lines}개`).join(", ")}). 이 답은 ${used}에 대한 것으로, ${({ busiest: "가장 바쁜 날입니다. 다른 날도 물어볼 수 있습니다", normal: "평소 하루, 개수로 가운데인 날입니다. 다른 날도 물어볼 수 있습니다", largest: "이 도구가 시뮬레이션할 수 있는 가장 바쁜 날입니다(더 바쁜 날은 하루에 받을 수 있는 양을 넘습니다). 다른 날도 물어볼 수 있습니다" })[by] ?? "고른 날입니다"}.`,
  ruleLittle: (little, given) => (given ? `"효과가 작다"는 피커나 포장 인원 한 명을 더 두어도 완료가 ${little}보다 덜 앞당겨진다는 뜻입니다(지정한 값).` : `"효과가 작다"는 피커나 포장 인원 한 명을 더 두어도 완료가 ${little}보다 덜 앞당겨진다는 뜻입니다.`),
  stoppedEarly: "답이 될 수 없는 것이 분명한 인원은 시뮬레이션하지 않았습니다.",
};

module.exports = crew;
