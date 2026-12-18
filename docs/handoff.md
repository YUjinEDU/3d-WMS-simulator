# 인수인계 안내 (2026-12-16)

이 프로젝트를 처음 받는 사람이 첫 주에 읽을 문서입니다. 더 자세한 내용은 영어 문서에 있고, 필요한 곳마다 링크를 달았습니다.

## 1. 이 프로젝트는

- 신발 물류센터의 피킹 작업을 3D로 보여 주는 시뮬레이터입니다(three.js). 공개 데이터셋의 CAD 도면, 랙 배치, 실제 피킹 웨이브를 씁니다. 재고 수량은 데이터에 없어서 합성했습니다.
- 시뮬레이션 핵심(`src/core/sim/`)은 브라우저와 Node에서 똑같이 돕니다. 같은 시드를 넣으면 결과가 항상 같습니다. 연구 실험은 Node에서 화면 없이 돌립니다.
- 연구 주제(study 1): 피커에게 작업을 내줄 때 **한 번만** 경로를 정하면서, 다른 피커들이 이미 받은 경로를 보고 혼잡을 피할 수 있는지 봅니다. 비교 대상은 F0(최단 경로), M1(규칙 기반 예측), M2(투영 예측), M3(학습 기반 예측, 2026-12-18 추가, [`study1/m3.md`](study1/m3.md))입니다.

## 2. 지금 상태

| 항목 | 상태 |
|---|---|
| 시뮬레이터 기본 흐름 | 입고 → 보충 → 피킹 → 포장 → 출고까지 연결됨. 모든 신발 한 켤레가 어디에 있는지 매 틱 맞아떨어짐 |
| 피커 움직임 | 사람과 카트를 따로 계산하고, 통로 대기열, 지게차에게 비켜서기, 교착 상태 풀기까지 들어감. 528회 시뮬레이션에서 멈춤 없음 |
| 코드 정리 | `WarehouseSim.js`를 하위 시스템 파일로 나눴고(3,323 → 762줄), 속도를 높였고, 테스트를 빠른 것과 느린 것으로 나눔 (2026-12-15~16) |
| 실험 준비 | 실험 장치(경로 후보, 관측, 예측기, 분석 계획)는 다 만들어짐. **단, 코드 정리 때문에 기존 기록(fit, tune, 환경 점검)을 다시 돌려야 함** |
| 다음 할 일 | 아래 7절 |

전체 상태표: [`roadmap.md`](roadmap.md)의 "Where things stand".

## 3. 첫날: 설치, 실행, 테스트

필요한 것:
- Node 17 이상(지금까지 Node 26으로 확인함)
- bash: 테스트 스크립트 `scripts/verify.sh`가 bash로 돕니다. Windows라면 Git Bash를 쓰세요.
- Chrome: 브라우저 테스트(e2e)에만 필요합니다. 기본 경로에 없으면 `CHROME_PATH`로 위치를 알려 주세요.

```bash
npm ci

# 브라우저 화면 보기
NODE_OPTIONS=--openssl-legacy-provider npm run build   # PowerShell: $env:NODE_OPTIONS="--openssl-legacy-provider"; npm run build
npm start                                              # http://localhost:3001 → Play

# 테스트
npm test                 # 빠른 검사, 약 90초. 커밋 전에 매번
npm run test:full        # 느린 검사, 약 17분. 큰 변경 후에

# 화면 없이 시뮬레이션 한 번 돌리기 (4시간 분량, 몇 초면 끝남)
node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json
```

화면에서 해 볼 것: <kbd>T</kbd> 위에서 보기, <kbd>V</kbd> 피커 따라가기, <kbd>M</kbd> 혼잡 히트맵, <kbd>1</kbd>–<kbd>4</kbd> 시점 이동, <kbd>H</kbd> 도움말.

## 4. 어디를 고치면 되나

| 하고 싶은 것 | 볼 곳 |
|---|---|
| 한 틱(0.25초)에 무슨 일이 어떤 순서로 일어나는지 | `src/core/sim/WarehouseSim.js`의 `step()` |
| 입고, 작업 배정, 지게차, 피킹, 포장, 출고 로직 | `src/core/sim/subsystems/` (파일 이름이 곧 하위 시스템) |
| 피커와 카트의 움직임, 충돌 회피 | `src/core/sim/movement/` |
| 통로 출입, 대기열, 교착 상태 감지 | `src/core/footwear/TrafficGrid.js` |
| 시간, 속도 같은 수치 | `src/core/sim/parameters.js` (근거: [`sim/calibration.md`](sim/calibration.md)) |
| 작업을 내줄 때 경로 고르기(연구 부분) | `src/core/sim/planning/` |
| 3D 화면, 패널, 카메라 | `src/core/FootwearSimulator.js`, `src/core/footwear/` |
| 실험 실행과 분석 | `scripts/research/` (`run_arm.js`가 시작점) |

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

1. **실험 환경 기록 다시 만들기.** 코드 정리 뒤라 환경 점검, fit(`scripts/research/fit_controls.js`), tune(`scripts/research/tune.js`)을 새 코드로 다시 돌리고, 그 커밋에 태그를 답니다. 정리 전 기준은 태그 `study-env-2026-12-15`입니다.
2. **study 1 실험.** M3 구축, M1·M2·M3 튜닝, 개발 시드 파일럿까지 2026-12-18에 끝났습니다([`study1/review-2026-12-18.md`](study1/review-2026-12-18.md)). 남은 것: 그 문서 1절의 결정 사항(연구 책임자) → 확인 실험 실행기 작성과 기록 재생성(`scripts/run_study1_pipeline.sh`) → 외부 검토 → 테스트 구간으로 최종 확인 실험. 설계와 미리 정해 둔 분석 계획: [`study1/experiment-design.md`](study1/experiment-design.md) 10a절.
3. **실험 뒤 기반 작업.** 통로 밖 자세 튐, 복도 카트 겹침(2.5b-2~2.5d), 실제 웨이브 시각 반영(3단계), 포장·출고 작업자를 사람으로 모델링(4단계), 실제 슬로팅 데이터(6단계). 자세한 내용: [`roadmap.md`](roadmap.md) "Steps".

아직 정하지 않은 것(분석 세부 선택, 논문 방법을 비교 대상으로 추가할지 등)은 `roadmap.md`의 "Open decisions"와 `study1/experiment-design.md`의 변경 기록 끝부분에 있습니다.

## 8. git에 없는 것

| 무엇 | 왜 없나 | 필요하면 |
|---|---|---|
| 외부 검토(Codex) 원문 2건 | 내부 문서라서 뺌. study1 문서에 나오는 "finding 3, 7, 9" 같은 번호는 이 원문을 가리킴 | 이전 담당자에게 따로 받기 |
| `research/study1/out/` (실행 결과, donor bank) | 크고 다시 만들 수 있음 | `node scripts/research/fit_controls.js`로 다시 만들 수 있음. 없으면 `test_observation_leak.js`의 "shuffled" 경로 하나만 건너뜀(테스트는 통과) |
| `external-data/` (THOR 등 외부 데이터셋) | 라이선스 문제로 커밋 금지 | 선택 사항인 `scripts/validate_movement.js`에만 쓰임 |
| `dist/` | 빌드 결과물 | `npm run build` |

## 9. 자주 막히는 곳

- **빌드가 OpenSSL 오류로 실패**: `NODE_OPTIONS=--openssl-legacy-provider`를 붙이세요(webpack 5 + Node 17 이상에서 생기는 문제). `npm test`는 알아서 붙입니다.
- **코드를 고쳤는데 화면이 그대로**: `npm start`는 빌드를 다시 하지 않습니다. `npm run build`를 먼저 하세요.
- **golden이 다르다고 나옴**: 동작이 바뀐 것입니다. 의도한 변경이 아니라면 실행 순서, 난수를 뽑는 순서, 소수 계산 순서가 바뀌지 않았는지 보세요.
- **e2e가 Chrome을 못 찾음**: `CHROME_PATH`에 Chrome 실행 파일 경로를 넣으세요.
- **테스트가 느림**: `VERIFY_JOBS`로 동시에 돌릴 개수를 정합니다(기본 5).

## 10. 읽는 순서

1. 이 문서
2. [`roadmap.md`](roadmap.md): 전체 상태와 단계
3. [`architecture.md`](architecture.md): 코드 지도
4. [`testing.md`](testing.md): 테스트 구성
5. 연구를 이어받는다면 [`study1/experiment-design.md`](study1/experiment-design.md), 그다음 `study1/harness-2a~2c.md`
6. 배경 문헌(한국어): [`literature/01-field-orientation.md`](literature/01-field-orientation.md), [`literature/04-implications.md`](literature/04-implications.md)

전체 문서 목록: [`README.md`](README.md).
