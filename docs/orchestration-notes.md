# Orchestration notes

What was learned running this project with one coordinating session and dispatched worker agents
(2026-12-13 to 2026-12-15). Written for whoever coordinates next. Numbers are from this machine (20
threads) and this period; re-measure before relying on them.

## Set-up

- One session coordinates: it designs, writes briefs, reviews, merges and verifies. It writes little code
  itself.
- Workers are Opus 5.5 or Sonnet 5.5 agents started through Orca, each in its own child worktree and
  branch. Model names are passed in full (`claude-opus-5-5`, `claude-sonnet-5-5`).
- Research results are reviewed by a model from another family (Codex, GPT 6.2 Sol, medium effort) before
  they are reported.
- The coordinator merges, runs the full verification and pushes. Workers never push or merge.

## What worked

- **A brief that stands alone.** Context, the files the worker owns, what to do, constraints, the tests to
  run, and what the report must contain. A worker knows nothing that is not in the brief or the repo.
- **File ownership stated per task.** Two workers ran in parallel without conflict whenever their file
  lists did not overlap. Inside a shared file, ownership by function was enough for git to merge cleanly.
- **Exit tests as hard assertions.** "No bound relaxed" and "do not weaken the test to make it pass" in
  every brief. Twice a worker showed that the test, not the code, was wrong; both times it said so with
  the geometry instead of editing the bound.
- **Mutants for every new check.** A new assertion comes with a mutant that it kills. One surviving mutant
  (cell ownership) exposed a test that checked nothing.
- **Reports with numbers and file:line.** A report that says "fixed" is not accepted; one that says "2 of
  411 runs fail, seeds 77 and 50, mechanism at t=5261" can be acted on.
- **An outside reviewer told to find what is wrong.** The Codex reviews rejected the first experiment
  design and found three blocking issues in the pilot that the authoring side had not seen. Asking a
  second model of the same family would have found fewer of them.
- **Decisions returned to the coordinator.** When a fix conflicted with an earlier rule, the worker parked
  it on a side branch and asked. The decision (a separate intent set for waiting forklifts) kept both
  rules.

## What went wrong, and the rule that came out of it

| What happened | Rule |
|---|---|
| Tasks were too large: one brief covered several defect classes and ran for five hours or more | One defect class or one deliverable per task. More than about three exit tests means split it |
| Four workers at once, each allowed 12 parallel sim runs, on 20 threads: the machine sat at 100% and every run took two to three times its CPU time (14 s of CPU, 23 to 40 s of wall clock) | Budget threads across workers before dispatch: the sum of their job limits stays under the core count. Two or three compute-heavy workers at once, not four |
| Every merge ran the mutation suite (79 mutants) and about 20 verification steps one at a time: about an hour on a machine with 20 threads | Verification runs in parallel (`VERIFY_JOBS`, `run_mutations.js --jobs`). Check that a long step is using the machine before accepting that it is long |
| Workers ran the full 411-run sweep at every intermediate step | Failing seeds and the reduced sweep while developing; the full sweep once, at the end |
| Main was pushed before the mutation run finished | Never push over an unverified merge |
| "Gridlock is gone" was claimed after 4 configurations; a 100-seed sweep disproved it | A liveness claim needs the sweep. Rare failures (0.2 to 0.5% of runs) do not show in small samples |
| A 35% congestion loss was quoted that mixed two effects (a dispatch pause and real blocking) | Decompose before quoting a headline number |
| The first experiment design measured the wrong target (aisle occupancy instead of waiting time at entry) | Outside review of the design before anything is built on it |
| A brief told a worker how a picker turns a trolley, and the owner pointed out that nobody does that | Ask how the real operation works before specifying behaviour |
| An Orca restart killed three workers; one had uncommitted work | "Commit as you go" in every brief. After a restart: list workers, read each branch, stop and retry only the ones that lost work |
| Two browser tests failed in one verification because the mock server died mid-run; they passed on a rerun and the cause was not found | Rerun the failed step alone before judging the merge, and say in the report that the cause is open |
| Most movement tasks edit `WarehouseSim.js`, so they could only run one after another | Split the bottleneck file early (roadmap step 5.5). The order of work is set by which files tasks share |
| Performance was judged by wall clock on a loaded machine | Measure CPU time (`process.cpuUsage`) when anything else is running |

## Where the time went

- Compute is not the main cost. A 4 h simulated run costs about 14 s of CPU; the full sweep is about two
  hours of CPU, minutes on a free machine.
- The larger costs were: workers contending for the CPU, serial verification at every merge, and the time
  an agent spends reading and deciding, which no test speed-up removes. Fewer, smaller tasks shorten the
  schedule more than faster tests do.
- Sequential dependencies (tasks sharing one file; the study waiting on a fixed simulator) set the
  critical path. Cutting scope to the one question the study must answer removed more calendar time than
  any optimisation.

## Brief template

```
<One line: what this task is and which finding or defect it answers.>

## Context
<What the system is, what to read first (docs, review), what else is running beside this task.>

## Files you own
<Exact list. In shared files, the functions. Everything else is read-only.>

## Do
<Numbered, each with its exit test. At most about three.>

## Constraints
<No bound relaxed. No new random draws unless stated. Which tests to run; the coordinator runs the full
verification and the mutation suite at merge. Job limit for parallel runs. Own branch, commit as you go,
no push, no merge.>

## Report
<The numbers and file:line references the coordinator needs to decide. What was not done.>
```

## Commands used

```
orca orchestration worker-start --environment local --spec-file <brief.md> --worktree new-child \
  --name <name> --base-branch main --agent claude --model claude-opus-5-5
orca orchestration worker-start ... --agent codex --model gpt-6.2-sol --effort medium --worktree current
orca orchestration worker-list
orca orchestration send --to dispatch:<id> --subject "..." --body "..."     # more work, or a decision
orca orchestration reply --id <msg> --body "..."                            # answer a question
orca orchestration worker-stop ... ; worker-start --task <id> --retry-of <dispatch>   # after a crash
VERIFY_JOBS=5 bash scripts/verify.sh --e2e
node scripts/mutation/run_mutations.js --jobs=8
```
