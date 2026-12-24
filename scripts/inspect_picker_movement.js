// Observe one model instance without changing its decisions.
const { create } = require("./session");

const sim = create({
  strategy: "RANDOM", pickers: 8, packers: 4, forklifts: 2,
  seed: 9173, stockSeed: 9173, rngMode: "isolated", dispatchPolicy: "shipped",
  freezePlan: false, fifoBatch: false, settings: {}
});
const grid = sim.traffic;
const motion = grid.motion;
const step = motion.step;
const inside = p => grid.aisleIdAt(p.x, p.z) === "L:9";
const dt = 0.25;
const counts = { cartCalls: 0, narrowCalls: 0, targetsSelected: 0, sharedSeconds: 0, queuedPickerSeconds: 0 };

motion.step = function (agent, ...args) {
  const before = this.overtakes;
  const result = step.call(this, agent, ...args);
  if (agent.cart && /^P\d+$/.test(agent.id) && inside(agent)) {
    counts.cartCalls++;
    if (agent.narrow) counts.narrowCalls++;
    counts.targetsSelected += this.overtakes - before;
  }
  return result;
};

for (let i = 0; i < 3600 / dt; i++) {
  sim.step(dt);
  let active = 0;
  for (const p of sim.pickers) {
    if (!p.active || !inside(p)) continue;
    active++;
    if (p.isBlocked && /^queued\b/.test(p.blockedReason)) counts.queuedPickerSeconds += dt;
  }
  if (active >= 2) counts.sharedSeconds += dt;
}
console.log(counts);
