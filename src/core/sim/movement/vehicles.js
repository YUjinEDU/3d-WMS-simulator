// Rack rows physically separate adjacent picking aisles. Do not brake for
// someone working across a rack, even if their centre is inside the radius.
function sharesFloor(grid, cell, other) {
  if (!cell.aisleId) return true;
  const otherCell = grid.classify(other.x, other.z);
  return !otherCell.aisleId || otherCell.aisleId === cell.aisleId;
}

// WarehouseSim owns the routes and service transitions. Both rendering and
// headless operation consume these positions after each fixed simulation tick.
function advance(grid, agent, goal, speed, dt, people, junction) {
  const motion = grid.motion;
  const cell = grid.classify(agent.x, agent.z);
  const m = motion.step({id:agent.id, x:agent.x, z:agent.z, vehicle:true, junction, cart:undefined, narrow:undefined,
    narrowTurn:undefined, queue:undefined, passThrough:undefined, nextGoal:undefined, inStaging:undefined, load:undefined,
    turning:undefined}, // same keys and order as routeStep.js stepAgent: one hidden class in the kernel
    people.filter(p => sharesFloor(grid, cell, p)), goal, dt, speed);
  agent.x = m.nx;
  agent.z = m.nz;
  agent.heading = -m.heading;
  agent.lastLimiter = m.limiter;
  if (Math.hypot(goal.x-agent.x, goal.z-agent.z) > .10) return false;
  motion.stop(agent.id);
  return true;
}

function drivePath(grid, agent, speed, dt, people) {
  while (agent.pathIdx < agent.path.length) {
    const target = agent.path[agent.pathIdx];
    const distance = Math.hypot(target.x-agent.x, target.z-agent.z);
    if (distance > .10) {
      const junction = distance < 2.5 && agent.pathIdx < agent.path.length-1;
      if (advance(grid, agent, target, speed, dt, people, junction)) agent.pathIdx++;
      break;
    }
    agent.pathIdx++;
  }
  return agent.pathIdx >= agent.path.length;
}

// Road vehicles reverse along segregated external dock lanes. Keep the
// delayed-arrival dwell separate from physical travel.
function driveDock(grid, truck, x, speed, dt) {
  return advance(grid, truck, {x,z:truck.z}, speed, dt, [], false);
}

module.exports = {drivePath, driveDock, sharesFloor, advanceVehicle: advance};
