// Where things stand in the packing flow "line" (docs/sim/packing-line.md). Metres, x east, z south. All of it hangs on
// the packing zone, the east wall and the dock doors of the CAD plan; the rest is a design of our own (C).
const PITCH = 3.05; // between two benches of a row of more than four: a bench without a place for finished cartons is 3 m wide
const MOST = 6; // stations: a seventh would stand where the line queues and the build area is

const BELT = { x0: 5.65, x1: 26.3, dz: 2.0, width: 0.6, y: 0.75, speed: 0.5, gap: 0.1 }; // dz: from the bench line
const PLACE_X = 28.15; // the build area: one column of places between the end of the line and the forklift highway
// North to south; whoever takes one out to the east stands clear of where the forklifts turn into their strip (z 10.87).
const PLACES = [["C1", "CAGE", "ecom", 5.2], ["C2", "CAGE", "ecom", 6.1], ["P1", "PALLET", "b2b", 7.2], ["P2", "PALLET", "b2b", 8.5]];
const HALF = { CAGE: { x: 0.4, z: 0.35 }, PALLET: { x: 0.55, z: 0.55 } }; // half sizes of what stands there
const ROUND_Z = 4.4; // the way on foot round the column, north of it
const TRUNK_X = 33.45; // the way to the doors, east of the highway: clear of the circle in which a forklift turns there
const JACK_X = 34.8; // where the pallet jack parks: in front of the first pallet, on the other side of the highway
// Floor lanes 3 to 8 m from the wall, on both sides of the way into the truck: two of 4 pallets, two of 5 cages.
const LANE = { wall: 3.55, off: 2.45, B: { step: 1.2, deep: 4 }, C: { step: 0.95, deep: 5 } };
const BAY_DOOR = { B: 1, C: 2 }; // index into the doors, north to south

// Eight tables whatever the number: a run never has more than lineStations() of them in use.
function lineTables(zone, count) {
  const x0 = zone.x0 + 2.4, z = zone.z0 + 1.4;
  const at = count > 4 ? Array.from({ length: 8 }, (_, i) => x0 + i * PITCH) :
    [0, 4.8, 10.2, 15.4, 15.4 + PITCH, 15.4 + 2 * PITCH, 15.4 + 3 * PITCH, 15.4 + 4 * PITCH].map((d) => x0 + d);
  return at.map((x) => ({ x, z }));
}
// The most stations a run can have that starts with `count`: the benches do not move while it runs.
const lineStations = (count) => (count > 4 ? MOST : 4);

function lineLanes(bounds, doorZs) {
  const out = {};
  for (const bay of ["B", "C"]) {
    out[bay] = [];
    for (const side of [-1, 1]) for (let k = 0; k < LANE[bay].deep; k++) {
      out[bay].push({ x: bounds.east - LANE.wall - k * LANE[bay].step, z: doorZs[BAY_DOOR[bay]] + side * LANE.off, side, container: null });
    }
  }
  return out;
}

const beltZ = (zone) => zone.z0 + 1.4 + BELT.dz;
// What nobody walks through: the line, and the column of containers.
function lineSolids(zone) {
  const z = beltZ(zone);
  return [
    { x0: BELT.x0, x1: BELT.x1, z0: z - BELT.width / 2, z1: z + BELT.width / 2 },
    ...PLACES.map(([, kind, , pz]) => ({ x0: PLACE_X - HALF[kind].x, x1: PLACE_X + HALF[kind].x, z0: pz - HALF[kind].z, z1: pz + HALF[kind].z })),
  ];
}

module.exports = { BELT, PLACE_X, PLACES, HALF, ROUND_Z, TRUNK_X, JACK_X, LANE, BAY_DOOR, MOST, PITCH, lineTables, lineStations, lineLanes, lineSolids, beltZ };
