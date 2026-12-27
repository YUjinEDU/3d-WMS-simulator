<h1 align="center">warehouse-whatif</h1>

<p align="center"><b>내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여줍니다.</b></p>

<p align="center">
  <a href="#내-주문으로-해-보기">해 보기</a> ·
  <a href="#창고-안을-걸어-보기">3D 창고</a> ·
  <a href="#얼마나-믿어도-되나">얼마나 믿어도 되나</a> ·
  <a href="docs/README.md">문서</a> ·
  <a href="README.md">English</a>
</p>

<!-- Film: npm run film:race, drawn from the engine's own runs of the example day; its numbers are in docs/img/film/race.json. -->
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/img/film/race-dark-ko.png">
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/img/film/race-phone-dark-ko.webp">
  <source media="(max-width: 600px)" srcset="docs/img/film/race-phone-light-ko.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-ko.webp">
  <img src="docs/img/film/race-light-ko.webp" alt="같은 주문 208건을 피커 2명, 3명, 4명이 나란히 처리한다. 2명은 13:41, 3명은 12:22, 4명은 12:18에 끝난다. 피커 3명, 포장 인원 2명이면 충분하다" width="100%">
</picture>

### 세 번째 사람은 79분을 줄여 줍니다. 네 번째는 4분입니다.

실제 신발 창고의 하루, 주문 208건을 사람 한 명 한 명까지 움직여 본 결과입니다. **우리 창고**에서는 몇 번째 사람까지
뽑을 만할까요? 하루치 주문을 넣으면 1~2분 만에, 내 컴퓨터 안에서 알려 줍니다.

<sub>영상은 세 번 돌린 것 중 한 번입니다. 세 번의 평균으로는 피커 3명과 포장 인원 2명이 12:24(12:17~12:32)에 끝내고, 네 번째 피커는 5분을 줄입니다. <a href="src/ask/answers/example.json">전체 답</a></sub>

## 파일을 놓으면 답이 나옵니다

<!-- 영상: CI 아티팩트 "ask-film"(npm run test:ask:film). 화면이 바뀌면 다시 찍습니다. -->
<img src="docs/img/readme/ask-ko.gif" alt="주문 파일을 화면에 놓으면 인원별 결과가 차례로 나타나고, 피커와 포장 인원이 몇 명이면 충분한지 답이 나온다" width="100%">

<sub>이 화면이 처음 보는 날의 주문입니다. 시간을 줄여 보여 드립니다. 실제로는 37초 걸렸고 영상에서는 6초입니다.</sub>

쇼핑몰이나 WMS에서 내려받은 CSV, 엑셀 파일이면 됩니다. **파일은 내 컴퓨터 밖으로 나가지 않습니다.** 계산이 브라우저 탭
안에서 모두 끝나기 때문에 서버도, 회원 가입도 없습니다.

## 엑셀로는 안 보이는 것

<img src="docs/img/readme/wait.webp" alt="카트를 끄는 피커 두 명이 같은 통로에 들어가려 하고, 뒤에 온 사람은 앞사람이 나올 때까지 밖에서 기다린다" width="100%">

엑셀은 거리와 시간을 더할 수 있습니다. 하지만 좁은 통로에 두 사람이 동시에 들어가려는 순간, 11:30에 한꺼번에 들어오는
주문 49건, 하필 그 직전에 쉬러 간 사람은 보지 못합니다. 여기서는 피커 한 명 한 명이 걷고, 기다리고, 집고, 포장대까지
가져오는 과정을 하루 내내 따라갑니다.

| 이렇게 물으면 | 예시 하루에 대한 답 | |
|---|---|---|
| **몇 명이 필요한가?** | *피커 3명과 포장 인원 2명이면 충분합니다. 마지막 주문은 12:24에 포장됩니다.* | 됩니다 |
| **주문이 왜 늦나?** | *2명이면 늦는 주문은 시간의 91 %를 피커를 기다리는 데 씁니다. 3명이면 늦던 주문 191건 중 185건이 제때 나갑니다.* | 됩니다 |
| **선반을 옮기면?** | 지금 창고와 바꾼 창고를 내 주문으로 나란히 비교합니다. | [만드는 중](docs/design/two-rooms.md) |

## 내 주문으로 해 보기

[Git](https://git-scm.com/downloads)과 [Node.js](https://nodejs.org/) 20 이상이 필요합니다. 윈도우에서는 시작을 누르고
`cmd`를 입력해 명령 프롬프트를 엽니다.

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
node lab/cli.js people orders.csv
```

`orders.csv`는 내려받은 주문 파일입니다. 새로 생긴 폴더에 복사해 두세요. 당장 쓸 파일이 없으면
[예시 하루](src/ask/examples/footwear-2023-01-12.csv)로 해 볼 수 있습니다:
`node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv`. 이 명령은 따로 설치할 것이 없습니다.

**브라우저에서** 영상 속 화면과 3D 창고를 보려면:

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
- **신발 상자 하나에 6개쯤 들어가는 상품을 16:00까지 모두 포장하려면:** `node lab/cli.js people orders.csv --deadline 16:00 --perShoeBox 6`
- **2명일 때 왜 늦고, 무엇이 도움이 되나:** `node lab/cli.js why orders.csv --pickers 2 --deadline 16:00`

</details>

<!-- 페이지를 공개하고 패키지를 npm에 올리면 이 블록의 주석을 풀고, 실제 주소를 넣고, 이 절 맨 위로 옮기세요.
**설치 없이:** https://<owner>.github.io/<repository>/ 를 열고 파일을 놓으세요. Node 20 이상이 있으면 이렇게도 됩니다.

```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```
-->

## 창고 안을 걸어 보기

답은 공식이 아니라 이 시뮬레이터에서 나옵니다. 열어서 피커 한 명을 따라가거나, 위에서 내려다보거나, 하루를 빨리 감아
보세요. 공개 데이터셋에 있는 신발 창고로, 선반 배치와 상품과 주문이 실제 기록입니다.

<!-- 그림: CI 아티팩트 "appearance"(words/en-1440-scene.png)에서 3D 화면만 잘라냄. -->
<img src="docs/img/readme/hall.jpg" alt="지붕을 걷어 낸 신발 창고: 선반, 포장대, 팔레트, 출고 도어와 야드" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/corner.webp" alt="카트를 끌고 통로로 들어가는 피커를 뒤에서 따라가는 화면" width="100%"></td>
    <td width="50%"><img src="docs/img/readme/packing.webp" alt="작업자와 카트가 모인 포장대" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>피커 따라가기:</b> 모퉁이를 돌아 통로로</td>
    <td align="center"><b>포장대:</b> 한꺼번에 돌아오면 밀립니다</td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/scan.webp" alt="선반에서 상자를 꺼내 스캔하고 카트에 싣는 피커" width="100%"></td>
    <td><img src="docs/img/readme/dock.webp" alt="지게차와 출고 도어" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>집고, 찍고, 담기:</b> 피킹 한 번 한 번을 그대로</td>
    <td align="center"><b>지게차와 도크:</b> 포장된 상자가 나가는 곳</td>
  </tr>
</table>

조작법과 3분 영상: [시작하기](docs/start-ko.md) · [현장 동작](docs/field-ko.md) · [docs/simulator.md](docs/simulator.md)

## 얼마나 믿어도 되나

나중에 아시는 것보다 먼저 말씀드리는 편이 낫습니다.

- **아직 내 창고가 아닙니다.** 주문은 위의 신발 창고에서 돌아갑니다. 통로 폭 1.47 m, 피커와 포장 인원은 각각 1~8명입니다.
  인원별 차이를 비교하는 데 쓰고, 시각 자체를 예측으로 믿지는 마세요.
- **실제 피킹 200만 건과 맞춰 봤습니다.** 한 사람의 작업 속도는 맞습니다. 같은 통로에 동료가 있을 때는 여기서 7초를 잃는데
  실제로는 2초였습니다. 혼잡은 좁은 통로에서의 최악의 경우로 읽어 주세요. [어떻게 확인했나](docs/data/model-check.md)
- **상품 크기에 따라 답이 절반이 되기도 합니다.** 어느 [선물 가게](docs/data/public-datasets.md)의 하루는 신발 상자 하나에 상품이 1개 들어가면 피커 6명,
  4개 들어가면 3명이었습니다. `--perShoeBox`로 알려 주세요. [무엇이 답을 바꾸나](docs/design/people-review.md)
- **파일을 잘못 읽을 수 있습니다.** 실제 프로그램의 열 이름에 저희가 지어낸 행을 붙인 처음 보는 파일 57개 가운데 27개는 바로 맞게 읽고,
  21개는 맞는 질문을 되묻고, 6개는 거절하고, 3개는 아무 말 없이 잘못 읽었습니다(지금은 고쳤습니다). 답 첫 줄에 어느 열을 읽었는지 나오니 꼭 확인하세요.

알려 주지 않은 값은 모두 답 옆에 적어 둡니다. 알려진 한계 전체: [docs/product.md](docs/product.md#known-gaps-in-the-model)

## 개발자를 위한 안내

```python
from warehouse_lab import Lab            # lab/python/warehouse_lab.py, 표준 라이브러리만 사용
print(Lab().people("orders.csv", deadline="16:00")["text"])
```

```bash
claude mcp add warehouse-lab -- node lab/cli.js mcp    # AI 에이전트에게 같은 도구 20개를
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
