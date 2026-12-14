const { parkingPlan } = require("./parking");

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step) {
  const cur = grid.classify(x, z);
  const dest = grid.classify(goal.x, goal.z);
  const narrow = cur.kind === "aisle" || dest.kind === "aisle";
  const aisle = grid.aisles.get(dest.aisleId);
  const vehicle = aisle && (aisle.forklift || aisle.forkliftWaiters.size);
  const opposed = aisle && aisle.pickers.size && !aisle.pickers.has(id) &&
    (aisle.mode === "uturn" || aisle.dir !== Math.sign(goal.x-x));
  // A turning picker may be just outside the corridor classifier when the
  // lock closes. Clear the approach there too or both parties wait forever.
  if (!queue && (cur.kind === "corridor" || (vehicle && cur.kind === "open")) && (vehicle || opposed)) {
    const side = z < dest.cz ? -1 : 1;
    const rank = peers.filter(p => !p.vehicle && p.id < id && Math.abs(p.x-x)<1 &&
      Math.abs(p.z-dest.cz)<5 && (p.z<dest.cz ? -1 : 1) === side).length;
    const refuge = { x, z: dest.cz + side*((vehicle ? 3.55 : 1.3)+rank*1.05) };
    const m = grid.motion.step({id,x,z,cart:true,narrow:true}, [], refuge, dt, speed);
    const blocker = aisle.forklift || aisle.forkliftWaiters.values().next().value || aisle.pickers.values().next().value;
    grid.recordWait(id, m.nx, m.nz, dt, blocker, vehicle ? "clear vehicle approach" : "give way at aisle end");
    return { ...m, yielding: true };
  }
  const state = grid.motion.state(id);
  if (state.park && (!route || step > state.park.exit)) state.park = null;
  if (route && !state.park && dest.kind === "aisle" && cur.kind === "corridor") {
    state.park = parkingPlan(route, step);
  }
  const onFoot = Boolean(state.park);
  const neighbours = onFoot ? peers.concat({ ...state.park, parked:true, vx:0, vz:0 }) : peers;
  const result = grid.motion.step({ id, x, z, narrow, cart: !onFoot, queue }, neighbours, goal, dt, speed);
  if (cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = [grid.lcX, grid.ccX, grid.rcX].reduce((a,b) => Math.abs(a-x) < Math.abs(b-x) ? a : b);
    result.nx = Math.max(cx-.55, Math.min(cx+.55, result.nx));
  }
  return result;
}

module.exports = { routeStep };
