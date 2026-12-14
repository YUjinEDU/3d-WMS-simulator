// A short out-and-back spur ends at the same support point. Keep the aisle
// reservation until the picker returns, including during the last hand carry.
function parkingPlan(route, step) {
  const entry = route[step-1];
  if (!entry || entry.stopIndex >= 0 || route[step]?.stopIndex < 0) return null;
  let exit = step;
  while (route[exit]?.stopIndex >= 0) {
    const stop = route[exit++];
    if (exit-step > 3 || stop.z !== entry.z || Math.abs(stop.x-entry.x) > 4) return null;
  }
  if (!route[exit] || route[exit].x !== entry.x || route[exit].z !== entry.z) return null;
  const dir = Math.sign(route[step].x-entry.x);
  if (!dir) return null;
  return {x:entry.x+dir*1.02, z:entry.z-dir*.36, heading:dir>0?0:Math.PI, exit};
}
module.exports = { parkingPlan };
