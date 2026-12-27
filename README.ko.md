<h1 align="center">3D WMS 시뮬레이터</h1>

<p align="center">
  <a href="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml?query=branch%3Amain"><img src="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml/badge.svg?branch=main" alt="main의 검사 결과" height="20"></a>
  <a href="LICENSE"><img src="docs/img/readme/badge-mit.svg" alt="라이선스: MIT" height="20"></a>
</p>

<p align="center"><b>브라우저 안에서 창고가 돌아갑니다. 실제 하루치 주문을 사람들이 한 걸음씩 집고, 포장하고, 출고하는 모습을 3D로 보고, 우리 주문과 우리 창고를 넣어 볼 수도 있습니다.</b></p>

<h3 align="center"><a href="https://yujinedu.github.io/3d-WMS-simulator/?lang=ko">브라우저에서 바로 열기</a></h3>

<p align="center">
  <a href="#우리-주문과-우리-창고로">우리 주문과 우리 창고</a> ·
  <a href="#할-수-있는-것">할 수 있는 것</a> ·
  <a href="#써-보기">써 보기</a> ·
  <a href="#얼마나-믿어도-되나">얼마나 믿어도 되나</a> ·
  <a href="docs/README.md">문서</a> ·
  <a href="README.md">English</a>
</p>

<!-- 첫 영상: film:3d 프레임을 이어 붙인 것(picker와 hall은 CI 실행 52110718469, 사이트가 처음 여는 포장대 장면은 52108244160): python -I scripts/readme/opening_film.py docs/img/film/3d-opening.webp 800 50 67 30 <picker>/src-picker:66:120:1 <bench>/src-packing:1:45:1 <hall>/src-hall:1:31:3:200 (hall은 초당 5장). 3D 화면의 영상: npm run film:3d(scripts/e2e/film_3d.js, CI 작업 film-3d, 커밋 메시지에 [film:3d]). 카메라와 시각은 docs/simulator.md에. -->
<img src="docs/img/film/3d-opening.webp" alt="시뮬레이터의 세 장면: 카트 옆의 피커가 선반에서 신발 상자를 꺼내고, 포장대의 포장 담당이 상자를 컨베이어에 올리고, 사람들이 일하는 창고 전체를 위에서 본다" width="100%">

## 우리 주문과 우리 창고로

쇼핑몰이나 WMS에서 내려받은 주문 파일을 놓고 창고를 숫자 일곱 개로 그리면, 시뮬레이터가 우리 하루를 돌립니다. 몇 명이
필요한지, 주문이 왜 늦는지, 선반을 옮기면 무엇이 달라지는지 알려 줍니다. 파일은 내 컴퓨터 밖으로 나가지 않습니다.
**[내 주문으로 해 보기](https://yujinedu.github.io/3d-WMS-simulator/ask/?lang=ko)** · [내 창고에서 무엇을 재면 되나](docs/your-warehouse.ko.md)

<!-- 영상: npm run film:room3d(scripts/e2e/film_room3d.js). 방과 숫자는 docs/img/film/room3d.json에 있습니다. -->
<img src="docs/img/film/room3d-ko.webp" alt="우리 창고의 세 장면: 3D에서 뒤따라가는 피커가 선반의 상자를 토트에 담고, 인원 화면에서 통로 수를 3에서 6으로 올리면 그림이 커지고, 같은 창고를 위에서 보면 답이 정한 인원이 일한다" width="100%">

<!-- 영상: npm run film:race, 예시 하루를 엔진이 직접 돌린 결과로 그린 것. 숫자는 docs/img/film/race.json에 있습니다. -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-ko.webp">
  <img src="docs/img/film/race-light-ko.webp" alt="같은 주문 208건을 피커 2명, 3명, 4명이 나란히 처리한다. 2명은 13:41, 3명은 12:22, 4명은 12:18에 끝난다. 피커 3명, 포장 인원 2명이면 충분하다" width="100%">
</picture>

<sub>세 번째 사람은 79분을 줄여 주고, 네 번째는 4분입니다. 신발 창고의 실제 하루, 주문 208건입니다. 세 번 돌린 답은 <em>"피커 3명과 포장 인원 2명이면 충분합니다: 마지막 주문은 12:24에 포장됩니다 (3번 시도에서 12:17~12:32)."</em></sub>

## 할 수 있는 것

### 피커를 따라가기

피커 한 명 한 명이 카트와 피킹 목록, 동선을 가진 사람입니다. 한 사람을 따라 통로를 걸으며 상자가 선반에서 나오는 순간을
그대로 봅니다.

<img src="docs/img/film/3d-picker.webp" alt="카트를 미는 피커를 따라 신발 선반 사이 통로를 걷는다. 피커가 멈춰 선반에서 상자를 꺼내고 토트 쪽으로 돈다" width="100%">

<table>
  <tr>
    <td width="50%" valign="top"><b>통로 하나에 카트 둘</b><br>통로 폭은 1.47 m. 한 사람이 나올 때까지 다른 사람은 통로 끝에서 기다립니다.<br><img src="docs/img/film/3d-wait.webp" alt="한 피커가 통로 끝에서 기다리는 동안 다른 피커가 카트를 밀고 통로에서 나와 돌아 나간다. 그다음 기다리던 피커가 들어간다" width="100%"></td>
    <td width="50%" valign="top"><b>리치 트럭의 보충</b><br>리치 트럭 두 대가 선반에 케이스를 채우고, 사람은 길을 비켜 줍니다.<br><img src="docs/img/film/3d-lift.webp" alt="통로 안의 리치 트럭이 케이스를 선반 높이까지 올려놓고 포크를 다시 내린다" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>관리자 사무실</b><br>벽의 WMS 현황판은 실제가 아니라 시스템이 아는 숫자를 보여 줍니다.<br><img src="docs/img/readme/office-ko.webp" alt="3D로 본 관리자 사무실: 모니터가 놓인 책상과, 출고 지시·작업 중·포장 완료·부족 주문을 보여 주는 벽 현황판" width="100%"></td>
    <td width="50%" valign="top"><b>두 실행 비교</b><br>피커 한 명 더처럼 한 가지만 바꾸고 두 하루를 나란히 봅니다.<br><img src="docs/img/readme/compare-ko.webp" alt="두 실행의 비교, 피커 6명과 7명: 양쪽의 피킹 수, 부족 피킹, 포장·출고 주문 수, 피커 대기 시간과 그 차이" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>한 상자씩 피킹</b><br>상자는 PDA로 라벨을 스캔해야 집은 것으로 셉니다. 선반에 무엇이 있는지 WMS가 틀릴 수도 있습니다.<br><img src="docs/img/film/3d-pda.webp" alt="가까이에서 본 피킹: 피커가 선반 앞에서 신발 상자를 하나씩 꺼내 카트의 토트에 넣는다" width="100%"></td>
    <td width="50%" valign="top"><b>포장과 출고</b><br>포장대에서 일하는 포장 담당과, 상자를 상차 준비 구역으로 옮기는 컨베이어.<br><img src="docs/img/film/3d-packing.webp" alt="줄지어 선 포장대에서 포장 담당들이 일하고, 뒤쪽 컨베이어를 따라 상자가 상차 준비 구역의 케이지와 팔레트 쪽으로 간다" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>평면도</b><br>누가 어디 있고, 누가 누구를 왜 기다리는지 한눈에 봅니다.<br><img src="docs/img/readme/floor-ko.webp" alt="평면도: 회색 줄로 그린 선반, 번호가 붙은 피커 점, 작업자마다 하고 있는 일의 목록" width="100%"></td>
    <td width="50%" valign="top"><b>혼잡 지도</b><br>통로마다 기다리느라 잃은 시간을, 오래 기다린 곳일수록 진하게 칠합니다.<br><img src="docs/img/readme/heat-ko.webp" alt="혼잡 지도: 기다린 시간만큼 색을 칠한 통로와, 통로별 대기 시간 목록" width="100%"></td>
  </tr>
</table>

## 써 보기

**브라우저에서:** <https://yujinedu.github.io/3d-WMS-simulator/?lang=ko>. 설치할 것이 없고, 열면 하루가 이미 돌아가고 있습니다.

**내 컴퓨터에서:** [Git](https://git-scm.com/downloads)과 [Node.js](https://nodejs.org/) 20.9 이상이 있으면 됩니다.

```bash
git clone --depth 1 https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci && npm run build && npm start
```

그다음 <http://localhost:3001/?lang=ko>를 엽니다. 키: <kbd>V</kbd> 사람 따라가기, <kbd>T</kbd> 위에서 보기,
<kbd>F</kbd> 걸어 다니기, <kbd>M</kbd> 혼잡 지도. 자세한 것은 [docs/simulator.md](docs/simulator.md)에 있습니다.

**브라우저 없이** 명령줄로 주문을 돌려 볼 수도 있습니다(`npm ci`는 필요 없음):
`node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv --lang ko`. 파일 자리에 내 파일을 넣으면 됩니다.

## 얼마나 믿어도 되나

- **창고는 실제 창고입니다.** 공개된 신발 창고 데이터의 선반, 상품, 주문을 그대로 씁니다. 재고 수량만 지어낸 값입니다.
- **실제 피킹 200만 건과 맞춰 봤습니다.** 만들 때 한 번도 쓰지 않은 다른 창고의 기록입니다. 한 사람의 작업 속도는 비슷했지만,
  통로에서 동료와 마주칠 때 잃는 시간은 그 창고보다 2~3배 크게 나옵니다. 기다리는 시간은 서로 비켜 가지 못하는 좁은 통로에서의
  최악의 경우로 읽어 주세요. [어떻게 확인했나](docs/data/model-check.md)
- **내가 그린 창고는 실제 건물보다 단순합니다.** 기둥, 안쪽 벽, 문, 보충이 없고 사람끼리 자유롭게 비켜 갑니다. 인원끼리 비교하는 데
  쓰고, 시각은 가늠으로 읽어 주세요.

알려진 한계 전체: [docs/product.md](docs/product.md#known-gaps-in-the-model)

## 개발자를 위한 안내

- **결정론적인 엔진 하나**가 3D 화면, 명령줄, Python, MCP(AI 에이전트용 도구 21개) 뒤에서 함께 돕니다. 0.25초 단위로
  움직이고 난수 흐름에 이름을 붙여, 어느 컴퓨터에서나 같은 실행이 나옵니다. [구조](docs/architecture.md) · [검사](docs/testing.md)
- **규칙을 직접 바꿔 보기:** 작업 배정 규칙을 써서 같은 운 아래에서 우리 규칙과 비교할 수 있습니다. [lab/README.md](lab/README.md) · [한국어 레시피](lab/recipes/ko.md)

처음이라면 [CONTRIBUTING.md](CONTRIBUTING.md)부터 보세요. 보안 문제는 [SECURITY.md](SECURITY.md)로 알려 주세요.

## 라이선스와 데이터

코드는 [MIT](LICENSE)입니다. `data/`의 창고와 예시 하루는 Furlan de Assis, R. (2024), *Order Picking Dataset from a
Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data, https://doi.org/10.17632/pf2w725pw3.1 에서
가져와 변환하고 줄인 것으로, 라이선스는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)이고 재고 수량은 지어낸
값입니다. 함께 싣는 다른 사람의 부분: [NOTICE.md](NOTICE.md)

<!-- 위의 모든 숫자와 그 숫자를 다시 만드는 명령: node scripts/readme_numbers.js.
     정지 화면 docs/img/readme/{floor,heat,office}-*.webp: CI 작업 readme-stills(scripts/e2e/readme_stills.js). compare-*: CI 아티팩트 appearance(words/*-compare-result.png).
     필름 3d-{packing,wait,lift,pda}.webp: CI 실행 52110718469(film-3d, src-*/*.jpg)의 프레임을 2 MB 아래로 다시 인코딩. 600 px, packing은 두 프레임에 하나(초당 7.5장). film:3d가 직접 만든 packing WebP는 한도를 넘는다.
     GitHub이 보여 주는 대로 이 페이지를 검사: npm run test:readme:screen(CI 아티팩트 readme-screenshots). -->
