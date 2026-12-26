// 페이지 문구(한국어). words.en.js와 키가 같다(scripts/test_ask_page.js가 확인). 답의 문장은 답과 함께 온다(crew.ko.js).
// 파일에서 온 값(파일 이름, 열 이름)은 글자로만 들어간다.
(function (root, words) {
  if (typeof module === "object" && module.exports) module.exports = words;
  else (root.ASK_WORDS = root.ASK_WORDS || {}).ko = words;
})(this, (function () {
  return {
    lang: "ko", other: "en", otherName: "English", otherLabel: "이 페이지를 영어로 읽기",
    title: "피커가 몇 명 필요할까요?",
    tagline: "하루치 주문을 넣으면, 그날을 피커 1명부터 8명까지로 돌려 보고 마지막 주문이 언제 포장되는지 보여 줍니다.",
    skip: "답으로 건너뛰기",

    exampleLabel: "예시: 신발 창고의 하루, 2023년 1월 12일, 주문 208건에 1,574켤레",
    lateLabel: "같은 날, 마감을 12:00로 했을 때",
    yoursLabel: (name) => `내 파일: ${name}`,
    pastedName: "붙여 넣은 행",
    soFar: "아직 들어오는 중입니다: 모든 인원이 끝날 때까지 답이 바뀔 수 있습니다.",

    chartTitle: "피커 수별, 마지막 주문이 포장되는 시각",
    chartKey: "점: 시도의 평균. 선: 가장 이른 시도부터 가장 늦은 시도까지. 빈 점: 시도 1번뿐. 빨간 점: 잘못된 시도 있음. 화살표: 눈금보다 늦음, 시각은 옆에.",
    duration: (min) => { const m = Math.round(min); return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, "0")}분`; },
    pickers: (n) => `피커 ${n}명`,
    chosen: "답",
    deadline: (t) => `마감 ${t}`,
    notSimulated: "시뮬레이션하지 않음",
    oneTry: "시도 1번뿐",
    failed: "잘못된 시도 있음",
    rowTitle: (n, mean, min, max) => `피커 ${n}명: ${mean}` + (min !== max ? `, ${min}~${max}` : ""),
    tableCaption: "같은 숫자를 표로",

    assumedHead: "가정한 것",
    notCoveredHead: "이 답이 다루지 않는 것",
    notCovered: [
      "여러분의 창고. 배치는 예시의 신발 창고이고, 통로, 선반, 걷는 거리는 아직 넣을 수 없습니다.",
      "교대와 늦게 오는 사람: 모두 첫 주문부터 마지막 주문까지 있습니다. 피커의 휴식은 들어 있고(가정한 것 참조), 포장 인원의 휴식은 들어 있지 않습니다.",
      "재고가 떨어지는 일, 보충, 입고.",
      "상품의 크기. 주문 행의 수량이 하나 늘 때마다 시간이 조금 더해지는데, 손에 쥐어지는 낱개로 잰 값입니다. 박스째나 큰 상품은 더 걸립니다.",
      "넓은 통로. 여기 통로는 1.47 m라 서로 지나칠 수 없어서, 서로 기다리느라 잃는 시간은 가장 나쁜 경우입니다.",
      "피커나 포장 인원 8명 초과.",
    ],
    problemsHead: "잘못된 시도(평균에 섞지 않고 따로 둡니다)",

    yoursHead: "내 주문으로 해 보기",
    yoursIntro: "쇼핑몰이나 창고 시스템에서 내려받은 CSV 또는 엑셀 파일: 주문 행 하나에 한 줄, 주문번호와 상품 코드(SKU)가 있으면 됩니다. 시각과 수량 열은 있으면 좋지만 없어도 됩니다.",
    privacy: "파일은 내 컴퓨터에만 있습니다: 이 페이지 안에서 읽고, 어디에도 보내지 않습니다.",
    standInNote: "이 버전의 페이지는 자기 예시 파일만 돌려 볼 수 있습니다. 내 파일을 페이지 안에서 돌려 보는 것은 다음 버전에 들어옵니다.",
    drop: "주문 파일을 여기에 끌어다 놓으세요",
    choose: "파일 고르기",
    pasteLabel: "또는 머리글 줄과 함께 행을 붙여 넣으세요",
    pasteRun: "붙여 넣은 행 쓰기",
    deadlineLabel: "모든 주문 포장 마감(선택)",
    deadlineHint: "15:00 같은 시각",
    deadlineBad: (t) => `"${t}"는 15:00 같은 시각이 아닙니다.`,
    exampleFile: "예시 파일 내려받기(파일 모양 보기)",

    reading: (name) => `${name} 읽는 중 …`,
    running: "인원을 바꿔 가며 그날을 돌려 보는 중 …",
    progress: (done) => `시도 ${done}번 끝남.`,
    crewsDone: (list) => `모든 시도를 마친 인원: ${list}.`,
    noneDone: "아직 끝난 인원이 없습니다.",
    cancel: "멈추기",
    cancelled: "멈췄습니다. 남긴 것은 없고, 파일은 어디에도 보내지 않았습니다.",
    back: "예시로 돌아가기",
    status: { example: "예시를 보여 줍니다.", final: "내 파일의 답이 나왔습니다.", partial: "새 결과가 들어왔습니다." },

    refusedHead: "이 파일은 아직 쓸 수 없습니다",
    refusedNext: "위에 적힌 행을 스프레드시트에서 고치고 저장한 다음, 파일을 다시 끌어다 놓으세요.",
    refusedMore: (n) => `그리고 ${n}개 더`,
    columnsHead: "어느 열이 주문이고, 어느 열이 상품인가요?",
    columnsIntro: "이 파일의 열 이름은 읽는 프로그램이 아는 이름이 아닙니다. 골라 주세요:",
    orderColumn: "주문번호",
    skuColumn: "상품 코드(SKU)",
    columnNone: "– 고르기 –",
    columnsRun: "이 열로 쓰기",
    columnsSame: "서로 다른 두 열을 고르세요.",
    readerSaid: "읽는 프로그램이 한 말",

    daysHead: "파일에 여러 날의 주문이 있습니다",
    daysIntro: (used) => `이 답은 가장 바쁜 날인 ${used}에 대한 것입니다. 다른 날을 고를 수 있습니다:`,
    dayOption: (day, units) => `${day}: ${units}개`,
    daysRun: "이 날 보기",

    errorHead: "저희 쪽에서 문제가 생겼습니다",
    errorText: "시뮬레이션이 오류로 멈췄습니다. 파일이 잘못되어서 생긴 일이 아닙니다. 다시 해 보시고, 또 그러면 아래 메시지와 함께 알려 주세요.",
    retry: "다시 해 보기",
    unavailableHead: "이 페이지는 아직 내 파일을 돌려 볼 수 없습니다",
    unavailableText: "페이지는 파일을 읽을 수 있지만, 페이지 안에서 시뮬레이션하는 것은 다음 버전에 들어옵니다. 지금은 이 프로젝트의 명령줄에서 같은 답이 나옵니다: node lab/cli.js people your-orders.csv",
    englishOnly: "이 답은 지금은 영어로만 쓰여 있습니다.",
    tooBig: (mb) => `파일이 ${mb} MB입니다. 하루치 행만 남기고(스프레드시트에서 날짜 열로 거르기) 저장한 다음, 그 파일을 끌어다 놓으세요.`,

    whyHead: (n) => `피커 ${n}명으로 계속하면요?`,
    whyIntro: (n, deadline) => `같은 날을 피커 ${n}명으로, 모든 주문의 마감을 ${deadline}로 했을 때: 어떤 주문이 늦고, 그 시간이 어디에 쓰였는지.`,
    whyMoment: "3D 화면이 그 순간에서 열리게 됩니다. 아직은 열리지 않습니다.",
    whyAssumed: "이 답이 가정한 것",
    comingHead: "앞으로 들어올 것",
    coming: [
      { q: "어떤 상품을 어디로 옮겨야 하나요?", a: "각 상품이 지금 어디 있는지 적은 파일이 필요합니다. 아직 시작하지 않았습니다." },
    ],
    watchHead: "3D로 보기",
    watchText: "3D 창고에서 피커, 통로, 포장이 움직이는 모습을 볼 수 있습니다. 링크는 창고 목록을 엽니다. 이 예시의 날짜는 아직 여기서 고를 수 없습니다.",
    watchLink: "3D 창고 열기",

    wordsHead: "여기서 쓰는 말",
    glossary: [
      ["피커", "통로를 걸으며 선반에서 주문 상품을 꺼내 오는 사람."],
      ["포장 인원", "피킹한 주문을 작업대에서 포장하는 사람."],
      ["시도", "인원마다 그날을 3번 돌려 봅니다. 걷는 속도와 끼어드는 일이 조금씩 다릅니다."],
      ["피킹 이동", "작은 주문 여러 건을 한 번에 담으려고 카트를 끌고 통로를 한 바퀴 도는 것."],
    ],
    credit: "예시 데이터: R. Furlan de Assis (2024), Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company, Mendeley Data, CC BY 4.0. 바꾼 점: 하루치를 주문 파일로 썼고, 선반 자리가 없는 상품 16개의 39행을 뺐습니다.",
    creditLink: "https://doi.org/10.17632/pf2w725pw3.1",
    licence: "코드는 MIT 라이선스입니다.",
  };
})());
