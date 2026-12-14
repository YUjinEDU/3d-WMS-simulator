const { sharesFloor } = require("./vehicles");
const { parkingPlan } = require("./parking");

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step) {
  const cur = grid.classify(x, z);
  const dest = grid.classify(goal.x, goal.z);
  const narrow = cur.kind === "aisle" || dest.kind === "aisle";
  const state = grid.motion.state(id);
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
    const blocker = aisle.forklift || aisle.forkliftWaiters.values().next().value || aisle.pickers.values().next().value;
    // Keep the entire turn clear, including the truck's approach from a
    // neighbouring aisle. A refuge measured from the drop alone can block it.
    const truck = vehicle && peers.find(p => p.id === blocker);
    let edge = dest.cz;
    if (truck && truck.path) {
      for (let i = 0; i < truck.path.length; i++) {
        const pt = truck.path[i];
        if (Math.abs(pt.x-x) < 2 && side*(pt.z-edge) > 0) edge = pt.z;
      }
    }
    state.entry = { x, z: dest.cz };
    const refuge = { x, z: edge + side*((vehicle ? 3.55 : 1.3)+rank*1.18) };
    const m = grid.motion.step({id,x,z,cart:true,narrow:true}, [], refuge, dt, speed);
    // Stay within the corridor while turning into a refuge.
    if (cur.kind === "corridor" && grid.classify(m.nx,m.nz).kind !== "corridor") m.nx = x;
    grid.recordWait(id, m.nx, m.nz, dt, blocker, vehicle ? "clear vehicle approach" : "give way at aisle end");
    return { ...m, yielding: true };
  }
  // Rejoin through the aisle mouth instead of cutting across the rack
  // between the waiting bay and the first pick.
  if (state.entry && !queue && Math.abs(z - state.entry.z) > .1) {
    return grid.motion.step({id,x,z,cart:true,narrow:true}, [], state.entry, dt, speed);
  }
  state.entry = null;
  if (state.park && (!route || step > state.park.exit)) state.park = null;
  if (route && !state.park && dest.kind === "aisle" && cur.kind === "corridor") {
    state.park = parkingPlan(route, step);
  }
  const onFoot = Boolean(state.park);
  if (cur.aisleId) peers = peers.filter(p => !p.vehicle || sharesFloor(grid, cur, p));
  const neighbours = onFoot ? peers.concat({ ...state.park, parked:true, vx:0, vz:0 }) : peers;
  const result = grid.motion.step({ id, x, z, narrow, cart: !onFoot, queue }, neighbours, goal, dt, speed);
  if (cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = [grid.lcX, grid.ccX, grid.rcX].reduce((a,b) => Math.abs(a-x) < Math.abs(b-x) ? a : b);
    result.nx = Math.max(cx-.55, Math.min(cx+.55, result.nx));
  }
  return result;
}

module.exports = { routeStep };
