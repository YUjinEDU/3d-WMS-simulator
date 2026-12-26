// The ground outside the hall: yard, gates, public road, and how trucks drive over it. Measures and their sources:
// docs/sim/yard-and-dock.md. Everything hangs on the east wall and the three dock doors of the CAD plan; the rest is a
// plan of our own. Scene coordinates: x east, z south; the yard lies DOCK_HEIGHT below the hall floor.
//
// Traffic drives on the right and the driver sits on the left, so a truck passes the doors with the wall on its left and
// backs in to its left, where the driver can see: in by the south gate, north past the doors, out by the north gate.
const { buildDrive } = require("./drive");

const DOCK_HEIGHT = 1.2; // m, hall floor above the yard

// Trucks by what they carry here. rear: m from the last axle (the middle of a pair) to the tail; front: from the front
// axle (of the tractor) to the nose. radius: the tightest the last axle runs; ramp: m to wind the steering up;
// bend: m/s in a turn.
const TRUCKS = {
  container: { hitch: 8.9, wheelbase: 3.4, rear: 2.95, front: 1.4, length: 16.65, width: 2.5, radius: 7.5, ramp: 5, bend: 1.7 }, // tractor and 40 ft container
  wing11: { hitch: 0, wheelbase: 6.5, rear: 4, front: 1.5, length: 12, width: 2.5, radius: 9, ramp: 4, bend: 2.2 }, // 11 t wing body
  box5: { hitch: 0, wheelbase: 4.9, rear: 2.5, front: 1.3, length: 8.7, width: 2.4, radius: 7.5, ramp: 3, bend: 2.4 }, // 5 t box
};

const ROAD_SPEED = 8, YARD_SPEED = 2.8, BACK_SPEED = 0.8, DOCK_SPEED = 0.3; // m/s; 10 km/h is the limit in the yard
const LOOK_SEC = 6; // s the driver stands before backing in
const ROAD_PAST = 200; // m of public road beyond the yard at both ends: trucks come and go out of sight
const GAP = 0.15; // m between the tail and the wall: the bumpers

function buildSite(bounds, doorZs) {
  const E = bounds.east, doors = [...doorZs].sort((a, b) => a - b);
  const lane = E + 20, entryZ = bounds.south - 8, exitZ = Math.min(...doors) - 36;
  const yard = { x0: E, x1: E + 36, z0: exitZ - 9, z1: bounds.south + 17 }; // the paved ground
  const fence = yard.x1 + 2, kerb = fence + 2.5;
  // Two lanes each way, southbound next to the yard, and one more in front of the gates to slow down and speed up in.
  // Trucks keep to that one: the nose of a long one swings over the next two when it comes out.
  const road = { x0: kerb, x1: kerb + 17.5, centre: kerb + 10.5, near: kerb + 2.13, lanes: [5.38, 8.63, 12.38, 15.63].map((x) => kerb + x), z0: yard.z0 - ROAD_PAST, z1: yard.z1 + ROAD_PAST };
  return {
    level: -DOCK_HEIGHT, east: E, doors, lane, yard, fence, kerb, road,
    // z: the line trucks take through a gate; z0, z1: its posts. Coming in, a long one swings out to the south.
    gates: { entry: { x: fence, z: entryZ, z0: entryZ - 5, z1: entryZ + 8 }, exit: { x: fence, z: exitZ, z0: exitZ - 6, z1: exitZ + 6 }, cars: { x: fence, z: yard.z1 - 7, z0: yard.z1 - 10, z1: yard.z1 - 4 } },
    booth: { x: fence - 4, z: entryZ + 11.5 },
    waiting: [E + 28, E + 32].map((x) => ({ x, z0: entryZ - 32, z1: entryZ - 14, width: 3.5 })),
    parking: { x0: E + 4, x1: E + 29, z0: yard.z1 - 14, z1: yard.z1 - 3 },
  };
}

// From the public road to the dock. The way is that of the last axle.
function driveIn(site, kind, door) {
  const v = TRUCKS[kind], { lane, road, gates } = site, dz = site.doors[door], tail = site.east + GAP + v.rear;
  const bend = v.hitch ? 10 : v.radius, past = dz - (bend + v.ramp / 2) - 1.5; // a trailer is backed in along a wider bend
  return buildDrive([
    { corners: [{ x: road.near, z: road.z0 }, { x: road.near, z: gates.entry.z }, { x: lane, z: gates.entry.z }, { x: lane, z: past }], pause: LOOK_SEC,
      speed: (s) => (s < gates.entry.z - road.z0 - 14 ? ROAD_SPEED : YARD_SPEED) },
    { corners: [{ x: lane, z: past }, { x: lane, z: dz, radius: bend }, { x: tail, z: dz }], reverse: true, speed: BACK_SPEED, creep: DOCK_SPEED },
  ], v);
}

// From the dock back to the road and away.
function driveOut(site, kind, door) {
  const v = TRUCKS[kind], { lane, road, gates } = site, dz = site.doors[door], tail = site.east + GAP + v.rear;
  const inYard = lane - tail + (dz - gates.exit.z) + (road.near - lane);
  return buildDrive([
    { corners: [{ x: tail, z: dz }, { x: lane, z: dz }, { x: lane, z: gates.exit.z }, { x: road.near, z: gates.exit.z }, { x: road.near, z: road.z1 }],
      speed: (s) => (s > inYard ? ROAD_SPEED : YARD_SPEED) },
  ], v);
}

// The corners of the parts of a truck in a pose: one box, or trailer and tractor.
function outline(kind, pose) {
  const v = TRUCKS[kind], w = v.width / 2;
  const box = (x, z, h, back, front) => [[-back, -w], [front, -w], [front, w], [-back, w]].map(([a, b]) => ({ x: x + a * Math.cos(h) - b * Math.sin(h), z: z + a * Math.sin(h) + b * Math.cos(h) }));
  if (!pose.cab) return [box(pose.x, pose.z, pose.heading, v.rear, v.wheelbase + v.front)];
  return [box(pose.x, pose.z, pose.heading, v.rear, v.hitch + 0.9), box(pose.cab.x, pose.cab.z, pose.cab.heading, 1, v.wheelbase + v.front)];
}

module.exports = { DOCK_HEIGHT, TRUCKS, buildSite, driveIn, driveOut, outline };
