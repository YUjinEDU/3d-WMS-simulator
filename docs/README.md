# Documentation Hub · 문서 안내

[← English README](../README.md) · [← 한국어 README](../README.ko.md) · [Local Research Lab](../lab/README.md) · [한국어 연구 레시피](../lab/recipes/ko.md)

Every document in `docs/` is indexed below by role and topic. Paths are relative to `docs/`, and `npm run test:docs` (`node scripts/check_doc_links.js`) verifies that every link resolves.

---

> **[Product goal](product.md)** · 제품 목표: 내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여준다.

## 1. Getting Started · 시작하기

| Document | Audience | Summary |
|---|---|---|
| [`simulator.md`](simulator.md) | Everyone | The 3D simulator: what it shows, how to run and drive it, how pickers move and wait, its limits, study 1 (moved from the front page) |
| [`start-ko.md`](start-ko.md) | Operators & collaborators (KO) | 설치, 실행, 기본 관찰 흐름을 빠르게 익히는 한국어 시작 안내 |
| [`field-ko.md`](field-ko.md) | Operators (KO) | 현장 동작 모드(자율 이동 · 실물 PDA · 상단 랙 인출 · 3D 운영실) 빠른 안내 |
| [`handoff.md`](handoff.md) | New developers (KO) | 프로젝트 구조, 실행·테스트 방법, 연구 규칙, 인수인계 안내 |
| [`../CLAUDE.md`](../CLAUDE.md) / [`../AGENTS.md`](../AGENTS.md) | Developers & AI agents | 저장소 작업 규칙, 코드 경계, 검증 명령어 요약 |

---

## 2. Operations & Field Guides · 현장 운영 및 관찰 가이드

| Document | Summary |
|---|---|
| [`monitor-ko.md`](monitor-ko.md) | 업무 화면(3D 현장 · 2D 평면도 · 대기 분석 · 혼잡 지도 · 역할별 화면 · 실행 재현·비교) |
| [`handling-ko.md`](handling-ko.md) | 23관절 피커의 양팔 IK 피킹, PDA 레이저 바코드 스캔 및 단독 3D 동작 검토기(`test:handling`) |
| [`shortage-ko.md`](shortage-ko.md) | 피킹 중 재고 부족 발생 시 실물과 WMS 전산 기록의 차이 및 처리 흐름 |
| [`disruptions-ko.md`](disruptions-ko.md) | 8종 장애(통로 폐쇄, 피커 이탈, 지게차 고장, 포장대 중지, 재고 차이, 주문 급증, WMS 중단·지연) 실험 |
| [`work-rules-ko.md`](work-rules-ko.md) | 6가지 업무 의사결정(배치·배정·보충·포장·실사·경로) 규칙 교체 및 계약 검증 |
| [`findings-ko.md`](findings-ko.md) | 반복 통로 대기, SKU 부족 집중, 작업량 편차 등 5종 이상 현상 자동 탐색과 근거 내보내기 |

---

## 3. Simulation & Physics Reference · 시뮬레이션 모델 명세 (`sim/`)

| Document | Summary |
|---|---|
| [`sim/movement-behaviour.md`](sim/movement-behaviour.md) | 통로 출입 규칙, 지게차 양보, 사람·카트 분리 회전 및 물리 제약, 교착 해소 |
| [`sim/autonomous-movement-ko.md`](sim/autonomous-movement-ko.md) | 선택형 자율 이동(`moveRule`): 2차선 교행(`L:9`), 추월, 개인별 성향 |
| [`picker-navigation-ko.md`](picker-navigation-ko.md) | 피커 이동 정체 사례 분석 및 자율 이동 설계 배경 |
| [`sim/pda-scan-ko.md`](sim/pda-scan-ko.md) | 실물 PDA 바코드 판독(`scanRule: physical`): 판독 단계, 오스캔·재시도, 취소·지연 처리 |
| [`sim/packing-flow.md`](sim/packing-flow.md) | 포장대 예약, 포장 작업자 단계별 작업(검수·포장·봉함·송장) 및 출고장 이송 |
| [`sim/packing-line.md`](sim/packing-line.md) | 화면 기본 포장·출고 방식(`packFlow: line`): 배출 컨베이어, 적재 구역, 도크 작업자, 출고 레인, 트럭 입출차. 근거와 `handled` 비교 |
| [`sim/yard-and-dock.md`](sim/yard-and-dock.md) | 야드·도크·도로 배치, 트럭 제원과 진입·후진·출차 시간 |
| [`sim/shipment-trace-ko.md`](sim/shipment-trace-ko.md) | 개별 상품 1켤레 추적(`피킹 → PDA → 토트 → 선반 → 포장 상자 → 출고장 → 트럭`)과 전산 대조 |
| [`sim/trolley-collision-audit.md`](sim/trolley-collision-audit.md) | 카트·작업자·랙 겹침 유형 분류 및 충돌 검증 게이트 |
| [`sim/calibration.md`](sim/calibration.md) | 보행 속도·피킹·포장·승강 시간 파라미터 및 문헌 근거 |
| [`data/model-check.md`](data/model-check.md) | The model against a real pick log (warehouse-science.com Data set 3): one person's pace agrees with 8 pickers; in that warehouse crowding cost two to three times less than in the model and entering an occupied aisle cost nothing (aisle width unknown) · 실제 피킹 로그와의 대조 결과 |
| [`data/unit-time.md`](data/unit-time.md) | Time per further unit in two real pick logs: a visit 25–30 s, a further loose piece under 1 s, a further case about 4 s · 수량 1개 추가당 피킹 시간 |
| [`design/why-late.md`](design/why-late.md) | Why are orders late: each order's stages, a cause tested by running its change on the same seeds, the sample answers, where it and the people answer disagree · 주문 지연 원인 답변 |
| [`design/two-rooms.md`](design/two-rooms.md) | The third answer, designed and not built: my room beside my room with the shelves moved, on my own orders · 세 번째 답의 설계: 내 창고와 선반을 옮긴 창고를 내 주문으로 비교 |
| [`design/two-rooms-review.md`](design/two-rooms-review.md) | Outside review of the two rooms design (Codex): a guessed shelf map can reverse the winner, five pairs prove little, count first · 두 창고 비교 설계의 외부 검토 |
| [`design/unpacked-orders.md`](design/unpacked-orders.md) | Orders picked and never packed: the cause followed on one order, what stock "enough" means, every order packed or named · 포장되지 않은 주문 |
| [`design/see-your-day.md`](design/see-your-day.md) | Watch this day in 3D: what the 3D page needs from an answer, how the day travels between the pages, what assumes `waves.json`, the proof, the smallest first version · 내 하루를 3D로 보기 |
| [`design/last-orders.md`](design/last-orders.md) | Why the day ends 55 min after the last order: the account minute by minute, the suspects tested one at a time, breakRule "due" · 마지막 주문 이후 |
| [`design/people-review.md`](design/people-review.md) | Outside review of the people answer (Codex) and what was measured after it: pieces per shoe box, wave size, rest owed and taken · 인원 답변 외부 검토 |
| [`design/aisle-width.md`](design/aisle-width.md) | Design note for review: what makes a picker wait at an occupied aisle, what sources say about passing at 0.9 to 3 m, proposed thresholds and steps · 통로 폭과 교행 설계 메모 |
| [`design/aisle-width-review.md`](design/aisle-width-review.md) | Outside review of the aisle width note (Codex): build with changes; people with totes first, no sharing without a free way out |
| [`sim/congestion-baseline.md`](sim/congestion-baseline.md) | 피커 수·배치 전략별 혼잡 손실 기준 측정치 (Step 2.5 이전 기준선) |
| [`sim/wms-process-reference.md`](sim/wms-process-reference.md), [`sim/dc-process-research.md`](sim/dc-process-research.md) | 물류센터 표준 업무 참조 및 Sentry WMS와의 차이 |
| [`sim/dataset-findings.md`](sim/dataset-findings.md) | 공개 신발 물류 데이터셋 분석 및 데이터 내 불일치 사항 |
| [`sim/decision-points.md`](sim/decision-points.md) | 교체 가능한 운영 의사결정 지점 목록 |
| [`sim/rng-streams-plan.md`](sim/rng-streams-plan.md) | 하위 시스템·개체별 독립 난수 스트림 설계 |

---

## 4. Architecture, Roadmap & Testing · 아키텍처 · 로드맵 · 검증

| Document | Summary |
|---|---|
| [`architecture.md`](architecture.md) | 전체 모듈 지도, 엔진(`src/core/sim`)과 렌더러(`src/core/footwear`) 경계 |
| [`testing.md`](testing.md) | 빠른 게이트·느린 게이트·브라우저 E2E·변이 테스트 구성 및 소요 시간 |
| [`design/upstream-inventory.md`](design/upstream-inventory.md) | 업스트림(원본 프로젝트)에서 물려받은 파일과 줄, 제거·교체 단계, `scripts/upstream_remains.js`로 확인하는 방법 |
| [`glossary.md`](glossary.md) | The words of the English and Korean page: the term chosen and why, and the Korean sentences the engine stores (translated at the screen) |
| [`design/languages.md`](design/languages.md) | English first, Korean second: which language is chosen, the words in one place, what the engine keeps, what is not translated, the tests |
| [`design/static-site.md`](design/static-site.md) | 서버 없이 열리는 페이지: 파일 구성, 테스트, 첫 로드 크기(원본·gzip), 하지 않은 개선과 얻을 이득, 브라우저에서만 확인할 것 |
| [`design/three-upgrade-plan.md`](design/three-upgrade-plan.md) | three.js 0.124에서 최신으로 올리는 계획(아직 하지 않음): 빛과 색이 바뀌는 곳, 단계, 화면으로 확인하는 방법 |
| [`design/package.md`](design/package.md) | npm 패키지(아직 게시하지 않음): 구성, 크기(3.0 MB)와 데이터 비용, 결과가 저장되는 곳, 검증 방법, 이름 후보 |
| [`roadmap.md`](roadmap.md) | 전체 마일스톤(Steps 1–8), 현재 수준, 남은 기반 과제 및 미결 결정사항 |
| [`design/layout-study.md`](design/layout-study.md) | Layout study (read-only): every built-in layout assumption, the root cause of the 2–4 east bay fault, more than 8 pickers, wide and narrow aisles, options and a recommended order of work, the warehouse form |
| [`design/layout-study-review.md`](design/layout-study-review.md) | Outside review of the layout study (Codex): what holds, what was missed, a smaller first pilot, tests that need their own oracle |
| [`data/public-datasets.md`](data/public-datasets.md) | 공개 주문·피킹 데이터 조사(페이지 예제 · 모델 검증 · 스트레스), 독립 검증 가능 여부, 쇼핑몰 주문 파일 형식 확인. 표는 [`data/public-datasets.csv`](data/public-datasets.csv) |
| [`development-ko.md`](development-ko.md) | Phase 0~9 개발 완료 기록, 검증 근거 및 남은 한계 |
| [`plan-ko.md`](plan-ko.md) | Phase 10~32(자율 이동 · 로컬 연구 도구 · PDA · 양팔 IK) 설계 및 인수 기준 |

---

## 5. Task Reports · 작업 완료 보고서 (`reports/`)

| Document | Summary |
|---|---|
| [`reports/phase5-9-ko.md`](reports/phase5-9-ko.md) | Phase 5~9 구현 결과, 검증 범위 및 알려진 한계 |
| [`reports/front-aisle-ko.md`](reports/front-aisle-ko.md) | 포장장 앞 통로(`R:9`) 정체 원인 분석 및 현장 확인 필요 항목 |
| [`reports/inbound-concurrent-report.md`](reports/inbound-concurrent-report.md) | Task 3a: 입고·보충과 피킹 동시 수행 전환 보고 |
| [`reports/dispatch-hook-report.md`](reports/dispatch-hook-report.md) | Step 7b: 배정 경로 정책 훅, 관측 모델 및 후보 경로 |
| [`reports/predictors-m1-m2.md`](reports/predictors-m1-m2.md) | Step 7c: 규칙 기반(M1) 및 투영 기반(M2) 혼잡 예측기 |
| [`reports/rng-stage2-report.md`](reports/rng-stage2-report.md) | 독립 난수 스트림 2단계 적용 보고 |

---

## 6. Research: Study 1 & Literature · 연구 설계 및 문헌

| Document | Summary |
|---|---|
| [`study1/experiment-design.md`](study1/experiment-design.md) | Study 1 실험 설계 (v2.4) 및 사전 고정 분석 계획 (Section 10a) |
| [`study1/harness-2a.md`](study1/harness-2a.md), [`study1/harness-2b.md`](study1/harness-2b.md), [`study1/harness-2c.md`](study1/harness-2c.md) | 관측 경계·시계 감사, 웨이브 테이프·출처 매니페스트, 포크 오라클 검증 |
| [`study1/m3.md`](study1/m3.md) | 학습 기반 예측기 M3: 입력, 정답 값, 학습, 같은 예산의 튜닝 |
| [`study1/review-2026-12-18.md`](study1/review-2026-12-18.md) | 설계와 코드 대조, 시험 전 결정 항목, M3를 넣은 개발 파일럿 (독립 검토 아님) |
| [`study1/decisions-2026-12-19.md`](study1/decisions-2026-12-19.md) | 시험 구간을 열기 전에 정한 결정과 미리 적어 둔 환경 게이트 미달 |
| [`study1/results-2026-12-19.md`](study1/results-2026-12-19.md) | Study 1 확인 실험 결과 (2026-12-19 엔진, 2026-12-27 독립 검토: 수치 재현됨, 표현 수정 반영) |
| [`../research/study1/pilot_summary.json`](../research/study1/pilot_summary.json) | 2026-12-18 개발 파일럿, M3 포함 (검증된 기록 780건) |
| [`study1/pilot.md`](study1/pilot.md) | *(Legacy)* 초기 파일럿 기록 — 후속 독립 검토 및 `harness-2a~2c`로 대체됨 |
| [`../research/study1/env_check_summary.json`](../research/study1/env_check_summary.json) | 2026-12-15 환경 점검 결과 (위 파일럿으로 대체됨) |
| [`literature/01-field-orientation.md`](literature/01-field-orientation.md) ~ [`literature/04-implications.md`](literature/04-implications.md) | 피킹 혼잡·경로 최적화 분야 문헌 조사 4부작 (한국어) |

---

## 7. Archive & Assets · 아카이브 및 리소스

| Path | Summary |
|---|---|
| [`archive/literature-congestion-routing.md`](archive/literature-congestion-routing.md) | *(Superseded)* 2026-12-14 1차 문헌 조사 초안 — `literature/` 4부작으로 대체됨 |
| `img/ask/`, `img/intro/`, `img/movement/`, `img/monitor/` | 첫 화면의 답 화면 캡처(`img/ask/`, CI 스크린샷에서 자름), `simulator.md`의 3D GIF·스크린샷, 이동·업무 화면 문서 이미지 |
| `measurements/` | 기준선 측정 로그(`baseline.jsonl`, `engine.json`, `monitor.jsonl`) |

### Archived Git Tags (미병합 실험 브랜치 보관)

| Tag | Content |
|---|---|
| `archive/harness-h2c-controls` | Strict no-conflict control, context-conditioned shuffle, censored refit of the static arm |
| `archive/two-body`, `archive/two-body-wip`, `archive/two-body-b-bodykey`, `archive/two-body-parkfit` | Earlier two-body trolley prototypes replaced by the current kinematics on main |
| `archive/two-body-d-flclaim` | Forklift route-claim retention experiment replaced by the separate intent set |

`git checkout -b <name> archive/<name>` restores any archived tag.
