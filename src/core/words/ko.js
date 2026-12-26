"use strict";
// The words of the page in Korean: one flat object, same keys and same {placeholders} as en.js (scripts/test_words.js checks).
// A value is a text, or { one, other }; Korean has no plural, so both are the same text.
module.exports = {
  // page
  "page.storage.RANDOM": "무작위 배치",
  "page.storage.CLASS-BASED": "등급별 배치",
  "page.storage.DEDICATED": "상품별 고정 배치",
  "page.storage.HYBRID": "혼합 배치",
  "page.list.kind.research": "연구",
  "page.list.shown": "{shown}건 조회",
  "page.list.label": "창고 선택",
  "page.leave.confirm": "현재 실행을 종료하고 창고 선택으로 돌아갈까요? 저장하지 않은 실행 기록은 사라집니다.",
  "page.load.file": "{name}을(를) 불러오지 못했습니다 ({status}).",
  "page.cover.layout": "위치 데이터를 불러오는 중…",
  "page.cover.waves": "주문 웨이브를 불러오는 중…",
  "page.cover.waves.missing": "waves.json이 없습니다. scripts/convert_waves.py를 실행한 뒤 다시 빌드하세요.",
  "page.cover.building": "랙과 상자를 만드는 중…",
  "page.cover.loading": "불러오는 중…",
  "page.load.failed": "창고를 불러오지 못했습니다.",
  "page.title": "WMS · 창고 운영 모니터",

  // legend
  "legend.coverage": "전체 {picked}라인 중 {missing}라인({pct}%)과 배치 ID {ids}건에 좌표가 없습니다.",
  "legend.view": "표시",
  "legend.view.boxes": "상자",
  "legend.view.blocks": "위치",
  "legend.colour": "색상",
  "legend.colour.real": "기본",
  "legend.colour.class": "등급",
  "legend.colour.picks": "피킹",
  "legend.colour.stock": "재고",
  "legend.note.real": "품번별 색상입니다. 한 상자에 한 켤레, 한 케이스에 최대 여섯 켤레로 가정합니다.",
  "legend.note.stock": "합성 재고 · 빨강은 비어 있음, 주황은 절반, 초록은 가득 참",
  "legend.picks.max": "최대 {maxPicks}회 (로그 눈금)",
  "legend.assumptions": "데이터와 가정",
  "legend.assumptions.stock": "위치마다 품번·사이즈 조합이 18개입니다. 수량은 합성값입니다. 도면 기준 피킹 위치는 36상자(3×6×2), 예비 위치는 28케이스(7×4)까지 적재합니다. 웨이브에는 가장 이른 주문 시각을 적용하고 선택한 배치 방식으로 품번과 사이즈를 찾습니다.",
  "legend.assumptions.layout": "여러 랙 행이 한 통로를 공유합니다. 도면 기준 양면 랙 깊이 1.52m, 간격 3m, 통로 폭 1.47m입니다. 도면의 랙 동쪽은 빈 공간으로 포장대·합포장·장비·대기장 배치는 예시입니다. 주문은 Customer_Order.csv를 따릅니다. K-23-40은 원본 높이가 K-23-30과 중복돼 4단으로 추정했습니다.",
  "legend.toggle": "표시",
  "legend.code": "센터 코드",

  // app
  "app.build": "빌드 {commit}{dirty}",
  "app.build.unknown": "빌드 정보 없음",
  "app.build.dirty": "커밋하지 않은 변경 포함",

  // lang
  "lang.name.en": "English",
  "lang.name.ko": "한국어",
  "lang.switch.en": "Read this page in English",
  "lang.switch.ko": "이 페이지를 한국어로 보기",

  // home
  "home.title": "물류센터 시뮬레이터",
  "home.tagline": "연구용 시뮬레이션",
  "home.heading": "물류센터 선택",
  "home.search": "검색어",
  "home.search.placeholder": "센터 코드 또는 배치 방식",
  "home.clear": "초기화",
  "home.col.code": "센터 코드",
  "home.col.storage": "배치 방식",
  "home.col.kind": "구분",
  "home.loading": "창고 목록을 불러오는 중…",
  "home.preview.alt": "랙과 피킹 통로, 포장대 및 도크가 보이는 시뮬레이터 전경",
  "home.preview.title": "신발 물류센터",
  "home.preview.text": "공개 주문·배치 데이터와 합성 재고를 사용합니다. 목록에서 배치 방식을 선택하면 해당 창고가 열립니다.",
};
