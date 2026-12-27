# warehouse-whatif

[English](README.md) · **한국어**

**내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여줍니다.**

손으로 피킹하는 작은 물류센터나 중간 규모 창고를 운영하면서, 오늘 몇 명이 필요한지를 엑셀로 가늠하는 분을 위한
도구입니다. 쇼핑몰이나 WMS에서 내려받은 주문 파일(CSV, 엑셀)을 넣으면 피커가 몇 명 필요한지, 주문이 왜 늦어지는지
알려 줍니다. 파일은 내 컴퓨터 밖으로 나가지 않습니다. 계산은 브라우저나 Node 안에서 끝나고 어디에도 올리지 않습니다.

<!-- 그림: CI(Warehouse checks 워크플로)의 ask-page-screenshots 아티팩트(gh run download <id> -n ask-page-screenshots)에서
     example-ko-1440-light.png를 Pillow로 (120, 0, 1310, 645) 영역만 잘라 PNG로 저장. -->
<img src="docs/img/ask/answer-ko.png" alt="답 화면: 하루치 주문에 피커가 몇 명 필요한지, 피커 1명부터 8명까지 점 하나씩, 옆에는 가정한 것" width="100%">

<sub>내장 예시는 실제 신발 창고의 하루(2023년 1월 12일, 주문 208건)입니다. 답은 <b>피커 3명이면 충분하고, 마지막 주문은 12:20에 포장되며(세 번 돌려 12:13~12:29), 네 번째 피커를 더 두어도 7분 앞당겨질 뿐</b>입니다(<code>src/ask/answers/example.json</code>).</sub>

<!-- 영상: 답 화면과 사이트가 병합된 뒤 CI 아티팩트 ask-film(npm run test:ask:film)의 ask-ko.gif를 docs/img/ask/film-ko.gif로
     그림 아래에 두고, film.json의 "readme" 문장("Shortened: ...")을 한국어로 옮겨 그 아래에 적는다. -->

## 내 파일로 해 보기

[Git](https://git-scm.com/downloads)과 [Node.js](https://nodejs.org/) 20 이상이 필요합니다. 터미널을 열고 아래를
입력합니다. 윈도우에서는 시작 메뉴에서 `cmd`를 입력해 명령 프롬프트를 엽니다.

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
```

내려받은 주문 파일을 새로 생긴 `3d-WMS-simulator` 폴더(터미널이 처음 열린 폴더 안)에 `orders.csv`라는 이름으로
복사합니다. 엑셀 파일이면 `orders.xlsx`로 두고 명령에도 그 이름을 씁니다. 그다음:

```bash
node lab/cli.js people orders.csv
```

따로 설치할 것은 없습니다. 파일이 없으면 어느 폴더에서 찾았는지 알려 줍니다. 같은 날을 피커 1명부터 8명까지 최대 세
번씩 돌려 보고, 1분 안팎이면 답과 표, 그리고 가정한 내용을 모두 보여 줍니다. **답은 아직 영어로만 나옵니다.** 한국어
답은 준비 중입니다.

아래 첫 줄은 상품이 손에 쥘 만큼 작을 때 16:00까지 모든 주문을 포장하는 가장 작은 인원을, 둘째 줄은 피커 2명일 때
주문이 늦는 까닭과 도움이 될 변화를 묻습니다.

```bash
node lab/cli.js people orders.csv --deadline 16:00 --itemSize hand
node lab/cli.js why orders.csv --pickers 2 --deadline 16:00
```

**파일에 필요한 것:** 주문 상품 한 줄이 한 행이고, 주문번호와 상품코드가 있으면 됩니다. 주문 시각과 수량이 있으면 더
정확합니다. 카페24, 네이버 스마트스토어, 쿠팡, Shopify, Amazon, eBay, Odoo 내보내기의 열 이름은 알아봅니다
(`lab/lib/orders.js`). 엑셀에서 저장한 CSV(CP949)도 그대로 읽습니다. 모르는 열 이름이면 어느 열을 못 찾았는지 말하고
멈춥니다. 그때는 그 열들의 머리글만 `order_id`, `sku`, `qty`, `order_time`으로 바꾸고 나머지 열은 그대로 두세요.
[예시 파일](src/ask/examples/footwear-2023-01-12.csv)이 그 모양입니다.
`node lab/cli.js check_orders orders.csv`는 시뮬레이션 없이 파일을 어떻게 읽었는지만 보여 줍니다.

**브라우저에서 보기.** 한 번 설치하고 빌드해야 합니다.

```bash
npm ci
npm run build
npm start
```

<http://localhost:3001/ask/?lang=ko>를 열고 파일을 끌어다 놓습니다. 화면 글자는 한국어지만, 내 파일에 대한 답은 여기서도
아직 영어입니다. 끌어다 놓은 파일이 명령과 같은 답을 내는지는 CI가 Chrome에서 확인합니다. 3D 창고는
<http://localhost:3001/>에 있습니다.

<!-- 첫 릴리스(패키지 게시, 페이지 배포) 뒤에 이 블록의 주석을 풀고 실제 주소를 넣으세요.
## 내려받지 않고 쓰기

Node 20 이상만 있으면 됩니다. 첫 줄은 내 파일의 답을, 둘째 줄은 답 화면과 3D 창고를 http://localhost:3001 에 엽니다.

```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```

설치 없이 페이지를 열 수도 있습니다: https://<owner>.github.io/<repository>/ask/
-->

## 답이 말하는 것과 말하지 않는 것

- **실제 피킹 기록과 맞춰 봤고, 혼잡에서는 어긋납니다.** 다른 창고의 실제 피킹 200만 건(warehouse-science.com 데이터)과
  비교하면 한 사람의 작업 속도는 맞습니다. 그런데 같은 통로에 동료가 있을 때 이 모델은 피킹 한 번에 7초를 잃고, 실제로는
  2초였습니다. 혼잡 손실은 좁은 통로에서의 최악의 경우로 읽어 주세요. [모델 검증](docs/data/model-check.md)
- **아직 내 창고가 아닙니다.** 주문은 공개 데이터셋의 신발 창고에서 돌아갑니다. 큰 통로 셋, 카트 두 대가 비켜 갈 수 없는
  1.47 m 통로, 가운데 포장대, 피커 1~8명, 포장 작업자 4명입니다. 내 상품은 주문이 많은 순서대로 그 창고 상품의 자리에
  놓입니다. 인원별 차이를 비교하는 데 쓰고, 시각 자체를 예측으로 믿지는 마세요. [알려진 한계](docs/product.md#known-gaps-in-the-model)
- **주지 않은 값은 가정하고, 그 가정을 답 옆에 적습니다.** 주문한 상품은 모두 선반에 있다고 보고, `--itemSize`를 주지
  않으면 상품 하나가 신발 상자 하나만큼 자리를 차지한다고 봅니다. 이 자리가 답을 가장 크게 바꿉니다. 같은 날이라도 신발
  상자 한 칸에 1개, 2개, 4개가 들어가면 피커 5명, 3명, 2명이 나왔습니다. [피커 답 검토](docs/design/people-review.md)
- **파일을 잘못 읽을 수도 있습니다.** 실제 쇼핑몰·창고 프로그램의 열 이름에 저희가 지어낸 행을 붙인, 처음 보는 파일
  51개로 시험했습니다. 29개는 바로 바르게 읽었고, 12개는 맞는 질문을 되물었고, 8개는 거절했고, 2개는 아무 말 없이 잘못 읽었습니다. 답 첫 줄에 어느 열을 무엇으로 읽었는지 나오니
  꼭 확인하세요.
  [알려진 한계](docs/product.md#known-gaps-in-the-model)

아직 없는 것([제품 목표](docs/product.md)): 내 창고와 선반을 옮긴 창고를 나란히 비교하기([설계](docs/design/two-rooms.md)),
주문이 밀리기 시작한 순간을 여는 3D 화면.

## 개발자를 위한 안내

<img src="docs/img/intro/topview-routes.jpg" alt="3D 창고 탑뷰: 피커마다 다른 색의 경로와 피킹 순번" width="100%">

- **엔진 하나, 들어가는 길 넷:** 답 화면, 도구 20개가 있는 명령줄(`node lab/cli.js --help`), 표준 라이브러리만 쓰는
  Python 모듈, AI 에이전트용 MCP 서버. [lab/README.md](lab/README.md) · [한국어 레시피](lab/recipes/ko.md)
- **결정론적입니다.** 0.25초 틱과 이름 붙은 난수 스트림을 써서, 같은 파일과 시드면 어느 컴퓨터에서나 같은 답이 나옵니다.
  엔진은 three.js나 화면을 건드리지 않습니다([구조](docs/architecture.md)).
- **테스트:** 기준 실행 11개가 바이트 단위로 같아야 합니다. 빠른 확인은 `npm run check`, 커밋 전 관문은 `npm test`입니다
  ([검증](docs/testing.md)).
- **3D 시뮬레이터:** 조작법, 피커가 기다리고 비켜서는 방식, 원래 목적이던 연구는 [docs/simulator.md](docs/simulator.md)에
  있습니다. 한국어 안내: [시작하기](docs/start-ko.md) · [현장 동작](docs/field-ko.md) · [업무 화면](docs/monitor-ko.md) ·
  [인수인계](docs/handoff.md). 전체 문서: [docs/README.md](docs/README.md)

## 라이선스, 데이터, 참여

코드는 [MIT](LICENSE)입니다. `data/`의 창고와 예시 하루는 Furlan de Assis, R. (2024), *Order Picking Dataset from a
Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data, https://doi.org/10.17632/pf2w725pw3.1 에서
가져와 변환하고 줄인 것으로, 라이선스는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)입니다. 재고 수량은
합성한 값입니다. 함께 배포하는 외부 구성요소와 이 프로젝트의 출발점은 [NOTICE.md](NOTICE.md)에 있습니다.

질문과 수정 제안은 언제든 환영합니다: [CONTRIBUTING.md](CONTRIBUTING.md). 보안 문제는 [SECURITY.md](SECURITY.md)로
알려 주세요.
