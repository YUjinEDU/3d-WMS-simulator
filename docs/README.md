# Documentation index

[현장 동작 빠른 안내 · PDA, 인계, 상단 보충, 사무실](field-ko.md)

[내 주문으로 실험하기](../lab/recipes/ko.md) · [연구 도구와 Python API](../lab/README.md) · [피커와 PDA 동작 확인](handling-ko.md)

[Phase 10~32 개발 계획 · 자율 이동, 연구 도구, PDA와 피킹 동작](plan-ko.md)

[동료용 시작 안내](start-ko.md) · [업무 화면과 재현](monitor-ko.md) · [개발 로드맵과 검증 기준](development-ko.md)

[피킹 재고 부족과 전산 불일치](shortage-ko.md) · [장애 실험](disruptions-ko.md) · [업무 규칙 바꾸기](work-rules-ko.md) · [이상 탐색](findings-ko.md) · [피커 이동 설계안](picker-navigation-ko.md) · [자율 이동](sim/autonomous-movement-ko.md) · [PDA로 상자 확인](sim/pda-scan-ko.md) · [피킹부터 출발까지 추적](sim/shipment-trace-ko.md)

New to the project? Start with the root `README.md` (setup, layout, first tasks), then `roadmap.md` (where the project stands and what comes next) and `architecture.md` (code layout).
Paths in this index are relative to `docs/`. `node scripts/check_doc_links.js` checks that every link and `docs/...` path in the documents resolves.

## Top level

| Document | Content |
|---|---|
| `handoff.md` | 인수인계 안내 (Korean): status, setup, code map, rules, next work, what is not in git |
| `roadmap.md` | Goal, status table, steps, order of work, open decisions |
| `architecture.md` | Code layout and module ownership |
| `testing.md` | The test suite: fast gate and slow gate, what each test catches (mutants, defect classes), its cost |

## Simulator reference (`sim/`)

| Document | Content |
|---|---|
| `sim/movement-behaviour.md` | Aisle access, forklift traffic, two-body picker and trolley, yielding, liveness rules, open movement items |
| `sim/packing-flow.md` | Packing with reserved tables and packers who fetch, pack in steps and carry cartons to the bay |
| `sim/shipment-trace-ko.md` | Every pair from the tote to the departed truck: what the screen shows, count checks per order, exceptions, limits (Korean) |
| `sim/autonomous-movement-ko.md` | The opt-in move rule: passing and meeting in the two-lane aisle, curved corners, per-picker styles; results and limits (Korean) |
| `sim/pda-scan-ko.md` | The opt-in scan rule: a box enters the tote only after its code was read and accepted; stages, faults, results and limits (Korean) |
| `sim/trolley-collision-audit.md` | Overlap classes, the collision gate, what is and is not gated |
| `sim/calibration.md` | Timing parameters and their sources |
| `sim/congestion-baseline.md` | Measured congestion loss by picker count and storage strategy (before the step 2.5 fixes) |
| `sim/wms-process-reference.md`, `sim/dc-process-research.md` | Warehouse process reference; differences from the Sentry WMS |
| `sim/dataset-findings.md` | What the order dataset contains and where it disagrees with itself |
| `sim/decision-points.md` | Inventory of decision points that can become swappable policies |
| `sim/rng-streams-plan.md` | Named random streams, event-keyed draws, the list of hard-coded constants still to move |

## Task reports (`reports/`)

Finished work, one report per task. Each says which branch it came from and what was merged.

| Document | Content |
|---|---|
| `reports/inbound-concurrent-report.md` | Task 3a: picking continues during inbound; the dispatch pause is removed |
| `reports/dispatch-hook-report.md` | Step 7b: the dispatch policy seam, observations and candidate plans |
| `reports/predictors-m1-m2.md` | Step 7c: the rule predictor (M1) and the projection predictor (M2) |
| `reports/phase5-9-ko.md` | Phases 5–9 of the Korean development plan: results, checks run, known gaps (Korean) |
| `reports/rng-stage2-report.md` | RNG streams stage 2: per-subsystem and event-keyed draws |

## Study 1 (`study1/`): congestion-aware routing at dispatch

Read in this order.

| Document | Content |
|---|---|
| `study1/experiment-design.md` | The design, version 2.3. Section 10a is the frozen analysis plan; the last lines of the change log record the coordinator's decisions |
| `study1/pilot.md` | First development pilot. Superseded as evidence by an independent review (3 blocking, 6 major findings; the review text is kept outside the repository) |
| `study1/harness-2a.md`, `study1/harness-2b.md`, `study1/harness-2c.md` | The answers to that review: observation seam and clock audit; tape blocks, provenance and analysis; fork oracle validation. Not yet re-reviewed |
| `../research/study1/env_check_summary.json` | Environment check on the final simulator (development units, no failed run) |

## Literature (`literature/`)

| Document | Content |
|---|---|
| `literature/01-field-orientation.md` | The field for a reader from AI and vision: disciplines, venues, classics, research culture (Korean) |
| `literature/02-evidence-review.md` | Evidence review of six questions, including the attempt to refute the gap claims (Korean) |
| `literature/03-review-log.md` | The three passes: queries, fact checks, what could not be opened |
| `literature/04-implications.md` | What the study can and cannot claim; what the design lacks against the literature (Korean) |

## Archive (`archive/`)

| Document | Content |
|---|---|
| `archive/literature-congestion-routing.md` | The earlier single-pass review of 2026-12-14. Superseded by `literature/`; kept as the lead list it was |

## Other folders

| Folder | Content |
|---|---|
| `img/` | `img/movement/`: images used by `sim/movement-behaviour.md`; `img/intro/`: screenshots, the demo video and its GIF preview for the root README |

## Archived branches

Work that was not merged is kept as tags on the remote, not as branches:

| Tag | Content |
|---|---|
| `archive/harness-h2c-controls` | Strict no-conflict control, context-conditioned shuffle, censored refit of the static arm. Unreviewed; postponed with the scope cut of 2026-12-15 |
| `archive/two-body`, `archive/two-body-wip`, `archive/two-body-b-bodykey`, `archive/two-body-parkfit` | Earlier attempts at the two-body trolley model (stateful trolley, aisle-only variant) that failed the liveness sweep; option D on main replaced them |
| `archive/two-body-d-flclaim` | A forklift that keeps its route claim while waiting. Rejected in favour of the separate intent set on main |

`git checkout -b <name> archive/<name>` restores one.
