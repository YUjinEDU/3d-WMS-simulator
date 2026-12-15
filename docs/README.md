# Documentation index

Start with `roadmap.md` (where the project stands and what comes next) and `architecture.md` (code layout).

## Simulator

| Document | Content |
|---|---|
| `roadmap.md` | Goal, status table, steps, order of work, open decisions |
| `architecture.md` | Code layout and module ownership |
| `movement-behaviour.md` | Aisle access, forklift traffic, two-body picker and trolley, yielding, liveness rules, open movement items |
| `trolley-collision-audit.md` | Overlap classes, the collision gate, what is and is not gated |
| `calibration.md` | Timing parameters and their sources |
| `congestion-baseline.md` | Measured congestion loss by picker count and storage strategy |
| `wms-process-reference.md`, `dc-process-research.md` | Warehouse process reference; differences from the Sentry WMS |
| `dataset-findings.md` | What the order dataset contains and where it disagrees with itself |
| `decision-points.md` | Inventory of decision points that can become swappable policies |
| `rng-streams-plan.md`, `rng-stage2-report.md` | Named random streams, event-keyed draws, the list of hard-coded constants still to move |
| `inbound-concurrent-report.md`, `dispatch-hook-report.md`, `predictors-m1-m2.md` | Reports of the tasks that built concurrent inbound, the dispatch policy seam, and the rule and projection predictors |

## Study 1 (congestion-aware routing at dispatch)

Read in this order.

| Document | Content |
|---|---|
| `experiment-design.md` | The design, version 2.3. Section 10a is the frozen analysis plan; the last lines of the change log record the coordinator's decisions |
| `reviews/experiment-design-review-codex-2026-12-15.md` | Independent review of the first design |
| `study1-pilot.md` | First development pilot. Superseded as evidence: see its review record |
| `reviews/study1-pilot-review-codex-2026-12-15.md` | Independent review of the pilot: 3 blocking and 6 major findings |
| `study1-harness2a.md`, `study1-harness2b.md`, `study1-harness2c.md` | The answers to that review: observation seam and clock audit; tape blocks, provenance and analysis; fork oracle validation. Not yet re-reviewed |
| `../research/study1/env_check_summary.json` | Environment check on the final simulator (development units, no failed run) |

## Literature

| Document | Content |
|---|---|
| `literature/01-field-orientation.md` | The field for a reader from AI and vision: disciplines, venues, classics, research culture (Korean) |
| `literature/02-evidence-review.md` | Evidence review of six questions, including the attempt to refute the gap claims (Korean) |
| `literature/03-review-log.md` | The three passes: queries, fact checks, what could not be opened |
| `literature/04-implications.md` | What the study can and cannot claim; what the design lacks against the literature (Korean) |
| `literature-congestion-routing.md` | The earlier single-pass review of 2026-12-14. Superseded by `literature/`; kept as the lead list it was |

## Working method

| Document | Content |
|---|---|
| `orchestration-notes.md` | How the work was coordinated across worker agents, what went wrong and the rules that came out of it |

## Archived branches

Work that was not merged is kept as tags on the remote, not as branches:

| Tag | Content |
|---|---|
| `archive/harness-h2c-controls` | Strict no-conflict control, context-conditioned shuffle, censored refit of the static arm. Unreviewed; postponed with the scope cut of 2026-12-15 |
| `archive/two-body`, `archive/two-body-wip`, `archive/two-body-b-bodykey`, `archive/two-body-parkfit` | Earlier attempts at the two-body trolley model (stateful trolley, aisle-only variant) that failed the liveness sweep; option D on main replaced them |
| `archive/two-body-d-flclaim` | A forklift that keeps its route claim while waiting. Rejected in favour of the separate intent set on main |

`git checkout -b <name> archive/<name>` restores one.
