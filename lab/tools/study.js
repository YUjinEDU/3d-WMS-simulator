"use strict";
// P20 to P24: benchmark a policy, explain waits, find capacity, branch futures, search settings.
const fs = require("node:fs");
const path = require("node:path");
const { freeze, engineCommand, checkSeed, sha, TRIAL_SCHEMA, TICKS_PER_MIN } = require("../lib/spec");
const { validate } = require("../../src/core/session/recording");
const { versions } = require("../lib/engine");
const { loadUserPolicy } = require("../lib/policy");
const { runTrials } = require("../lib/trials");
const { compare, verdict, GOOD, METRICS } = require("../lib/compare");
const { patch, runArms, finish, oneSeed, SEEDS } = require("../lib/experiment");
const { mean, round, generator } = require("../lib/stats");
const store = require("../lib/store");
const { readTrial } = require("./run");

// ---------------------------------------------------------------- P20
const checkPolicy = {
  name: "check_policy", description: "Load a policy file and let it decide in a 20 minute run: does it start, what does it see, how often does it leave the shortest route.", readOnly: true,
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: { file: { type: "string" } } },
  async run({ file }, ctx) {
    const frozen = freeze({ policy: { file }, hours: 1 / 3 }, ctx.baseDir), source = frozen.inputs[frozen.job.policy.source];
    const { policy } = loadUserPolicy(source, frozen.job.policy.file), { records: [r] } = await runTrials([frozen], ctx);
    if (r.status === "error") throw Error(r.error);
    return { name: policy.name, observation: policy.level, decisions: r.policy.decisions, notShortest: r.policy.notShortest, status: r.status, trial: r.key,
      note: "The policy receives copies of issued plans and candidate routes, never stock, positions or aisle occupancy." };
  },
};

// ---------------------------------------------------------------- P21
const BENCHMARKS = path.join(__dirname, "../benchmarks");
const benchmark = {
  name: "benchmark", description: "Run versioned test cases with fixed seeds for your entry (policy, rules) against the reference, paired seed by seed.",
  schema: { type: "object", additionalProperties: false, properties: { version: { type: "string", pattern: "^v\\d+$" }, cases: { type: "array", minItems: 1, items: { type: "string" } },
    entry: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", maxLength: 60 }, policy: TRIAL_SCHEMA.properties.policy, rules: { type: "object" } } } } },
  async run(input, ctx) {
    const { version = "v1", entry, cases } = input, file = path.join(BENCHMARKS, version + ".json"), text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"), suite = JSON.parse(text);
    const chosen = suite.cases.filter((c) => !cases || cases.includes(c.id)), unknown = (cases || []).filter((id) => !suite.cases.some((c) => c.id === id));
    if (unknown.length) throw Error(`no case ${unknown.join(", ")} in ${version}. Cases: ${suite.cases.map((c) => c.id).join(", ")}`);
    const frozen = [], change = entry && freeze({ ...(entry.policy && { policy: entry.policy }), ...(entry.rules && { rules: entry.rules }) }, ctx.baseDir);
    for (const c of chosen) for (const seed of c.seeds) {
      const base = freeze({ ...c.trial, seed }, BENCHMARKS);
      frozen.push(base);
      if (entry) frozen.push({ inputs: { ...base.inputs, ...change.inputs }, job: { ...base.job, ...(entry.policy && { policy: change.job.policy }), rules: { ...base.job.rules, ...change.job.rules } } });
    }
    const { version: made, records } = await runTrials(frozen, ctx), step = entry ? 2 : 1;
    let at = 0;
    const rows = chosen.map((c) => {
      const part = records.slice(at, at += c.seeds.length * step), arms = compare([{ name: "reference", records: part.filter((_, i) => i % step === 0) },
        ...(entry ? [{ name: entry.name, records: part.filter((_, i) => i % step === 1) }] : [])], c.seeds, [...new Set([c.primary, ...suite.alsoReport])]);
      const [ref, own] = arms.map((a) => a.metrics[c.primary]), ratio = own && ref?.mean && own.mean ? (GOOD[c.primary] > 0 ? own.mean / ref.mean : ref.mean / own.mean) : null;
      const complete = arms.every((a) => !a.failed && !a.stuck && a.metrics[c.primary] && !a.metrics[c.primary].missing);
      return { case: c.id, question: c.question, primary: c.primary, reference: ref?.mean ?? null, ...(entry && { entry: own?.mean ?? null, reading: verdict(own?.change ?? { better: 0, worse: 0 }), score: complete ? round(100 * ratio, 1) : null }), settings: arms };
    });
    const scores = rows.map((r) => r.score);
    return finish("benchmark", input, { benchmark: `${suite.name} ${suite.version}`, definition: sha(text).slice(0, 16), cases: rows,
      ...(entry && { score: scores.every((s) => s !== null) ? round(Math.exp(mean(scores.map(Math.log))), 1) : null, scoreMeans: "100 is the reference; geometric mean of the cases, higher is better. Empty when any run got stuck, failed or left its primary metric open." }),
      repeatWith: { command: "node lab/cli.js benchmark input.json", input, note: "put input in input.json, beside the policy file" } }, records, made);
  },
};

// ---------------------------------------------------------------- P22
const pct = (x, of) => (of > 0 ? round((100 * x) / of, 1) : 0);
const spread = (values) => { const m = mean(values); return m > 0 ? { mostToMean: round(Math.max(...values) / m), variation: round(Math.sqrt(mean(values.map((v) => (v - m) ** 2))) / m) } : null; };
const explain = {
  name: "explain", description: "Why was there waiting in a saved trial, who held up whom, how long were the chains, and how evenly did the work fall.", readOnly: true,
  schema: { type: "object", additionalProperties: false, required: ["trial"], properties: { trial: { type: "string" }, top: { type: "integer", minimum: 1, maximum: 50 } } },
  run({ trial, top = 5 }) {
    const r = readTrial(trial), { waits, workload } = r.evidence, people = workload.pickers;
    const share = (rows) => rows.slice(0, top).map((x) => ({ ...x, sharePct: pct(x.seconds, waits.totalSec) }));
    const ends = {};
    for (const c of waits.chains) ends[c.end] = (ends[c.end] || 0) + 1;
    return {
      trial, status: r.status, stuck: r.stuck, metrics: r.metrics,
      waits: { totalMin: round(waits.totalSec / 60, 1), causes: share(waits.byCause), places: share(waits.byZone), heldUpBy: share(waits.byBlocker), whoForWhom: share(waits.edges) },
      chains: { waitsOver30s: waits.chainCount, longest: waits.chains.slice(0, top).map((c) => ({ atMin: c.atMin, zone: c.zone, path: c.path.join(" -> "), end: c.end })), endsAmongLongest: ends,
        reading: 'Read "A -> B -> C" as A waits for B, B waits for C. free: the last one is working, so its task sets the pace. cycle: they wait for each other. unrecorded: the engine names no blocker.' },
      workload: { pickers: people, lines: people.length > 1 ? spread(people.map((p) => p.lines)) : null, linesPerActiveHour: people.length > 1 ? spread(people.map((p) => p.linesPerActiveHour)) : null, packers: workload.packers,
        reading: "speedFactor is the walking and handling pace the model drew for each person. Compare linesPerActiveHour with it before calling the work uneven." },
      limits: ["These are the engine's own wait records: who was in the way, not why they were there.", "Removing a cause can move the wait elsewhere. Test it with run or futures."],
    };
  },
};

const slope = (points) => { const mx = mean(points.map((p) => p[0])), my = mean(points.map((p) => p[1])), d = points.reduce((n, [x]) => n + (x - mx) ** 2, 0); return d ? points.reduce((n, [x, y]) => n + (x - mx) * (y - my), 0) / d : 0; };
const capacity = {
  name: "capacity", description: "Raise the order rate step by step and find where the backlog starts to grow, for one or several picker counts.",
  schema: { type: "object", additionalProperties: false, required: ["linesPerHour"], properties: { name: { type: "string" }, trial: TRIAL_SCHEMA, seeds: SEEDS,
    linesPerHour: { type: "array", minItems: 2, maxItems: 12, items: { type: "number", minimum: 1, maximum: 5000 }, description: "Order rates to try" },
    pickers: { type: "array", minItems: 1, maxItems: 8, items: { type: "integer", minimum: 1, maximum: 8 }, description: "Picker counts to try (the trial's own)" } } },
  async run(input, ctx) {
    const trial = { hours: 3, warmupMin: 30, ...oneSeed(input.trial), stopWhenDone: false }, seeds = input.seeds ?? [1, 2, 3], loads = [...new Set(input.linesPerHour)].sort((a, b) => a - b), staff = [...new Set(input.pickers ?? [trial.pickers ?? 6])].sort((a, b) => a - b);
    if (trial.release) throw Error("capacity sets the release rate itself; leave release out of the trial");
    if (trial.hours * 60 - trial.warmupMin < 60) throw Error("capacity needs at least 60 min after the warm-up to see a trend");
    const { version, records, arms } = await runArms(staff.flatMap((pickers) => loads.map((linesPerHour) => ({ name: `${pickers}/${linesPerHour}`, trial: { ...trial, pickers, release: { mode: "rate", linesPerHour } } }))), seeds, ctx);
    const rows = arms.map((arm, i) => {
      const load = loads[i % loads.length], each = arm.records.map((r) => {
        if (r.status === "error") return { ok: false, error: r.error };
        const kept = r.backlog.map(([released, picked, short], m) => [(m + 1) / 60, released - picked - short, released]).filter(([h]) => h * 60 >= trial.warmupMin);
        const offered = (kept.at(-1)[2] - kept[0][2]) / (kept.at(-1)[0] - kept[0][0]), growth = slope(kept);
        if (kept.at(-1)[2] < load * trial.hours * 0.9) return { ok: false, error: "the orders ran out before the end of the run; give more orders or fewer hours" };
        return { ok: r.status === "ok" && growth <= Math.max(0.05 * load, 12), growth, offered, end: r.metrics.backlogLines, stuck: r.status === "stuck" };
      });
      const good = each.filter((e) => !e.error), avg = (k) => (good.length ? round(mean(good.map((e) => e[k])), 1) : null), sound = arm.records.filter((r) => r.status !== "error");
      return { pickers: staff[Math.floor(i / loads.length)], linesPerHour: load, keepsUp: each.every((e) => e.ok), seedsKeepingUp: each.filter((e) => e.ok).length, backlogGrowthPerHour: avg("growth"), backlogAtEnd: avg("end"),
        servedPerHour: sound.length ? round(mean(sound.map((r) => r.metrics.linesPerHour)), 1) : null, waitPct: sound.length ? round(mean(sound.map((r) => r.metrics.waitPct ?? 0)), 1) : null, shortPct: sound.length ? round(mean(sound.map((r) => r.metrics.shortPct ?? 0)), 1) : null,
        packersBusyPct: sound.length ? round(mean(sound.map((r) => mean(r.evidence.workload.packers.map((p) => (100 * p.busyMin) / (r.endTick / TICKS_PER_MIN))))), 1) : null, errors: [...new Set(each.map((e) => e.error).filter(Boolean))] };
    });
    const found = staff.map((pickers) => {
      const own = rows.filter((r) => r.pickers === pickers), broken = own.findIndex((r) => r.errors.length), fail = own.findIndex((r) => !r.keepsUp), later = fail >= 0 && own.slice(fail).some((r) => r.keepsUp);
      return { pickers, keepsUpAt: fail < 0 ? own.at(-1).linesPerHour : fail ? own[fail - 1].linesPerHour : null, fallsBehindAt: fail < 0 ? null : own[fail].linesPerHour,
        reading: broken >= 0 && broken <= (fail < 0 ? Infinity : fail) ? "not decided: some runs failed, see errors" : fail < 0 ? "keeps up at every rate tried; try higher rates" : !fail ? "falls behind at every rate tried; try lower rates" :
          `the threshold lies between these two rates${later ? "; a higher rate kept up again, so it is not sharp" : ""}` };
    });
    return finish("capacity", input, { threshold: found, rates: rows, rule: "Keeps up: on every seed the backlog of released, unpicked lines grows by no more than 5% of the rate (at least 12 lines) per hour after the warm-up, and no run gets stuck. Short lines count as handled, so read shortPct too." }, records, version);
  },
};

// ---------------------------------------------------------------- P23
// A run saved in the browser says the same as a trial; only its order of commands and hidden-tab periods are its own.
function fromBrowser(file, ctx) {
  const now = versions(), run = validate(JSON.parse(fs.readFileSync(path.resolve(ctx.baseDir, file), "utf8")), now), i = run.initial;
  if (i.rngMode !== "isolated" || i.freezePlan || i.fifoBatch) throw Error("this browser run uses study switches (legacy random numbers, frozen plans or fifo batches) that the lab does not carry over");
  const { autoRelease = true, ...rules } = i.settings, { job } = freeze({ strategy: i.strategy, pickers: i.pickers, packers: i.packers, forklifts: i.forklifts, rules, policy: i.dispatchPolicy, seed: 1 });
  return { checkpoint: run.result, endTick: run.endTick, job: { ...job, seed: i.seed, stockSeed: i.stockSeed, release: { mode: autoRelease ? "asap" : "manual" }, commands: run.commands, endTick: run.endTick } };
}
const futures = {
  name: "futures", description: "Go back to a moment of a saved trial or browser run and let several futures unfold from exactly that state: other staffing, rules, disturbances, or only other luck.",
  schema: { type: "object", additionalProperties: false, required: ["futures"], properties: { name: { type: "string" }, trial: { type: "string", description: "Saved trial id" }, browserFile: { type: "string", description: "or a run file saved in the browser" },
    atMin: { type: "number", minimum: 0, description: "The moment to branch (the end of the run)" }, minutes: { type: "number", minimum: 1, maximum: 600, description: "How far to look ahead (60)" },
    luck: { type: "array", minItems: 1, maxItems: 20, items: { type: "integer", minimum: 0, maximum: 15000 }, description: "Repeat every future with these fresh random seeds after the branch; leave out to keep the recorded luck" },
    futures: { type: "array", minItems: 1, maxItems: 10, items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string" }, commands: { type: "array", items: { type: "object", additionalProperties: false, required: ["type"],
      properties: { afterMin: { type: "number", minimum: 0 }, type: { enum: ["pickers", "packers", "settings", "disrupt", "release"] }, value: {} } } } } } } } },
  async run(input, ctx) {
    if (!input.trial === !input.browserFile) throw Error("give either trial or browserFile");
    const base = input.trial ? readTrial(input.trial) : fromBrowser(input.browserFile, ctx), now = versions();
    if (input.trial && JSON.stringify(base.versions) !== JSON.stringify(now)) throw Error("that trial was made by another version of the engine or lab, so its past cannot be rebuilt here");
    if (base.job.fork) throw Error("that trial is itself a future; branch from the trial it came from");
    const tick = input.atMin === undefined ? base.endTick : Math.round(input.atMin * TICKS_PER_MIN), minutes = input.minutes ?? 60;
    if (tick > base.endTick) throw Error(`the run ended at ${round(base.endTick / TICKS_PER_MIN, 1)} min`);
    const luck = input.luck ?? [null], prefix = base.job.commands.filter((c) => c.tick <= tick), list = [{ name: "as it was going" }, ...input.futures];
    const inputs = store.readInputs(base.job), frozen = list.flatMap((f) => luck.map((reseed) => ({ inputs, job: { ...base.job, stopWhenDone: false, warmupTick: 0, commands: prefix, endTick: tick + Math.round(minutes * TICKS_PER_MIN),
      fork: { tick, reseed: reseed === null ? null : checkSeed("luck", reseed), commands: (f.commands || []).map(({ afterMin = 0, type, value }) => {
        if (afterMin >= minutes) throw Error(`${f.name}: afterMin must be below ${minutes}`);
        const c = engineCommand({ atMin: afterMin, type, value });
        return { ...c, tick: c.tick + tick, ...(c.type === "disrupt" && { value: { ...c.value, start: c.value.start + tick, ...(c.value.end !== undefined && { end: c.value.end + tick }) } }) };
      }).sort((a, b) => a.tick - b.tick) } } })));
    const { version, records } = await runTrials(frozen, ctx), sound = records.filter((r) => r.status !== "error"), states = new Set(sound.map((r) => r.fork.state));
    const atEnd = tick === base.endTick; // then the branch can also be held against what was saved
    if (states.size > 1 || (atEnd && sound.some((r) => JSON.stringify(r.fork.checkpoint) !== JSON.stringify(base.checkpoint)))) throw Error("the futures did not start from the recorded state; nothing was compared");
    const arms = list.map((f, i) => ({ name: f.name, records: records.slice(i * luck.length, (i + 1) * luck.length) })), rows = compare(arms, luck);
    return finish("futures", input, { branchedAtMin: round(tick / TICKS_PER_MIN, 2), minutes, sharedState: [...states][0] ?? null, checked: "Every future was replayed from the start and had this same state at the branch" + (atEnd ? ", and it matches the end of the saved run." : "."),
      settings: rows, note: "Metrics count only what happened after the branch. " + (input.luck ? "Luck changes task times and errors after the branch; stock, people's pace and already drawn times stay." : "One recorded luck: a difference here is one possible outcome. Add luck to see how firm it is.") }, records, version);
  },
};

// ---------------------------------------------------------------- P24
const DECISIONS = ["trolleyPoolSize", "parcelCageCapacity", "supplyCartonsInit", "supplyPalletsInit"];
const TOP = ["pickers", "packers", "forklifts", "strategy", "policy"], METRIC = { enum: METRICS };
function setPath(change, key, value) {
  const [group, field] = key.split(".");
  if (!field) { if (!TOP.includes(group)) throw Error(`space: ${key} cannot be searched. Use ${TOP.join(", ")}, rules.<rule>, layout.<parameter> or parameters.<${DECISIONS.join("|")}>`); change[group] = value; }
  else if (!["rules", "layout", "parameters"].includes(group)) throw Error(`space: unknown group ${group}`);
  else if (group === "parameters" && !DECISIONS.includes(field)) throw Error(`space: ${key} describes how people and machines work; it is an assumption, not something a manager can choose. Fit it with the observed tool`);
  else (change[group] ??= {})[field] = value;
}
const stressCases = (hours) => { const atMin = round(hours * 20, 1), minutes = Math.min(30, hours * 20); return [
  { name: "picker P1 called away", commands: [{ atMin, type: "disrupt", value: { kind: "picker", target: "P1", minutes } }] },
  { name: "reach truck FL1 breaks down", commands: [{ atMin, type: "disrupt", value: { kind: "forklift", target: "FL1", minutes } }] },
  { name: "WMS does not answer", commands: [{ atMin, type: "disrupt", value: { kind: "wms", minutes: Math.min(10, minutes) } }] },
  { name: "three waves at once", commands: [{ atMin, type: "disrupt", value: { kind: "burst", amount: 3 } }] }]; };

const optimize = {
  name: "optimize", description: "Search staffing, rules, policies or layout within limits. Keeps the best trade-offs, then judges them on seeds and disturbances the search never saw.",
  schema: { type: "object", additionalProperties: false, required: ["space", "objectives"], properties: { name: { type: "string" }, trial: TRIAL_SCHEMA,
    space: { type: "object", description: 'Values to try, e.g. {"pickers": [4,5,6], "rules.packRule": ["original","due-first"]}', additionalProperties: { type: "array", minItems: 2, maxItems: 12 } },
    objectives: { type: "array", minItems: 1, maxItems: 3, items: METRIC, description: "Metrics to improve, each in its good direction" },
    constraints: { type: "array", maxItems: 10, items: { type: "object", additionalProperties: false, required: ["metric"], properties: { metric: METRIC, max: { type: "number" }, min: { type: "number" } } }, description: "Must hold on every seed" },
    budget: { type: "integer", minimum: 2, maximum: 200, description: "Most settings to try (24)" }, trainSeeds: SEEDS, heldOutSeeds: SEEDS, searchSeed: { type: "integer", minimum: 0 },
    stress: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["name", "commands"], properties: { name: { type: "string" }, commands: TRIAL_SCHEMA.properties.commands } }, description: "Disturbances for the finalists; [] for none (four built-in ones)" } } },
  async run(input, ctx) {
    const { space, objectives, constraints = [], budget = 24, trainSeeds = [1, 2, 3], heldOutSeeds = [101, 102, 103, 104, 105], searchSeed = 1 } = input, trial = { hours: 2, ...oneSeed(input.trial) }, keys = Object.keys(space);
    if (!keys.length) throw Error("space is empty");
    if (new Set(objectives).size !== objectives.length) throw Error("objectives must differ");
    if (trainSeeds.some((s) => heldOutSeeds.includes(s))) throw Error("heldOutSeeds must not contain a training seed");
    for (const c of constraints) if (c.max === undefined && c.min === undefined) throw Error(`constraint on ${c.metric} needs max or min`);
    const size = keys.reduce((n, k) => n * space[k].length, 1), rand = generator(searchSeed), tried = new Map(), records = [];
    const settingOf = (idx) => Object.fromEntries(keys.map((k, i) => [k, space[k][idx[i]]])), changeOf = (idx) => { const c = {}; keys.forEach((k, i) => setPath(c, k, space[k][idx[i]])); return c; };
    let version;
    const judge = (recs) => {
      const sound = recs.every((r) => r.status === "ok"), value = (m) => recs.map((r) => r.metrics?.[m]);
      const broken = constraints.filter((c) => value(c.metric).some((x) => x === null || x === undefined || x > (c.max ?? Infinity) || x < (c.min ?? -Infinity))).map((c) => c.metric);
      const goals = objectives.map((m) => (sound && value(m).every((x) => x !== null) ? round(mean(value(m)), 3) : null));
      return { feasible: sound && !broken.length && !goals.includes(null), broken, stuckOrFailed: recs.filter((r) => r.status !== "ok").length, goals, errors: [...new Set(recs.map((r) => r.error).filter(Boolean))] };
    };
    const evaluate = async (list) => {
      const fresh = [...new Map(list.map((idx) => [idx.join(), idx])).values()].filter((idx) => !tried.has(idx.join())).slice(0, budget - tried.size);
      const done = await runArms(fresh.map((idx) => ({ name: idx.join(), trial: patch(trial, changeOf(idx)) })), trainSeeds, ctx);
      version ??= done.version;
      if (JSON.stringify(done.version) !== JSON.stringify(version)) throw Error("the engine changed during the search; run it again");
      records.push(...done.records);
      done.arms.forEach((arm, i) => tried.set(arm.name, { idx: fresh[i], setting: settingOf(fresh[i]), ...judge(arm.records) }));
    };
    const better = (a, b) => objectives.every((m, i) => (a.goals[i] - b.goals[i]) * GOOD[m] >= 0) && objectives.some((m, i) => (a.goals[i] - b.goals[i]) * GOOD[m] > 0);
    const front = () => { const ok = [...tried.values()].filter((t) => t.feasible); return ok.filter((a) => !ok.some((b) => better(b, a))); };
    if (size <= budget) {
      let all = [[]];
      for (const k of keys) all = all.flatMap((p) => space[k].map((_, i) => [...p, i]));
      await evaluate(all);
    } else {
      const random = (n) => { const out = new Map(); for (let g = 0; out.size < n && g < n * 200; g++) { const idx = keys.map((k) => Math.floor(rand() * space[k].length)); if (!tried.has(idx.join())) out.set(idx.join(), idx); } return [...out.values()]; };
      await evaluate(random(Math.ceil(budget / 2)));
      while (tried.size < budget) { // one step away from the best so far; when those are used up, somewhere new
        const near = front().flatMap((t) => keys.flatMap((k, i) => [-1, 1].map((d) => t.idx.map((x, j) => (j === i ? x + d : x))).filter((idx) => idx[i] >= 0 && idx[i] < space[k].length))).filter((idx) => !tried.has(idx.join()));
        const next = near.length ? near : random(Math.min(5, budget - tried.size));
        if (!next.length) break;
        await evaluate(next);
      }
    }
    // Finalists: at most five, spread along the first objective.
    const best = front().sort((a, b) => (b.goals[0] - a.goals[0]) * GOOD[objectives[0]]), pick = best.length <= 5 ? best : [0, 1, 2, 3, 4].map((i) => best[Math.round((i * (best.length - 1)) / 4)]);
    const finalists = [{ name: "current setting", trial, train: null }, ...pick.map((t, i) => ({ name: `option ${i + 1}`, trial: patch(trial, changeOf(t.idx)), train: t }))];
    const shown = [...new Set([...objectives, ...constraints.map((c) => c.metric)])], held = await runArms(finalists, heldOutSeeds, ctx), rows = compare(held.arms, heldOutSeeds, shown);
    const stress = input.stress ?? stressCases(trial.hours), stressSeeds = heldOutSeeds.slice(0, 3);
    const hit = await runArms(stress.flatMap((s) => finalists.map((f) => ({ name: f.name, trial: { ...f.trial, commands: [...(f.trial.commands || []), ...s.commands] } }))), stressSeeds, ctx);
    records.push(...held.records, ...hit.records);
    if ([held.version, hit.version].some((v) => JSON.stringify(v) !== JSON.stringify(version))) throw Error("the engine changed during the search; run it again");
    return finish("optimize", input, {
      searched: { possible: size, tried: tried.size, complete: tried.size === size, feasible: [...tried.values()].filter((t) => t.feasible).length, onFrontier: best.length },
      options: finalists.map((f, i) => ({ name: f.name, setting: f.train?.setting ?? null, onTrainingSeeds: f.train ? Object.fromEntries(objectives.map((m, k) => [m, f.train.goals[k]])) : null, onUnseenSeeds: Object.fromEntries(shown.map((m) => [m, rows[i].metrics[m]?.mean ?? null])),
        limitsHoldOnUnseenSeeds: judge(held.arms[i].records).feasible, broken: judge(held.arms[i].records).broken })),
      unseen: rows, stress: stress.map((s, k) => ({ name: s.name, options: compare(hit.arms.slice(k * finalists.length, (k + 1) * finalists.length), stressSeeds, shown).map((r, i) => ({ name: r.name, limitsHold: judge(hit.arms[k * finalists.length + i].records).feasible, stuck: r.stuck, failed: r.failed, ...Object.fromEntries(shown.map((m) => [m, r.metrics[m]?.mean ?? null])) })) })),
      tried: [...tried.values()].map(({ idx, goals, ...t }) => ({ ...t, ...Object.fromEntries(objectives.map((m, i) => [m, goals[i]])) })),
      reading: best.length ? "Judge the options by onUnseenSeeds: the search picked them because they looked good on the training seeds, so those numbers flatter them." : "Nothing met every limit on every training seed. Loosen a limit or widen the space.",
    }, records, version);
  },
};
module.exports = [checkPolicy, benchmark, explain, capacity, futures, optimize];
