<div align="center">

# 3D WMS Simulator

[English (README.md)](README.md) · **한국어**

**결정론적 헤드리스 엔진과 PBR 3D 현장을 하나로 결합한 물류센터 운영·연구용 시뮬레이터**

[![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![three.js](https://img.shields.io/badge/three.js-r124-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Research Lab](https://img.shields.io/badge/lab-CLI%20%C2%B7%20Python%20%C2%B7%20MCP-0f766e)](lab/README.md)
[![Code licence](https://img.shields.io/badge/code-MIT-blue)](#라이선스)
[![Data licence](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey)](#데이터셋-및-출처)
[![Tests](https://img.shields.io/badge/tests-npm%20test-brightgreen)](docs/testing.md)

[빠른 시작](#빠른-시작) · [라이브 미리보기](#라이브-미리보기) · [3D 화면 쇼케이스](#3d-화면-쇼케이스) · [피커 이동·회피](#피커-이동과-충돌-회피) · [로컬 연구 도구](#로컬-연구-도구-cli--python--mcp) · [문서 허브](docs/README.md)

<br>

<img src="docs/img/intro/overview.jpg" alt="3D WMS 시뮬레이터 전경: CAD 기반 선택형 팔레트 랙, I/O 피킹장, 포장대, 입출고 도크" width="100%">

</div>

---

## 왜 3D WMS Simulator인가?

대부분의 물류 시뮬레이터는 2D 격자 위의 점으로 단순화하거나, 재현이 불가능한 폐쇄형 3D 엔진 뒤에 물리를 숨깁니다. **3D WMS Simulator**는 **브라우저와 Node에서 완전히 동일하게 동작하는 순수 JS 결정론적 엔진**과 **CAD 치수로 보정된 PBR 3D 창고**를 결합해, 신발 한 켤레의 동선부터 통로 병목·WMS 전산 불일치까지 `0.25초` 틱 단위로 정밀하게 관찰하고 실험할 수 있습니다.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>1. 브라우저 · 헤드리스 동일 엔진 &amp; 100% 재현</b><br>
      3D 화면과 Node 대량 실험이 정확히 같은 코어를 실행합니다. 같은 시드면 바이트 단위로 동일한 결과를 내며, 커밋마다 11개 Golden 기준으로 회귀를 검증합니다.
    </td>
    <td width="50%" valign="top">
      <b>2. 입고부터 트럭 출발까지 1켤레 단위 추적</b><br>
      개별 상품이 <code>랙 → PDA 바코드 스캔 → 토트 → 인계 선반 → 포장 상자 → 출고장 → 트럭</code> 전 과정에서 식별자를 유지하며, 실물 재고와 WMS 전산 기록을 엄격히 분리합니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>3. 23관절 정밀 작업자 · 사람/카트 회전 중심 분리</b><br>
      코너에서 카트가 자체 바퀴축을 중심으로 조향되고, 양손은 2링크 IK로 손잡이와 상자를 잡으며, 해석적 바닥 접지 계산으로 보행·쪼그리기 중 신발이 지면을 관통하지 않습니다.
    </td>
    <td width="50%" valign="top">
      <b>4. 1.47 m 양방향 좁은 통로 교통 · 자율 이동</b><br>
      도착순 통로 진입, 지게차 양보·대피, 교착 감지·해소를 기본 제공하며, 선택형 자율 이동(2차선 교행, 추월, 곡선 코너링, 작업자별 성향)을 매 틱 충돌 검사로 검증합니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>5. 현장 관제 · 역할별 화면 · 3D 운영실</b><br>
      실시간 2D 평면도, 대기 사슬 분석, 혼잡 히트맵, 피커별 PDA 단말기 창, 3D 관리자 사무실(<kbd>5</kbd>), 8종 장애 시나리오, 실행 기록 저장 및 A/B 비교를 브라우저에서 바로 수행합니다.
    </td>
    <td width="50%" valign="top">
      <b>6. 클라우드 없는 로컬 연구 도구 (CLI · Python · MCP)</b><br>
      <code>lab/</code> 패키지에서 17개 연구 기능을 로컬로 제공합니다. 내 주문 CSV 검증·실행, 사용자 경로 정책 벤치마크, 외부 WMS 연동, AI 에이전트(MCP) 제어를 지원합니다.
    </td>
  </tr>
</table>

> [!NOTE]
> **데이터 출처 안내.** 피킹 라인·웨이브·주문·로케이션·랙 배치는 **공개 신발 물류센터 데이터셋**(CC BY 4.0)을 사용합니다. 재고 수량은 데이터에 없어 합성 모델(신발 상자 1켤레, 케이스 6켤레)을 적용했으며, 포장장·바닥 구역·장비 소품은 설명용으로 추가된 구성입니다. 자세한 구분은 [`scripts/e2e/REPORT.md`](scripts/e2e/REPORT.md)를 참고하세요.

---

## 라이브 미리보기

<div align="center">
  <a href="docs/img/intro/demo.mp4">
    <img src="docs/img/intro/demo-teaser.gif" alt="탑뷰 다중 피커 경로에서 피커 추적 카메라로 전환되는 실시간 미리보기 GIF" width="92%">
  </a>
  <br>
  <sub>실제 실행 캡처: 탑뷰(<kbd>T</kbd>) 다중 피커 경로 추적 → 피커 추적 카메라(<kbd>V</kbd>) 전환. <a href="docs/img/intro/demo.mp4"><b>전체 3분 영상 (MP4, 720p)</b></a></sub>
</div>

---

## 3D 화면 쇼케이스

### 창고 환경 · PBR 랙 · 운영 플로어

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/floor.jpg" alt="포장대, I/O 피킹장, PBR 금속 랙과 지게차가 함께 보이는 현장 바닥 시점"></td>
    <td width="50%"><img src="docs/img/intro/picker-follow.jpg" alt="23관절 피커가 양손 IK로 트롤리 손잡이를 잡고 통로를 이동하는 추적 카메라 시점"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>운영 플로어:</b> 포장대, I/O 스테이션, 금속 질감 PBR 랙 및 광택 콘크리트 반사</sub></td>
    <td align="center"><sub><b>피커 추적 (<kbd>V</kbd>):</b> 23관절 작업자, 양팔 손잡이 IK, 분리된 카트 회전 중심</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/intro/aisle-inspect.jpg" alt="분체도장 강철 기둥, 베이스플레이트, 와이어 데크와 하이베이 조명이 보이는 1.47m 통로"></td>
    <td width="50%"><img src="docs/img/intro/topview-routes.jpg" alt="피커별 색상 경로와 순번이 표시된 직교 탑뷰 화면"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>1.47 m 피킹 통로:</b> 금속 랙·강철 베이스플레이트·가로 타이바·천장 하이베이 조명</sub></td>
    <td align="center"><sub><b>직교 탑뷰 (<kbd>T</kbd>):</b> 피커별 경로·피킹 순번 및 실시간 정체 관찰</sub></td>
  </tr>
</table>

### 23관절 피킹 · 산업용 RF PDA 빨간 레이저 스캔 · 지면 접지

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/pda-pick-scan.gif" alt="23관절 피커가 선반에서 상자를 꺼내 산업용 PDA의 빨간 레이저 빔으로 EAN-13 바코드를 스캔하고 토트에 적재하는 애니메이션"></td>
    <td width="50%"><img src="docs/img/intro/picker-pda.jpg" alt="권총형 그립, 백라이트 LCD 화면, 물리 키패드, 삼각형 빨간 레이저 팬을 쏘는 산업용 RF PDA 클로즈업"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>피킹 → 레이저 스캔 → 토트 적재:</b> 23관절 양팔 IK 전 과정 (<a href="docs/handling-ko.md">동작 검토 안내</a>)</sub></td>
    <td align="center"><sub><b>산업용 RF PDA &amp; 레이저 팬:</b> 백라이트 WMS 화면, 물리 키패드, 노란 트리거, 삼각형 빨간 스캔 빔</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/intro/picker-crouch.jpg" alt="1층 낮은 칸 피킹 시 양발 안전화가 바닥에 정확히 평평하게 접지된 모습"></td>
    <td width="50%"><img src="docs/img/intro/corner-pivot.gif" alt="모퉁이 회전 시 카트와 사람이 서로 다른 회전 중심으로 돌며 양손이 손잡이를 따라가는 애니메이션"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>신발 바닥 접지:</b> 1층 깊은 쪼그리기에서도 양발 안전화가 지면과 겹치지 않고 정확히 접지</sub></td>
    <td align="center"><sub><b>코너링 &amp; 회전 중심 분리:</b> 카트는 자체 바퀴축으로 조향되고 사람은 손잡이를 따라 회전</sub></td>
  </tr>
</table>

### 포장 · 출고 · 지게차 보충

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/packing-shipping.gif" alt="포장 작업자들이 검수·박스 포장 후 출고장으로 이송하는 애니메이션"></td>
    <td width="50%"><img src="docs/img/intro/forklift-replenish.gif" alt="지게차 이동, 출고 도크 A-C, 전동 핸드파렛트 및 케이지 운반 애니메이션"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>포장 및 합포장:</b> 단계별 검수·포장·봉함·송장 부착 및 출고장 이송</sub></td>
    <td align="center"><sub><b>지게차 &amp; 출고 도크 A–C:</b> 상단 랙 보충, 전동 파렛트 잭, 케이지 상차</sub></td>
  </tr>
</table>

### 단일 상품 1켤레 전체 추적 & 3D 관리자 사무실

피킹된 모든 신발 1켤레는 개별 상자 번호(`BOX-T-*`), SKU, 담당 피커, 토트, 포장 상자, 출고 도크, 트럭까지 끝까지 추적되며, 주문 상세 화면과 3D 운영실(<kbd>5</kbd>)에서 실물 수량과 WMS 전산 수량을 대조할 수 있습니다.

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/pair-trace-order.jpg" alt="주문 상세에서 개별 상품 1켤레별 피킹·토트·포장·현재 위치·전산 확정 상태를 대조하는 화면"></td>
    <td width="50%"><img src="docs/img/intro/operations-office.jpg" alt="실시간 WMS 현황판이 벽면에 표시되는 3D 출고 운영실 화면"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>개별 상품 전체 추적 (<a href="docs/sim/shipment-trace-ko.md">설계 문서</a>):</b> 랙 → PDA → 토트 → 선반 → 상자 → 출고장 → 트럭</sub></td>
    <td align="center"><sub><b>3D 출고 운영실 (<kbd>5</kbd>):</b> 관리자 권한 기준 실시간 WMS 전산 현황판</sub></td>
  </tr>
</table>

---

## 빠른 시작

실행과 테스트에 필요한 파생 데이터(`data/`)가 모두 포함되어 있어 클론 후 바로 실행할 수 있습니다.

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci

npm run build          # dist/ 번들 빌드
npm start              # http://localhost:3001 실행 (3D 화면은 /3d/)
```

브라우저에서 **http://localhost:3001/3d/**을 열고 배치 전략(`RANDOM`, `DEDICATED`, `CLASS-BASED`, `HYBRID`)을 고른 뒤 **재생**을 누르세요.

- **전체 현장 동작 체험**: 상단 **기록 · 실험 → 새 실행 → 현장 동작 선택 → 새 조건으로 초기화** ([상세 안내](docs/field-ko.md))
- **단축키**: <kbd>T</kbd> 탑뷰 · <kbd>V</kbd> 피커 추적 · <kbd>C</kbd> 추적 각도 전환 · <kbd>F</kbd> 도보 시점 · <kbd>M</kbd> 혼잡 히트맵 · <kbd>1</kbd>–<kbd>5</kbd> 주요 시점(5=관리자 사무실) · <kbd>H</kbd> 도움말

---

## 피커 이동과 충돌 회피

### 단계별 회피 · 대기 · 코너링 동작 (`Avoiding and waiting, step by step`)

`scripts/movement_scenes.js`와 실제 창고 엔진(`src/core/sim/movement/`, `TrafficGrid`)에서 실행한 대표 회피·코너링 장면입니다.

| 장면 | 동작 설명 |
|---|---|
| <img src="docs/img/intro/move-aisle.gif" alt="1.47m 좁은 통로에서 두 카트가 만나 한 명이 통로 끝 대기 공간에서 양보하는 장면"> | **좁은 통로(1.47 m) 교행 대기.** 카트 두 대가 스쳐 지나갈 수 없는 통로에서는 후행 피커가 통로 끝 대기 포켓에서 약 8초 기다린 뒤 진입합니다(최소 간격 `0.69 m`). |
| <img src="docs/img/intro/move-lift.gif" alt="지게차가 통로 안 작업자를 감지해 약 3m 앞에서 감속 정지한 뒤 통과하는 장면"> | **지게차와 작업자 양보.** 지게차는 진행 경로의 작업자를 감지해 약 3 m 앞에서 정지합니다(`1.29 m` 간격). 전체 창고에서는 피커가 인접 빈 통로 입구(`refuge`)로 비켜선 뒤 복귀합니다. |
| <img src="docs/img/intro/move-lanes.gif" alt="반대 방향으로 걷는 10명의 작업자가 모두 우측 통행으로 비켜 지나가는 장면"> | **우측 통행 회피.** 마주 오는 10명의 작업자가 25회 교차 모두 우측으로 비켜 지나갑니다(최소 간격 `0.57 m`, 예상 접촉 3.4초 전 선제 조향). |
| <img src="docs/img/intro/corner-pivot.gif" alt="코너에서 카트와 사람의 회전 중심이 분리되어 자연스럽게 돌아나가는 장면"> | **코너링 &amp; 회전 중심 분리.** 통로 밖 코너에서는 카트가 자체 바퀴축을 중심으로 최대 약 30° 굴절하며 조향되고, 사람은 손잡이 바깥쪽을 따라 걸으며 양손이 IK로 손잡이를 유지합니다. |

자세한 이동 규칙: [`docs/sim/movement-behaviour.md`](docs/sim/movement-behaviour.md) · 자율 이동 설계: [`docs/sim/autonomous-movement-ko.md`](docs/sim/autonomous-movement-ko.md)

---

## 로컬 연구 도구 (CLI · Python · MCP)

[`lab/`](lab/README.md) 도구는 외부 서버 전송 없이 로컬 컴퓨터에서 17개 연구 기능을 실행합니다.

```bash
# CLI: 4명 vs 5명 피커 및 포장 규칙 비교
node lab/cli.js run lab/samples/study.json
node lab/cli.js report
```

```python
# Python API (표준 라이브러리만 사용, 추가 설치 불필요)
from warehouse_lab import Lab
answer = Lab().run(trial={"pickers": 4}, variants=[{"name": "five", "pickers": 5}])
```

```bash
# AI 에이전트용 로컬 MCP 서버
node lab/cli.js mcp
```

한국어 사용 레시피: [`lab/recipes/ko.md`](lab/recipes/ko.md)

---

## 문서 안내 (`docs/`)

전체 문서 지도는 **[문서 허브 (`docs/README.md`)](docs/README.md)**에 역할별로 정리되어 있습니다.

| 분야 | 주요 문서 |
|---|---|
| **시작하기** | [동료용 시작 안내](docs/start-ko.md) · [현장 동작 빠른 안내](docs/field-ko.md) · [인수인계 안내](docs/handoff.md) |
| **운영·관찰** | [업무 화면·재현](docs/monitor-ko.md) · [3D 피킹·PDA 검토](docs/handling-ko.md) · [장애 실험](docs/disruptions-ko.md) · [업무 규칙 교체](docs/work-rules-ko.md) · [이상 탐색](docs/findings-ko.md) |
| **모델 명세** | [이동 규칙](docs/sim/movement-behaviour.md) · [자율 이동](docs/sim/autonomous-movement-ko.md) · [PDA 판독](docs/sim/pda-scan-ko.md) · [포장 흐름](docs/sim/packing-flow.md) · [상품 추적](docs/sim/shipment-trace-ko.md) |
| **개발·검증** | [아키텍처](docs/architecture.md) · [테스트 구성](docs/testing.md) · [로드맵](docs/roadmap.md) · [Phase 0~9 기록](docs/development-ko.md) · [Phase 10~32 계획](docs/plan-ko.md) |

---

## 데이터셋 및 출처

- **공개 데이터셋 (CC BY 4.0)**: Furlan de Assis, R. (2024). *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (v1). Mendeley Data. https://doi.org/10.17632/pf2w725pw3.1
- **아이디어의 출처**: [confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator) (Serhat Vural) 포크에서 출발했습니다. 작성자에게 감사드립니다. 현재 작업 트리에는 그 코드가 남아 있지 않고(2026년 12월 자체 코드로 교체, `node scripts/upstream_remains.js`로 비교, [`docs/design/upstream-inventory.md`](docs/design/upstream-inventory.md)), 결정론적 시뮬레이션 코어·물리 이동·PDA·포장·출고 추적·연구 도구는 이 저장소에서 새로 만들었습니다.

## 라이선스

- 본 저장소의 코드: **MIT** ([`LICENSE`](LICENSE))
- `data/` 내 파생 데이터: **CC BY 4.0** (위 출처 표기 포함)
- 배포물에 포함된 제3자 구성요소(three.js MIT, Pretendard SIL OFL 1.1)는 각자의 라이선스를 따릅니다: [`NOTICE.md`](NOTICE.md)
