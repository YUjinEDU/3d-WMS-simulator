# 인수인계 안내 (2026-12-25 갱신)

이 프로젝트를 처음 받는 사람이 첫 주에 읽을 문서입니다. 더 자세한 내용은 영어 문서와 한국어 운영 문서에 있고, 필요한 곳마다 링크를 달았습니다.

## 1. 이 프로젝트는

- 신발 물류센터의 피킹 작업을 3D로 보여 주는 시뮬레이터입니다(three.js). 공개 데이터셋의 CAD 도면, 랙 배치, 실제 피킹 웨이브를 씁니다. 재고 수량은 데이터에 없어서 합성했습니다.
- 시뮬레이션 핵심(`src/core/sim/`)과 세션 계층(`src/core/session/`)은 브라우저와 Node에서 똑같이 돕니다. 같은 시드를 넣으면 결과가 항상 같습니다. 연구 실험은 Node에서 화면 없이 돌립니다.
- 연구 주제(study 1): 피커에게 작업을 내줄 때 **한 번만** 경로를 정하면서, 다른 피커들이 이미 받은 경로를 보고 혼잡을 피할 수 있는지 봅니다. 비교 대상은 F0(최단 경로), M1(규칙 기반 예측), M2(투영 예측), M3(학습 기반 예측, [`study1/m3.md`](study1/m3.md))입니다.
- 현장 관찰·실험 도구: 운영 화면(평면도, 역할별 보기, 장애 실험, 업무 규칙 교체, 이상 탐색, 비교표), 선택형 현장 동작(자율 이동, 실물 PDA 판독, 상단 랙 보충, 관리자 사무실, 피킹~출고 개별 켤레 추적), 그리고 로컬 연구 랩(`lab/`: CLI·Python·MCP)이 함께 들어 있습니다.

## 2. 지금 상태

| 항목 | 상태 |
|---|---|
| 시뮬레이터 기본 흐름 | 입고 → 보충 → 피킹 → 포장 → 출고까지 단일 `WarehouseSim` 엔진으로 브라우저·Node 통합. 모든 신발 한 켤레가 어디에 있는지 매 틱 맞아떨어짐 |
| 피커 움직임 | 사람과 카트를 따로 계산하고 통로 대기열, 지게차에게 비켜서기, 교착 풀기 지원. 선택형 자율 이동(`moveRule: autonomous`) 1차 완료(다중 시드 안정화 진행 중) |
| 운영 화면 & 재현 (Phase 5~9) | 평면도, 대기·주문 이력, 역할별 화면, 8종 장애 실험, 업무 규칙 교체, 이상 탐색, 실행 저장·재현·비교표 완료 (`docs/monitor-ko.md`) |
| 현장 동작 & 3D (Phase 29~32) | 실물 PDA 판독(`scanRule: physical`)과 PDA 창, 양팔 IK 피킹·하역·포장, 상단 랙 두 번 승강(`liftRule: two-stop`), 관리자 사무실(`5`), 피킹~출고 개별 켤레 추적 1차 완료 (`docs/field-ko.md`) |
| 로컬 연구 랩 (Phase 17~28) | `lab/`에서 주문 CSV 실행·비교·분기·최적화·외부 WMS·인원 답·지연 원인 등 20개 도구와 Python API, MCP 서버 제공 (`lab/README.md`) |
| Study 1 실험 | 2026-12-19에 확인 실험을 한 번 실행하고 분석함([`study1/results-2026-12-19.md`](study1/results-2026-12-19.md)). 2026-12-27 독립 검토에서 수치가 그대로 재현됐고 지적받은 표현은 고침. **2026-12-26에 이동 모델을 바꾸기 전 엔진의 결과임** |
| 다음 할 일 | 아래 7절 |

전체 상태표: [`roadmap.md`](roadmap.md)의 "Where things stand", 한국어 계획: [`development-ko.md`](development-ko.md), [`plan-ko.md`](plan-ko.md).

## 3. 첫날: 설치, 실행, 테스트

필요한 것:
- Node 20, 22, 24 (CI가 세 가지로 확인함, 개발 PC는 Node 26)
- bash: 전체 테스트 스크립트 `scripts/verify.sh`가 bash로 돕니다. Windows에서 빠른 검사는 `npm run check`, `npm run test:session`, `npm run test:lab`으로 bash 없이 실행할 수 있습니다.
- Chrome: 브라우저 테스트(e2e)에만 필요합니다. 기본 경로에 없으면 `CHROME_PATH`로 위치를 알려 주세요.

```bash
npm ci

# 환경 진단 (Node, 패키지, 데이터, Chrome, 포트 확인)
npm run doctor

# 브라우저 화면 보기
npm run dev              # npm run build && npm start → http://localhost:3001 (시뮬레이터가 첫 화면, 내 주문은 /ask/)

# 테스트
npm run check            # 빠른 Windows 호환 검사 (타입, 문서 링크, 시야, 대표 golden 2건, 빌드)
npm test                 # 빠른 게이트 (golden 11건 + 헤드리스 검사, 약 110초)
npm run test:session     # 세션·재현·역할·장애·규칙·포장·출고추적·자율이동·PDA 검사
npm run test:gates       # 배차 정책·충돌·정체 검사 (bash 없이, CI에서도 실행)
npm run test:field       # 현장 동작 조건의 지게차 승강·정체 검사
npm run test:lab         # 로컬 연구 랩(CLI·Python·MCP) 검사
npm run test:full        # 느린 사전 병합 게이트 (약 17분)

# 화면 없이 시뮬레이션 한 번 돌리기 (4시간 분량, 몇 초면 끝남)
node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json
```

화면에서 해 볼 것: <kbd>T</kbd> 위에서 보기, <kbd>V</kbd> 피커 따라가기, <kbd>M</kbd> 혼잡 히트맵, <kbd>1</kbd>–<kbd>5</kbd> 시점 이동(5번: 관리자 사무실), <kbd>H</kbd> 도움말. 현장 동작 관찰 순서는 [`field-ko.md`](field-ko.md)를 참고하세요.

## 4. 어디를 고치면 되나

| 하고 싶은 것 | 볼 곳 |
|---|---|
| 한 틱(0.25초)에 무슨 일이 어떤 순서로 일어나는지 | `src/core/sim/WarehouseSim.js`의 `step()` |
| 입고, 배정, 지게차, 피킹, 스캔, 포장, 출고, 장애, KPI 로직 | `src/core/sim/subsystems/` (10개 하위 시스템 파일) |
| 피커와 카트의 움직임, 충돌 회피, 자율 이동·코너 | `src/core/sim/movement/` |
| 통로 출입, 대기열, 교착 상태 감지 | `src/core/footwear/TrafficGrid.js` |
| PDA 기하·바코드, 상단 랙 승강, 수량 보존 | `src/core/sim/{pda,rackLift,unitLedger}.js` |
| 시간, 속도 같은 수치 | `src/core/sim/parameters.js` (근거: [`sim/calibration.md`](sim/calibration.md)) |
| 작업을 내줄 때 경로·업무 규칙 고르기 | `src/core/sim/planning/` |
| 시나리오 계약, 재현 기록, 역할별 보기, 출고 추적, 이상 탐색 | `src/core/session/` |
| 3D 화면, 패널, PDA 창, 양팔 IK, 관리자 사무실 | `src/core/FootwearSimulator.js`, `src/core/footwear/` |
| 로컬 연구 랩(CLI, Python, MCP) | `lab/` (`lab/README.md`) |
| Study 1 실험 실행과 분석 | `scripts/research/` (`run_arm.js`가 시작점) |

전체 코드 지도: [`architecture.md`](architecture.md). 움직임 규칙: [`sim/movement-behaviour.md`](sim/movement-behaviour.md).

## 5. 작업 방식

- 커밋 전에 `npm test`를 돌립니다. 하위 시스템 구조를 바꾸거나 움직임 규칙을 건드렸다면 `npm run test:full`도 돌립니다.
- push는 테스트 결과를 읽은 다음에 따로 합니다. 테스트와 push를 한 명령으로 묶지 않습니다.
- 동작은 그대로 두고 코드만 정리하거나 빠르게 했다면 `npm run test:golden` 결과가 **바이트 단위로 같아야** 합니다. 다르면 동작이 바뀐 것이니 원인을 찾으세요.
- 일부러 동작을 바꿨다면 `node scripts/test_golden.js --record`로 기준값을 다시 기록하고, 커밋 메시지에 "동작 변경, golden 재기록"이라고 적습니다.
- 각 테스트가 무엇을 잡는지, 왜 빠른 검사와 느린 검사로 나뉘었는지는 [`testing.md`](testing.md)에 있습니다.

## 6. 꼭 지킬 규칙

1. **시드 15001 이상(테스트 구간)은 돌리지도 열어 보지도 않습니다.** 최종 확인 실험에서 한 번만 씁니다. 개발용 시드는 11001–11039, fit용은 13001–13024, tune용은 14001–14010입니다.
2. **연구 기록은 코드에 묶여 있습니다.** 실행 기록에는 `src/core`와 `scripts/research`의 해시가 들어갑니다. 이 두 곳을 고치면 그 전의 fit, tune, 환경 점검 기록은 무효입니다.
3. **교착 상태로 멈춘 실행은 실패로 세고 분석에 남깁니다.** 빼지 않습니다. 판정은 `scripts/lib/movementWatch.js`가 합니다.
4. **시뮬레이션은 동시에 5개까지만 돌립니다.** CPU를 같이 쓰는 환경이었습니다. 속도는 실제 걸린 시간이 아니라 CPU 시간으로 잽니다.
5. **현실적이되 단순하게.** 통로는 양방향, 피커는 지게차에게 비켜서고 일을 계속합니다. 연구에 필요 없는 사실감은 넣기 전에 먼저 이야기합니다.
6. `data/`는 공개 데이터셋(CC BY 4.0)에서 만든 파일입니다. 원본 데이터셋은 저장소에 넣지 않습니다.

같은 규칙을 영어로 한 장에 정리한 것이 루트의 [`CLAUDE.md`](../CLAUDE.md)입니다. Claude Code 같은 코딩 에이전트를 쓰면 이 파일을 자동으로 읽습니다.

## 7. 다음 할 일 (순서대로)

1. **새 엔진에서 study 1을 다시 할지 정하기.** 결과와 한계: [`study1/results-2026-12-19.md`](study1/results-2026-12-19.md). 2026-12-26에 이동 모델이 바뀌어 기존 기록(fit, tune, M3 모델)은 새 엔진에 맞지 않습니다. 시험 구간(시드 15001 이상)은 이미 한 번 썼으므로, 새로 확인 실험을 하려면 새 시험 구간이 필요합니다. 그때는 지게차 정지까지 세는 실패 기준과, 동점 경로를 무작위로 고르는 비교 방식을 미리 정해 둡니다.
2. **실험 뒤 기반 작업.** 입고 시각·택배 시간표·근무조(3단계의 남은 부분. 웨이브 시각은 2026-12-27에 연구 랩의 `orders.day`로 반영했고, 나머지는 데이터셋에 값이 없어 정해야 함), 하역 작업자를 사람으로, 버퍼 용량과 휴식(4단계의 남은 부분), 실제 슬로팅 데이터(6단계). 자세한 내용: [`roadmap.md`](roadmap.md) "Steps".

아직 정하지 않은 것(분석 세부 선택, 논문 방법을 비교 대상으로 추가할지 등)은 `roadmap.md`의 "Open decisions"와 `study1/experiment-design.md`의 변경 기록 끝부분에 있습니다.

## 8. git에 없는 것

| 무엇 | 왜 없나 | 필요하면 |
|---|---|---|
| 외부 검토(Codex) 원문 2건 | 내부 문서라서 뺌. study1 문서에 나오는 "finding 3, 7, 9" 같은 번호는 이 원문을 가리킴 | 이전 담당자에게 따로 받기 |
| `research/study1/out/` (실행 결과, donor bank) | 크고 다시 만들 수 있음 | `node scripts/research/fit_controls.js`로 다시 만들 수 있음. 없으면 `test_observation_leak.js`의 "shuffled" 경로 하나만 건너뜀(테스트는 통과) |
| `external-data/` (THOR 등 외부 데이터셋) | 라이선스 문제로 커밋 금지 | 선택 사항인 `scripts/validate_movement.js`에만 쓰임 |
| `dist/` | 빌드 결과물 | `npm run build` |

## 9. 자주 막히는 곳

- **빌드가 `ERR_OSSL_EVP_UNSUPPORTED`로 실패**: 오래된 webpack이 남아 있는 것입니다. `npm ci`로 다시 설치하세요. 지금의 webpack은 `--openssl-legacy-provider`가 필요 없고 Node는 20, 22, 24를 지원합니다.
- **코드를 고쳤는데 화면이 그대로**: `npm start`는 빌드를 다시 하지 않습니다. `npm run build`를 먼저 하세요.
- **golden이 다르다고 나옴**: 동작이 바뀐 것입니다. 의도한 변경이 아니라면 실행 순서, 난수를 뽑는 순서, 소수 계산 순서가 바뀌지 않았는지 보세요.
- **e2e가 Chrome을 못 찾음**: `CHROME_PATH`에 Chrome 실행 파일 경로를 넣으세요.
- **테스트가 느림**: `VERIFY_JOBS`로 동시에 돌릴 개수를 정합니다(기본: 실제 코어 수, 최대 10).

## 10. 읽는 순서

1. 이 문서
2. [`roadmap.md`](roadmap.md): 전체 상태와 단계
3. [`architecture.md`](architecture.md): 코드 지도
4. [`testing.md`](testing.md): 테스트 구성
5. 연구를 이어받는다면 [`study1/experiment-design.md`](study1/experiment-design.md), 그다음 `study1/harness-2a~2c.md`
6. 배경 문헌(한국어): [`literature/01-field-orientation.md`](literature/01-field-orientation.md), [`literature/04-implications.md`](literature/04-implications.md)

전체 문서 목록: [`README.md`](README.md).
