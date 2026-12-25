"use strict";
// Training mode (docs/plan-ko.md): operational scenarios with deadlines, staffing/cost limits and service targets.
// Hidden evaluation seeds and disturbance timings stay sealed until the learner submits a decision, then both the
// baseline and the learner's decision are simulated on the same real WarehouseSim core and compared side by side.
const { runArms, finish, patch } = require("../lib/experiment");
const { compare } = require("../lib/compare");
const { RULES: WORK_RULES } = require("../../src/core/sim/planning/workRules");

const PICKER_COST = 100;
const PACKER_COST = 80;

const SCENARIOS = [
  {
    id: "aisle-block",
    title: "통로 폐쇄 대응",
    role: "supervisor",
    briefing: "2시간 근무 중 주요 피킹 통로 한 곳이 일시 폐쇄될 가능성이 있습니다. 인건비 한도 안에서 피커·포장대 인원과 업무 규칙을 정하세요.",
    constraints: { minPickers: 2, maxPickers: 6, minPackers: 2, maxPackers: 4, maxCost: 840, hours: 1 },
    targets: { minOrdersShipped: 15, maxWaitPct: 25, maxShortPct: 30 },
    baseline: { strategy: "RANDOM", pickers: 4, packers: 2, hours: 1, warmupMin: 0, rules: { packFlow: "handled" } },
    hidden: {
      seeds: [401, 402],
      commands: [{ atMin: 18, type: "disrupt", value: { kind: "aisle", target: "L:12", minutes: 15 } }],
      debrief: "근무 시작 18분 후 L:12 통로가 15분간 폐쇄되었습니다.",
    },
  },
  {
    id: "wms-lag-surge",
    title: "웨이브 급증과 WMS 지연",
    role: "supervisor",
    briefing: "근무 중반 주문 급증과 전산 확정 지연이 겹칠 수 있습니다. 제한된 예산 안에서 인원 배분과 배정·포장 규칙을 정하세요.",
    constraints: { minPickers: 3, maxPickers: 7, minPackers: 2, maxPackers: 6, maxCost: 980, hours: 1 },
    targets: { minOrdersShipped: 18, maxWaitPct: 28, maxShortPct: 30 },
    baseline: { strategy: "CLASS-BASED", pickers: 4, packers: 2, hours: 1, warmupMin: 0, rules: { packFlow: "handled" } },
    hidden: {
      seeds: [403, 404],
      commands: [
        { atMin: 15, type: "disrupt", value: { kind: "burst", amount: 2 } },
        { atMin: 22, type: "disrupt", value: { kind: "lag", amount: 90, minutes: 15 } },
      ],
      debrief: "15분에 웨이브 2건이 추가 방출되었고, 22분부터 15분간 WMS 확정이 90초 지연되었습니다.",
    },
  },
  {
    id: "field-pda",
    title: "현장 PDA·상단 보충 운영",
    role: "operator",
    briefing: "실물 바코드 PDA 판독과 상단 랙 두 번 승강이 켜진 현장 조건입니다. 인원과 규칙(자율 이동 포함)을 조합해 출고와 대기를 균형 있게 맞추세요.",
    constraints: { minPickers: 3, maxPickers: 6, minPackers: 2, maxPackers: 4, maxCost: 840, hours: 1 },
    targets: { minOrdersShipped: 12, maxWaitPct: 30, maxShortPct: 30 },
    baseline: { strategy: "RANDOM", pickers: 4, packers: 2, hours: 1, warmupMin: 0, rules: { packFlow: "handled", scanRule: "physical", liftRule: "two-stop" } },
    hidden: {
      seeds: [405, 406],
      commands: [{ atMin: 20, type: "disrupt", value: { kind: "stock", amount: 8, minutes: 15 } }],
      debrief: "20분부터 15분간 일부 SKU 실물 재고 불일치가 발생했습니다.",
    },
  },
];

const byId = new Map(SCENARIOS.map((s) => [s.id, s]));
const costOf = (pickers, packers) => pickers * PICKER_COST + packers * PACKER_COST;

function publicView(s) {
  return {
    id: s.id,
    title: s.title,
    role: s.role,
    briefing: s.briefing,
    constraints: { ...s.constraints, pickerCost: PICKER_COST, packerCost: PACKER_COST },
    targets: { ...s.targets },
    baselineStaffing: { pickers: s.baseline.pickers, packers: s.baseline.packers, cost: costOf(s.baseline.pickers, s.baseline.packers) },
    allowedRules: {
      ...Object.fromEntries(Object.entries(WORK_RULES).map(([k, v]) => [k, Object.keys(v)])),
      facePolicy: ["original", "recorded-first"],
      moveRule: ["original", "autonomous", "autonomous-styles"],
    },
  };
}

function validateDecision(s, d) {
  const c = s.constraints;
  const pickers = d.pickers ?? s.baseline.pickers;
  const packers = d.packers ?? s.baseline.packers;
  if (!Number.isInteger(pickers) || pickers < c.minPickers || pickers > c.maxPickers)
    throw Error(`pickers must be between ${c.minPickers} and ${c.maxPickers}`);
  if (!Number.isInteger(packers) || packers < c.minPackers || packers > c.maxPackers)
    throw Error(`packers must be between ${c.minPackers} and ${c.maxPackers}`);
  const cost = costOf(pickers, packers);
  if (cost > c.maxCost) throw Error(`staffing cost ${cost} exceeds budget ${c.maxCost}`);
  return { pickers, packers, cost, rules: d.rules || {}, ...(d.policy ? { policy: d.policy } : {}) };
}

function scoreRun(metrics, targets) {
  const shipped = metrics.ordersShipped?.mean ?? 0;
  const waitPct = metrics.waitPct?.mean ?? 100;
  const shortPct = metrics.shortPct?.mean ?? 100;
  const checks = {
    ordersShipped: { value: shipped, target: `>= ${targets.minOrdersShipped}`, met: shipped >= targets.minOrdersShipped },
    waitPct: { value: waitPct, target: `<= ${targets.maxWaitPct}`, met: waitPct <= targets.maxWaitPct },
    shortPct: { value: shortPct, target: `<= ${targets.maxShortPct}`, met: shortPct <= targets.maxShortPct },
  };
  const metCount = Object.values(checks).filter((x) => x.met).length;
  const score = Math.round((metCount / 3) * 100);
  const grade = metCount === 3 ? "pass" : metCount >= 2 ? "partial" : "fail";
  return { score, grade, checks };
}

module.exports = [{
  name: "training",
  description: "Training mode: list operational scenarios (with hidden evaluation disturbances) or evaluate a learner's staffing/rule decision against the baseline.",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      scenario: { type: "string", description: "Scenario id to evaluate; omit to list available scenarios without revealing hidden disturbances." },
      decision: {
        type: "object",
        additionalProperties: false,
        properties: {
          pickers: { type: "integer", minimum: 1, maximum: 8 },
          packers: { type: "integer", minimum: 1, maximum: 8 },
          policy: { type: "string", enum: ["shipped", "frozen-shortest"] },
          rules: {
            type: "object",
            additionalProperties: false,
            properties: {
              facePolicy: { type: "string", enum: ["original", "recorded-first"] },
              batchRule: { type: "string" },
              assignRule: { type: "string" },
              refillRule: { type: "string" },
              packRule: { type: "string" },
              countRule: { type: "string" },
              moveRule: { type: "string", enum: ["original", "autonomous", "autonomous-styles"] },
            },
          },
        },
      },
    },
  },
  async run(input, ctx) {
    if (!input.scenario) {
      return { scenarios: SCENARIOS.map(publicView), note: "Evaluation seeds and disturbance timings are hidden until a decision is submitted." };
    }
    const s = byId.get(input.scenario);
    if (!s) throw Error(`unknown training scenario "${input.scenario}". Available: ${SCENARIOS.map((x) => x.id).join(", ")}`);
    const dec = validateDecision(s, input.decision || {});
    const baseTrial = { ...s.baseline, commands: s.hidden.commands };
    const learnerTrial = patch(baseTrial, {
      pickers: dec.pickers,
      packers: dec.packers,
      ...(dec.policy ? { policy: dec.policy } : {}),
      rules: { ...s.baseline.rules, ...dec.rules },
    });
    const arms = [{ name: "baseline", trial: baseTrial }, { name: "learner", trial: learnerTrial }];
    const { version, records, arms: ran } = await runArms(arms, s.hidden.seeds, ctx);
    const rows = compare(ran, s.hidden.seeds);
    const baseRow = rows[0], learnerRow = rows[1];
    const baseEval = scoreRun(baseRow.metrics, s.targets);
    const learnerEval = scoreRun(learnerRow.metrics, s.targets);
    return finish("training", input, {
      scenario: publicView(s),
      decision: dec,
      evaluation: learnerEval,
      baselineEvaluation: baseEval,
      comparison: rows,
      debrief: {
        message: s.hidden.debrief,
        seeds: s.hidden.seeds,
        commands: s.hidden.commands,
      },
    }, records, version);
  },
}];
