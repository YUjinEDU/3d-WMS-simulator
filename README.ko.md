<h1 align="center">warehouse-whatif</h1>

<p align="center">
  <a href="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml?query=branch%3Amain"><img src="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml/badge.svg?branch=main" alt="main의 검사 결과" height="20"></a>
  <a href="LICENSE"><img src="docs/img/readme/badge-mit.svg" alt="라이선스: MIT" height="20"></a>
</p>

<p align="center"><b>주문 파일을 넣고 우리 창고를 그려 보세요. 사람을 더 뽑거나 선반을 옮기기 전에, 그 하루가 어떻게 흘러가는지 먼저 보여 줍니다.</b></p>

<!-- published: 페이지가 이 주소에서 답하면, 이렇게 표시한 두 블록(여기와 "내 주문으로 해 보기" 맨 위)의 주석을 풉니다.
<h3 align="center"><a href="https://yujinedu.github.io/3d-WMS-simulator/?lang=ko">브라우저에서 바로 열기</a></h3>
published -->

<p align="center">
  <a href="#내-주문으로-해-보기">해 보기</a> ·
  <a href="#창고-안을-걸어-보기">3D 창고</a> ·
  <a href="#얼마나-믿어도-되나">얼마나 믿어도 되나</a> ·
  <a href="docs/README.md">문서</a> ·
  <a href="README.md">English</a>
</p>

<!-- Film: npm run film:race, drawn from the engine's own runs of the example day; its numbers are in docs/img/film/race.json. -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-ko.webp">
  <img src="docs/img/film/race-light-ko.webp" alt="같은 주문 208건을 피커 2명, 3명, 4명이 나란히 처리한다. 2명은 13:41, 3명은 12:22, 4명은 12:18에 끝난다. 피커 3명, 포장 인원 2명이면 충분하다" width="100%">
</picture>

### 세 번째 사람은 79분을 줄여 줍니다. 네 번째는 4분입니다.

실제 신발 창고의 하루, 주문 208건을 피커 2명, 3명, 4명으로 사람 한 명 한 명까지 움직여 본 결과입니다. **우리 창고**에서는
몇 번째 사람까지 뽑을 만할까요? 하루치 주문과 창고 크기를 넣으면 1~2분 만에, 내 컴퓨터 안에서 알려 줍니다.

<sub>영상은 세 번 돌린 것 중 한 번입니다. 세 번의 평균으로는 피커 3명과 포장 인원 2명이 12:24(12:17~12:32)에 끝내고, 네 번째 피커는 5분을 줄입니다. <a href="src/ask/answers/example.json">전체 답</a></sub>

## 내 주문, 우리 창고

<!-- 영상: CI 작업 film-page(npm run film:page, docs/img/film/page-*; 화면의 기다림을 얼마나 줄였는지는 page.json에). -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/page-room-dark-ko.webp">
  <img src="docs/img/film/page-room-light-ko.webp" alt="답 화면: 양초 가게 파일을 마감 16:00과 함께 놓으면 양식대로 차고가 그려지고(3.6 m 통로 4개, 파일의 실제 피킹 한 바퀴), 이어서 답이 나온다" width="100%">
</picture>

<sub>영상은 화면 그대로이고, 기다리는 시간만 줄였습니다. 통로를 하나 더하고, 통로를 한 칸 늘리고(4.8 m), 카트를 고릅니다.</sub>

**카트냐 바구니냐:** 영상의 차고에서 카트를 쓰면 *"평소 하루(12월 16일, 360개)와 가장 바쁜 날(12월 14일, 506개) 모두 피커 1명과
포장 인원 1명이면 마감 16:00을 지킵니다."* 아무것도 고르지 않았을 때 화면이 세는 작은 바구니(4개)라면, 가장 바쁜 날에는 피커 2명과
포장 인원 2명이 필요합니다.

```bash
node lab/cli.js people candles.csv --room "aisles=5 length=4.8 width=1.2 shelves=3 per-shelf=6 carry=24" --deadline 16:00 --lang ko   # 카트
node lab/cli.js people candles.csv --room "aisles=5 length=4.8 width=1.2 shelves=3 per-shelf=6" --deadline 16:00 --lang ko            # 바구니(4개)
```

쇼핑몰이나 WMS에서 내려받은 CSV, 엑셀 파일을 화면에 놓고 창고를 알려 주세요. 통로 수, 통로 길이와 폭, 선반 단수, 한 사람이
한 번에 들고 다니는 것(바구니, 토트, 카트), 그리고 알고 있다면 한 사람이 한 시간에 집는 주문 줄 수면 됩니다. 숫자를 바꿀 때마다 그림이 따라 바뀌고, 답도 그 창고에 맞춰 나옵니다.
**파일은 내 컴퓨터 밖으로 나가지 않습니다.** 계산이 브라우저 탭 안에서 모두 끝나기 때문에 서버도, 회원 가입도 없습니다.

**무엇을 재나:** 숫자 일곱 개입니다. 줄자나 걸음으로 10분이면 됩니다. [내 창고 넣기](docs/your-warehouse.ko.md)

**그다음 3D로:** 답의 하루를 내가 그린 창고에서 그대로 재생합니다. 사람을 따라가거나, 통로를 걷거나, 위에서 내려다보세요.

<!-- 영상: CI 작업 film-room3d(npm run film:room3d, docs/img/film/room3d-*): 방문자의 창고, 9.6 m 통로 6개, 예시의 하루. -->
<picture>
  <img src="docs/img/film/room3d-ko.webp" alt="양식에 그린 통로 6개짜리 창고가 3D로 서고 위에서 내려다보인다. 토트를 든 피커들이 통로를 걷고, 포장대에서 두 사람이 일한다" width="100%">
</picture>

<sub>영상: 양식에 그린 9.6 m 통로 6개짜리 창고에서 예시의 하루(피커 5명, 포장 인원 2명)를 60배속으로.</sub>

<sub>영상 속 양초 가게는 지어낸 가게입니다. 크리스마스를 앞둔 닷새 동안 하루 주문 158~236건, 상품 65가지입니다. 파일은 <code>node src/ask/make/candles_csv.js candles.csv</code>로 만들 수 있습니다.</sub>

## 이런 질문에 답합니다

### 몇 명이 필요한가?

*"피커 3명과 포장 인원 2명이면 충분합니다. 마지막 주문은 12:24에 포장됩니다."* 양초 가게 차고에서 바구니를 들고 일하고 택배 차가
16:00에 온다면, 평소에는 피커 1명과 포장 인원 1명, 가장 바쁜 날에는 2명씩이면 됩니다(카트를 쓰면 달라집니다. 위 영상).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/answer-dark-ko.webp">
  <img src="docs/img/readme/answer-light-ko.webp" alt="답 카드: 피커 3명과 포장 인원 2명이면 충분하고, 피커 1~8명일 때 마지막 주문이 언제 포장되는지">
</picture>

### 주문이 왜 늦나?

예시 하루를 피커 2명과 포장 인원 4명으로 12:30까지 내보내려 하면, 늦는 주문은 시간의 93 %를 <em>빈 피커를 기다리며</em>
보냅니다. 피커를 한 명 더 두면 늦던 주문이 모두 제때 나갑니다. 화면에는 예시의 답만 나오고, 내 파일은 명령 하나로 물어봅니다:
`node lab/cli.js why orders.csv --pickers 2 --deadline 12:30 --lang ko`

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/why-dark-ko.webp">
  <img src="docs/img/readme/why-light-ko.webp" alt="늦은 주문의 시간이 간 곳: 빈 피커를 기다림 2시간 23분, 93 %; 걷기 4 %; 피킹 2 %; 포장 1 %">
</picture>

### 선반을 옮기면?

<em>바꾸면 어떻게 될까?</em>를 누르면 바꾼 창고가 지금 창고 옆에 나란히 그려지고, 내 주문으로 둘을 비교합니다. 차고에 상품이
아무렇게나 놓여 있다면, 잘 팔리는 상품을 포장대 옆 통로로 옮기기만 해도 걷는 거리가 49% 줄어, 모든 사람을 합쳐 하루 약 23분 덜 걷습니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/page-whatif-dark-ko.webp">
  <img src="docs/img/film/page-whatif-light-ko.webp" alt="바꾸면 어떻게 될까?를 누르고 '잘 팔리는 상품을 포장대 옆으로'를 고르면, 바꾼 창고가 지금 창고 옆에 같은 피킹 한 바퀴와 함께 그려지고 답이 나온다: 걷는 거리 49% 감소" width="100%">
</picture>

## 내 주문으로 해 보기

<!-- published
**설치 없이:** <https://yujinedu.github.io/3d-WMS-simulator/?lang=ko>를 열고 파일을 놓으세요. 브라우저 탭 안에서 돌아가고, 파일은 내 컴퓨터 밖으로 나가지 않습니다.

**내 컴퓨터에서 명령줄로도** 같은 엔진을 쓸 수 있습니다.
published -->
[Git](https://git-scm.com/downloads)과 [Node.js](https://nodejs.org/) 20 이상이 필요합니다. 윈도우에서는 시작을 누르고
`cmd`를 입력해 명령 프롬프트를 엽니다.

```bash
git clone --depth 1 https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
node lab/cli.js people orders.csv
```

`orders.csv`는 내려받은 주문 파일입니다. 새로 생긴 폴더에 복사해 두세요. 당장 쓸 파일이 없으면
[예시 하루](src/ask/examples/footwear-2023-01-12.csv)로 해 볼 수 있습니다:
`node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv`. 이 명령은 따로 설치할 것이 없습니다.

**우리 창고로:** `node lab/cli.js people orders.csv --room "aisles=8 length=12 shelves=3 carry=24 pace=80" --deadline 16:00`

**브라우저에서** 그림 속 화면과 3D 창고를 보려면:

```bash
npm ci
npm run build
npm start
```

<http://localhost:3001/?lang=ko>를 열고 파일을 놓으면 됩니다. 3D 창고는 <http://localhost:3001/3d/?lang=ko>에 있습니다.

<details>
<summary><b>파일에 필요한 것과 다른 질문들</b></summary>

- **파일:** 주문 상품 한 줄이 한 행이고, 주문번호와 상품코드가 있으면 됩니다. 주문 시각과 수량이 있으면 더 정확합니다. 엑셀(`orders.xlsx`)과
  엑셀에서 저장한 CSV(CP949)도 그대로 읽습니다. 카페24, 네이버 스마트스토어, 쿠팡, Shopify, Amazon, eBay, Odoo의 열 이름은 알아봅니다.
  모르는 이름이면 어느 열을 못 찾았는지 말하고 멈춥니다. 그때 그 열의 머리글만 `order_id`, `sku`, `qty`, `order_time`으로 바꾸세요.
- **파일을 어떻게 읽었는지만 보기:** `node lab/cli.js check_orders orders.csv`
- **2명일 때 왜 늦고, 무엇이 도움이 되나:** `node lab/cli.js why orders.csv --pickers 2 --deadline 16:00`
- **창고를 바꾸면 덜 걷나:** `node lab/cli.js rooms orders.csv --now "aisles=8 length=12 shelves=5" --then aisles=9`

</details>

<!-- 패키지를 npm에 올리면(아직 정하지 않음) 덧붙이세요.
```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```
-->

## 창고 안을 걸어 보기

답은 공식이 아니라 시뮬레이터에서 나옵니다. 열면 하루가 이미 돌아가고 있습니다. 피커 한 명을 따라가거나, 위에서
내려다보거나, 하루를 빨리 감아 보세요. 공개 데이터셋에 있는 신발 창고로, 선반 배치와 상품과 주문이 실제 기록입니다.

<!-- 영상: CI 작업 film-3d(docs/img/film/3d-picker.*). -->
<picture>
  <img src="docs/img/film/3d-picker.webp" alt="신발 창고에서 카트를 끄는 피커를 따라가며, 선반에서 상자를 꺼내는 모습" width="100%">
</picture>

조작법과 3분 영상: [시작하기](docs/start-ko.md) · [현장 동작](docs/field-ko.md) · [docs/simulator.md](docs/simulator.md)

## 얼마나 믿어도 되나

나중에 아시는 것보다 먼저 말씀드리는 편이 낫습니다.

- **그린 창고이지, 우리 건물 그대로는 아닙니다.** 통로와 선반, 들고 다니는 것은 알려 주신 대로지만 벽과 문, 재고와 보충은
  들어 있지 않습니다. 인원끼리 비교하는 데 쓰고, 시각은 예측이 아니라 가늠으로 읽어 주세요.
- **혼잡은 내가 그린 창고에서는 가장 좋은 경우, 신발 창고에서는 가장 나쁜 경우입니다.** 그린 창고에서는 사람끼리 자유롭게
  비켜 지나가고, 누구도 누구를 기다리지 않습니다. 통로에 사람 한 명이나 카트 한 대만 들어갈 수 있다면 답이 실제보다 좋게
  나온 것이니, 사람이 더 필요할 수 있습니다. 예시의 신발 창고에서는 카트 두 대가 서로 비켜 가지 못하고, 사람끼리 마주칠
  때 잃는 시간도 실제 기록(아래)보다 큽니다. 거기서는 좁은 통로의 가장 나쁜 경우로 읽어 주세요.
- **작업 속도는 알려 주시면 그 속도로 셉니다.** 한 사람이 한 시간에 주문 몇 줄을 집는지 넣으면 그 빠르기로 하루를 돌립니다.
  넣지 않으면 실제 창고의 속도를 씁니다. 선반 피킹은 한 시간에 50~100줄이 보통이고, 여기 피커는 토트를 들면 약 72줄,
  카트를 끌면 약 117줄을 집습니다. [측정 자료](docs/data/pick-rates.md)
- **실제 피킹 200만 건과 맞춰 봤습니다.** 만들 때 한 번도 쓰지 않은 다른 창고의 기록입니다(129일, 하루 피커 80명쯤). 한
  사람의 속도는 맞고, 같은 통로에 동료가 있을 때 잃는 시간은 그곳이 피킹 한 번에 2초, 여기가 7초였습니다.
  [어떻게 확인했나](docs/data/model-check.md)
- **상품 크기에 따라 답이 절반이 되기도 합니다.** 어느 [선물 가게](docs/data/public-datasets.md)의 하루는 신발 상자 하나에 상품이 1개 들어가면 피커 6명,
  4개 들어가면 3명이었습니다. `--perShoeBox`로 알려 주세요. [무엇이 답을 바꾸나](docs/design/people-review.md)
- **파일을 잘못 읽을 수 있습니다.** 처음 보는 파일 57개 가운데 27개는 바로 맞게 읽고, 21개는 맞는 질문을 되묻고, 6개는
  거절하고, 3개는 아무 말 없이 잘못 읽었습니다(지금은 고쳤습니다). 답 첫 줄에 어느 열을 읽었는지 나오니 꼭 확인하세요.

알려 주지 않은 값은 모두 답 옆에 적어 둡니다. 알려진 한계 전체: [docs/product.md](docs/product.md#known-gaps-in-the-model)

## 개발자를 위한 안내

```python
import sys; sys.path.insert(0, "lab/python")    # 저장소 폴더에서 실행; 표준 라이브러리만 사용
from warehouse_lab import Lab
print(Lab().people("orders.csv", deadline="16:00")["text"])
```

```bash
claude mcp add warehouse-lab -- node lab/cli.js mcp    # AI 에이전트에게 같은 도구 21개를
```

- **엔진 하나**를 화면, 명령줄, Python, MCP가 함께 씁니다. 실행할 때 필요한 외부 패키지가 없는 자바스크립트입니다. [구조](docs/architecture.md)
- **같은 파일이면 같은 답**이 어느 컴퓨터에서나 나옵니다. 바이트까지 같아야 하는 기준 실행 11개로 지킵니다. [검증](docs/testing.md)
- **규칙을 바꿔 보세요.** 배차 규칙을 직접 짜서 같은 운으로 비교할 수 있습니다. [lab/README.md](lab/README.md) · [한국어 레시피](lab/recipes/ko.md)

처음이라면 [CONTRIBUTING.md](CONTRIBUTING.md)부터 보세요. 보안 문제는 [SECURITY.md](SECURITY.md)로 알려 주세요.

## 라이선스와 데이터

코드는 [MIT](LICENSE)입니다. `data/`의 창고와 예시 하루는 Furlan de Assis, R. (2024), *Order Picking Dataset from a
Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data, https://doi.org/10.17632/pf2w725pw3.1 에서
가져와 변환하고 줄인 것으로, 라이선스는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)입니다. 재고 수량은
합성한 값입니다. 함께 배포하는 외부 구성요소와 이 프로젝트의 출발점은 [NOTICE.md](NOTICE.md)에 있습니다.

<!-- 위의 숫자는 모두 node scripts/readme_numbers.js 가 만드는 명령과 함께 보여 줍니다(--run 이면 차고도 돌림).
     그림: docs/img/readme/{answer,why}-*.webp 는 CI 아티팩트 ask-page-screenshots 에서 잘라낸 것.
     GitHub에서 보이는 모습 확인: npm run test:readme:screen(CI 아티팩트 readme-screenshots). -->
