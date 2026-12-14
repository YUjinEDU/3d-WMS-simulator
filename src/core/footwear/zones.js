// Illustrative functional floor zones filling the open east and south warehouse floor.
// All coordinates are derived from computed building bounds (B, bounds, io, zone, doorZs, off, colX)
// so every zone adapts cleanly to layout scale changes. All static opaque geometry uses shared
// materials from props.js so building.js batchProps() collapses them into minimal draw calls.
import { BoxGeometry, Color, Mesh, MeshLambertMaterial, MeshPhongMaterial } from "three";
import { aabb, instancedBoxes } from "./util3d";
import {
  sharedLambert, sharedCardboard, makePallet, makePackingTable, makeForklift, makeBollard, makeBin, makeFireStation,
  makeEmptyPalletStack, makeCartonMaterialStack, makeBatteryCharger, makePalletJack,
  makeStretchWrapper, makeConveyorSection, makeToteStack, makeSupervisorStand,
} from "./props";

const BOX_COLORS = [0xb88b58, 0xa77b4f, 0xc49a6c];
const cardboard = sharedCardboard;

function place(parent, obj, x, y, z, ry = 0) {
  obj.position.set(x, y, z);
  obj.rotation.y = ry;
  parent.add(obj);
  return obj;
}

// Build an opaque wrapped-pallet stack (batched by building.js) and record its transparent
// stretch-wrap transform so all wraps render in a single InstancedMesh draw call.
function placeWrappedPallet(parent, wraps, colliders, x, z, { layers = 2, colour = 0xb88b58, ry = Math.PI / 2 } = {}) {
  const g = makePallet();
  const c = cardboard(colour);
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const m = new Mesh(new BoxGeometry(0.58, 0.4, 0.48), c);
      m.position.set(-0.3 + i * 0.6, 0.144 + 0.2 + l * 0.41, -0.25 + j * 0.5);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
  }
  place(parent, g, x, 0, z, ry);
  const h = layers * 0.41 + 0.02;
  wraps.push({ x, y: 0.144 + h / 2, z, sx: 1.22, sy: h, sz: 1.02, ry });
  const hw = Math.abs(Math.cos(ry)) * 0.62 + Math.abs(Math.sin(ry)) * 0.52;
  const hd = Math.abs(Math.sin(ry)) * 0.62 + Math.abs(Math.cos(ry)) * 0.52;
  colliders.push(aabb(x - hw, x + hw, z - hd, z + hd));
}

function stripeBox(target, x0, x1, z0, z1, thick = 0.09) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  target.push(
    { x: cx, y: 0.005, z: z0, sx: w, sy: 0.004, sz: thick },
    { x: cx, y: 0.005, z: z1, sx: w, sy: 0.004, sz: thick },
    { x: x0, y: 0.005, z: cz, sx: thick, sy: 0.004, sz: d },
    { x: x1, y: 0.005, z: cz, sx: thick, sy: 0.004, sz: d },
  );
}

function palletBayOutline(white, x, z, w = 1.4, d = 1.2) {
  white.push(
    { x, y: 0.005, z: z - d / 2, sx: w, sy: 0.004, sz: 0.05 },
    { x, y: 0.005, z: z + d / 2, sx: w, sy: 0.004, sz: 0.05 },
    { x: x - w / 2, y: 0.005, z, sx: 0.05, sy: 0.004, sz: d },
    { x: x + w / 2, y: 0.005, z, sx: 0.05, sy: 0.004, sz: d },
  );
}

function addGuardRail(rails, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.8) return;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const ry = Math.atan2(x1 - x0, z1 - z0);
  const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
  const posts = Math.max(2, Math.round(len / 2.2) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    rails.push({ x: x0 + (x1 - x0) * t, y: 0.55, z: z0 + (z1 - z0) * t, sx: 0.08, sy: 1.1, sz: 0.08 });
  }
  if (horiz) {
    rails.push({ x: cx, y: 1.05, z: cz, sx: len, sy: 0.07, sz: 0.07 });
    rails.push({ x: cx, y: 0.58, z: cz, sx: len, sy: 0.06, sz: 0.06 });
  } else {
    rails.push({ x: cx, y: 1.05, z: cz, sx: 0.07, sy: 0.07, sz: len });
    rails.push({ x: cx, y: 0.58, z: cz, sx: 0.06, sy: 0.06, sz: len });
  }
  void ry;
}

export function populateZones({ group, ceiling, colliders, bounds, B, io, zone, doorZs, off, colX, lines, white, green, sign, wallH }) {
  const wraps = [];
  const floorPads = [];
  const guardRails = [];
  const laneX = B.east - 4; // matches existing east pedestrian lane in building.js
  const eastBayX0 = colX + 1.4;
  const eastBayX1 = laneX - 1.5; // stays strictly west of the pedestrian walkway
  const parkZ = (zone.z1 + off.z0) / 2; // matches existing trolley park in building.js

  // ============================================================================
  // 1. EXPANDED PACKING & CONSOLIDATION AREA (east of I/O station)
  // ============================================================================
  const packX0 = zone.x1 + 1.0;
  const packX1 = colX - 2.6;
  const packZ0 = zone.z0;
  const packZ1 = zone.z1;
  if (packX1 - packX0 >= 5.5) {
    floorPads.push({
      x: (zone.x0 + packX1) / 2, y: 0.0028, z: (packZ0 + packZ1) / 2,
      sx: packX1 - zone.x0, sy: 0.002, sz: packZ1 - packZ0,
      color: new Color(0x9ab0b8),
    });
    stripeBox(lines, packX0, packX1, packZ0, packZ1, 0.09);

    // Additional packing workstations along the north row (continuing from I/O tables)
    const tableCount = Math.min(3, Math.floor((packX1 - packX0 - 3.6) / 2.7));
    for (let i = 0; i < tableCount; i++) {
      const tx = packX0 + 1.4 + i * 2.65;
      place(group, makePackingTable(), tx, 0, packZ0 + 1.2);
      colliders.push(aabb(tx - 1.0, tx + 1.0, packZ0 + 0.7, packZ0 + 1.7));
    }

    // Gravity roller conveyor line feeding sealed cartons into a turntable stretch-wrapper
    const convZ = packZ0 + 4.1;
    const wrapperX = packX1 - 1.7;
    const convSpan = wrapperX - 1.5 - (packX0 + 0.8);
    const sections = Math.max(1, Math.min(3, Math.floor(convSpan / 2.45)));
    for (let i = 0; i < sections; i++) {
      const cx = packX0 + 1.9 + i * 2.45;
      place(group, makeConveyorSection({ length: 2.4, withBoxes: true }), cx, 0, convZ);
      colliders.push(aabb(cx - 1.2, cx + 1.2, convZ - 0.36, convZ + 0.36));
    }
    place(group, makeStretchWrapper(), wrapperX, 0, convZ, 0);
    colliders.push(aabb(wrapperX - 1.3, wrapperX + 1.0, convZ - 1.0, convZ + 1.0));

    // Ready-to-dispatch wrapped pallets beside the wrapper
    if (packX1 - packX0 >= 8.5) {
      placeWrappedPallet(group, wraps, colliders, wrapperX, packZ0 + 1.4, { layers: 2, colour: BOX_COLORS[0] });
    }
    place(group, makeSupervisorStand(), packX0 + 0.7, 0, packZ1 - 0.8, Math.PI);
    colliders.push(aabb(packX0 + 0.1, packX0 + 1.3, packZ1 - 1.2, packZ1 - 0.3));
    sign(ceiling, "PACKING & CONSOLIDATION", {
      x: (packX0 + packX1) / 2, y: 4.8, z: packZ0 + 0.2, w: 4.4, h: 0.75, bg: "#0f5c6e", hangTo: wallH - 0.6,
    });
  }

  // ============================================================================
  // 2. NORTHEAST RECEIVING & QUALITY CONTROL (QC) AREA (north of Shipping Bay A)
  // ============================================================================
  const recZ0 = B.north + 1.6;
  const recZ1 = doorZs[0] - 3.8; // keeps Bay A approach clear for simulated truck & forklift
  const recX0 = colX + 1.2;
  const recX1 = B.east - 1.5;
  if (recZ1 - recZ0 >= 5.5 && recX1 - recX0 >= 7.0) {
    floorPads.push({
      x: (recX0 + recX1) / 2, y: 0.0028, z: (recZ0 + recZ1) / 2,
      sx: recX1 - recX0, sy: 0.002, sz: recZ1 - recZ0,
      color: new Color(0xb8ae99),
    });
    stripeBox(lines, recX0, recX1, recZ0, recZ1, 0.10);

    // Receiving staging lanes (freshly arrived master-carton pallets)
    const cols = Math.min(4, Math.floor((recX1 - (recX0 + 4.0)) / 1.85));
    const rows = Math.min(5, Math.floor((recZ1 - recZ0 - 2.2) / 2.2));
    for (let r = 0; r < rows; r++) {
      const pz = recZ0 + 1.5 + r * ((recZ1 - recZ0 - 3.0) / Math.max(1, rows - 1 || 1));
      for (let c = 0; c < cols; c++) {
        const px = recX1 - 1.4 - c * 1.85;
        palletBayOutline(white, px, pz);
        const kind = (r * 3 + c) % 4;
        if (kind === 3) {
          place(group, makePallet(), px, 0, pz, Math.PI / 2);
          colliders.push(aabb(px - 0.6, px + 0.6, pz - 0.55, pz + 0.55));
        } else {
          placeWrappedPallet(group, wraps, colliders, px, pz, { layers: 1 + (kind % 3), colour: BOX_COLORS[(r + c) % 3] });
        }
      }
    }

    // QC inspection desk, bench, and quarantine totes on the west side of the zone
    const qcX = recX0 + 1.5;
    place(group, makePackingTable(), qcX, 0, recZ0 + 2.0, Math.PI / 2);
    colliders.push(aabb(qcX - 0.55, qcX + 0.55, recZ0 + 1.0, recZ0 + 3.0));
    place(group, makeSupervisorStand(), qcX, 0, recZ0 + 4.2, Math.PI / 2);
    colliders.push(aabb(qcX - 0.5, qcX + 0.5, recZ0 + 3.6, recZ0 + 4.8));
    if (recZ1 - recZ0 >= 9.0) {
      // Quarantine / QC Hold bay
      const holdZ = recZ1 - 2.2;
      stripeBox(lines, recX0 + 0.4, recX0 + 3.2, holdZ - 1.4, holdZ + 1.4, 0.08);
      place(group, makeToteStack({ count: 4, color: 0xa63a2a }), recX0 + 1.2, 0, holdZ - 0.5);
      place(group, makeToteStack({ count: 3, color: 0xa63a2a }), recX0 + 2.2, 0, holdZ + 0.4);
      colliders.push(aabb(recX0 + 0.7, recX0 + 2.7, holdZ - 0.9, holdZ + 0.9));
    }
    place(group, makePalletJack(), recX0 + 3.4, 0, recZ1 - 1.2, -Math.PI / 2);
    sign(group, "RECEIVING & QC", {
      x: B.east - 0.14, y: 4.5, z: (recZ0 + recZ1) / 2, ry: -Math.PI / 2, w: 3.4, h: 0.65, bg: "#9c5714",
    });
  }

  // ============================================================================
  // 3. OVERFLOW OUTBOUND STAGING (south of Shipping Bay C, north of main E-W aisle)
  // ============================================================================
  const ovZ0 = doorZs[2] + 3.8;
  const ovZ1 = io.z - 2.2;
  if (ovZ1 - ovZ0 >= 4.5 && eastBayX1 - eastBayX0 >= 4.5) {
    floorPads.push({
      x: (eastBayX0 + eastBayX1) / 2, y: 0.0028, z: (ovZ0 + ovZ1) / 2,
      sx: eastBayX1 - eastBayX0, sy: 0.002, sz: ovZ1 - ovZ0,
      color: new Color(0xa1adb8),
    });
    stripeBox(lines, eastBayX0, eastBayX1, ovZ0, ovZ1, 0.08);
    const laneCount = Math.max(1, Math.min(4, Math.floor((ovZ1 - ovZ0 - 1.2) / 3.4)));
    const cols = Math.min(4, Math.floor((eastBayX1 - eastBayX0 - 0.6) / 1.75));
    for (let l = 0; l < laneCount; l++) {
      const lz = ovZ0 + 1.8 + l * ((ovZ1 - ovZ0 - 3.6) / Math.max(1, laneCount - 1 || 1));
      for (let c = 0; c < cols; c++) {
        const px = eastBayX1 - 1.1 - c * 1.75;
        palletBayOutline(white, px, lz);
        if ((l * 5 + c) % 5 !== 4) {
          placeWrappedPallet(group, wraps, colliders, px, lz, {
            layers: 1 + ((l + c) % 3),
            colour: BOX_COLORS[(l + c) % 3],
          });
        }
      }
    }
    place(group, makeSupervisorStand(), eastBayX0 + 0.6, 0, ovZ1 - 0.9, Math.PI / 2);
    colliders.push(aabb(eastBayX0 + 0.1, eastBayX0 + 1.1, ovZ1 - 1.5, ovZ1 - 0.3));
    place(group, makePalletJack(), eastBayX0 + 2.2, 0, ovZ1 - 1.0, 0);
  }

  // ============================================================================
  // 4 & 5. EAST SOUTH-WING: PALLET/CARTON STORAGE (north) + BATTERY CHARGING (south)
  // ============================================================================
  const seZ0 = Math.max(zone.z0, io.z + 2.4);
  const seZ1 = off.z0 - 2.8;
  const seSpan = seZ1 - seZ0;
  if (seSpan >= 14.0 && eastBayX1 - eastBayX0 >= 5.0) {
    const splitZ = seZ0 + seSpan * 0.56;

    // --- Zone 4: Empty Pallet & Carton-Material Storage ---
    const matZ0 = seZ0;
    const matZ1 = splitZ - 1.6;
    floorPads.push({
      x: (eastBayX0 + eastBayX1) / 2, y: 0.0028, z: (matZ0 + matZ1) / 2,
      sx: eastBayX1 - eastBayX0, sy: 0.002, sz: matZ1 - matZ0,
      color: new Color(0xb4aa9a),
    });
    stripeBox(lines, eastBayX0, eastBayX1, matZ0, matZ1, 0.09);

    const midMatZ = (matZ0 + matZ1) / 2;
    const matCols = Math.min(4, Math.floor((eastBayX1 - eastBayX0 - 0.6) / 1.75));
    // Northern half: stacks of empty wooden EUR pallets
    const palRows = Math.max(1, Math.min(4, Math.floor((midMatZ - matZ0 - 0.8) / 2.2)));
    for (let r = 0; r < palRows; r++) {
      const pz = matZ0 + 1.3 + r * ((midMatZ - matZ0 - 2.4) / Math.max(1, palRows - 1 || 1));
      for (let c = 0; c < matCols; c++) {
        const px = eastBayX0 + 1.1 + c * 1.75;
        palletBayOutline(white, px, pz);
        if ((r + c) % 5 === 4) continue;
        const h = 5 + ((r * 3 + c * 2) % 5);
        place(group, makeEmptyPalletStack(h), px, 0, pz, Math.PI / 2);
        colliders.push(aabb(px - 0.62, px + 0.62, pz - 0.55, pz + 0.55));
      }
    }
    // Southern half: palletized flat-packed corrugated carton blanks
    const ctnRows = Math.max(1, Math.min(4, Math.floor((matZ1 - midMatZ - 0.8) / 2.2)));
    for (let r = 0; r < ctnRows; r++) {
      const pz = midMatZ + 1.3 + r * ((matZ1 - midMatZ - 2.4) / Math.max(1, ctnRows - 1 || 1));
      for (let c = 0; c < matCols; c++) {
        const px = eastBayX0 + 1.1 + c * 1.75;
        palletBayOutline(white, px, pz);
        if ((r + c) % 6 === 5) continue;
        place(group, makeCartonMaterialStack({ height: 0.95 + ((r + c) % 3) * 0.25 }), px, 0, pz, Math.PI / 2);
        colliders.push(aabb(px - 0.62, px + 0.62, pz - 0.55, pz + 0.55));
      }
    }
    sign(group, "PALLET & CARTON STORAGE", {
      x: B.east - 0.14, y: 4.5, z: midMatZ, ry: -Math.PI / 2, w: 4.2, h: 0.65, bg: "#6c4f2b",
    });

    // --- Zone 5: Forklift Battery Charging & Equipment Parking ---
    const chgZ0 = splitZ + 1.6;
    const chgZ1 = seZ1;
    floorPads.push({
      x: (eastBayX0 + eastBayX1) / 2, y: 0.0028, z: (chgZ0 + chgZ1) / 2,
      sx: eastBayX1 - eastBayX0, sy: 0.002, sz: chgZ1 - chgZ0,
      color: new Color(0x8e98a2),
    });
    stripeBox(lines, eastBayX0, eastBayX1, chgZ0, chgZ1, 0.10);

    const chargerCount = Math.max(2, Math.min(4, Math.floor((chgZ1 - chgZ0 - 1.5) / 3.4)));
    const chargerX = eastBayX1 - 0.7;
    for (let i = 0; i < chargerCount; i++) {
      const cz = chgZ0 + 1.9 + i * ((chgZ1 - chgZ0 - 3.8) / Math.max(1, chargerCount - 1 || 1));
      // Charger cabinet facing west (-X) into the charging bays
      place(group, makeBatteryCharger(), chargerX, 0, cz, -Math.PI / 2);
      colliders.push(aabb(chargerX - 0.45, chargerX + 0.45, cz - 0.45, cz + 0.45));
      // Protective bollards flanking each charger
      place(group, makeBollard(), chargerX - 0.65, 0, cz - 0.65);
      place(group, makeBollard(), chargerX - 0.65, 0, cz + 0.65);
      // Striped charging bay slot
      white.push(
        { x: chargerX - 2.6, y: 0.005, z: cz - 1.25, sx: 3.4, sy: 0.004, sz: 0.06 },
        { x: chargerX - 2.6, y: 0.005, z: cz + 1.25, sx: 3.4, sy: 0.004, sz: 0.06 },
      );
      if (i < 2) {
        // Parked forklift backed into charging bay (counterweight toward charger, forks facing west)
        const fx = chargerX - 2.3;
        place(group, makeForklift({ forkHeight: 0.12, load: false }), fx, 0, cz, Math.PI / 2);
        colliders.push(aabb(fx - 1.6, fx + 1.4, cz - 0.68, cz + 0.68));
      } else if (i === 2) {
        // Parked pallet jacks in charging bay
        place(group, makePalletJack(), chargerX - 2.1, 0, cz - 0.45, Math.PI / 2);
        place(group, makePalletJack(), chargerX - 2.1, 0, cz + 0.45, Math.PI / 2);
        colliders.push(aabb(chargerX - 2.9, chargerX - 1.2, cz - 0.9, cz + 0.9));
      }
    }
    place(group, makeFireStation(), chargerX, 0, chgZ0 + 0.4);
    sign(group, "BATTERY CHARGING", {
      x: B.east - 0.14, y: 4.5, z: (chgZ0 + chgZ1) / 2, ry: -Math.PI / 2, w: 3.6, h: 0.65, bg: "#b56a08",
    });
  }

  // ============================================================================
  // 6. SOUTH-CENTRAL OPEN FLOOR: CARRIER CONSOLIDATION, RETURNS & TOTE STAGING
  // ============================================================================
  // Region 6a: Between Packing Hub (zone.z1) and Trolley Park (parkZ - 2.0)
  const scNorthZ0 = zone.z1 + 2.4;
  const scNorthZ1 = parkZ - 2.6;
  const scX0 = zone.x0 + 1.8; // keep central walkway at zone.x0 clear
  const scX1 = colX - 3.2;
  if (scNorthZ1 - scNorthZ0 >= 5.0 && scX1 - scX0 >= 8.0) {
    // Keep clear of existing parked forklift f2 at (zone.x1 + 1, zone.z1 + 4)
    const bufZ0 = Math.max(scNorthZ0, zone.z1 + 6.8);
    if (scNorthZ1 - bufZ0 >= 4.0) {
      floorPads.push({
        x: (scX0 + scX1) / 2, y: 0.0028, z: (bufZ0 + scNorthZ1) / 2,
        sx: scX1 - scX0, sy: 0.002, sz: scNorthZ1 - bufZ0,
        color: new Color(0xa4b0b8),
      });
      stripeBox(lines, scX0, scX1, bufZ0, scNorthZ1, 0.08);
      const rows = Math.max(1, Math.min(4, Math.floor((scNorthZ1 - bufZ0 - 1.0) / 2.3)));
      const cols = Math.min(7, Math.floor((scX1 - scX0 - 1.2) / 1.9));
      for (let r = 0; r < rows; r++) {
        const pz = bufZ0 + 1.3 + r * ((scNorthZ1 - bufZ0 - 2.6) / Math.max(1, rows - 1 || 1));
        for (let c = 0; c < cols; c++) {
          const px = scX0 + 1.2 + c * 1.9;
          palletBayOutline(white, px, pz);
          if ((r * 3 + c) % 4 === 3) continue;
          placeWrappedPallet(group, wraps, colliders, px, pz, {
            layers: 1 + ((r + c) % 2),
            colour: BOX_COLORS[(r + c) % 3],
          });
        }
      }
      sign(ceiling, "CARRIER CONSOLIDATION", {
        x: (scX0 + scX1) / 2, y: 5.0, z: (bufZ0 + scNorthZ1) / 2, w: 4.2, h: 0.72, bg: "#1f3a52", hangTo: wallH - 0.6,
      });
    }
  }

  // Region 6b: East of Trolley Park (re-boxing & plastic tote buffer)
  const toteX0 = zone.x0 + 13.0;
  const toteX1 = colX - 3.0;
  if (toteX1 - toteX0 >= 4.0) {
    stripeBox(lines, toteX0, toteX1, parkZ - 1.2, parkZ + 4.8, 0.08);
    const cols = Math.min(4, Math.floor((toteX1 - toteX0 - 0.8) / 1.1));
    for (let c = 0; c < cols; c++) {
      const tx = toteX0 + 0.9 + c * 1.1;
      place(group, makeToteStack({ count: 3 + (c % 3), color: 0x2c5f8a }), tx, 0, parkZ + 0.2);
      place(group, makeToteStack({ count: 2 + ((c + 1) % 3), color: 0x456b5e }), tx, 0, parkZ + 1.4);
    }
    colliders.push(aabb(toteX0 + 0.4, toteX0 + 0.9 + (cols - 1) * 1.1 + 0.4, parkZ - 0.3, parkZ + 1.9));
    place(group, makePackingTable(), (toteX0 + toteX1) / 2, 0, parkZ + 3.5);
    colliders.push(aabb((toteX0 + toteX1) / 2 - 1.0, (toteX0 + toteX1) / 2 + 1.0, parkZ + 3.0, parkZ + 4.0));
  }

  // Region 6c: South of Trolley Park (Returns / Re-boxing & Empty Totes before south walkway)
  const retZ0 = parkZ + 6.4;
  const retZ1 = off.z0 - 3.4;
  if (retZ1 - retZ0 >= 4.5 && scX1 - scX0 >= 7.0) {
    floorPads.push({
      x: (scX0 + scX1) / 2, y: 0.0028, z: (retZ0 + retZ1) / 2,
      sx: scX1 - scX0, sy: 0.002, sz: retZ1 - retZ0,
      color: new Color(0x9ea5ab),
    });
    stripeBox(lines, scX0, scX1, retZ0, retZ1, 0.08);
    const benchCount = Math.min(3, Math.floor((scX1 - scX0 - 4.0) / 3.0));
    for (let i = 0; i < benchCount; i++) {
      const bx = scX0 + 1.8 + i * 3.0;
      place(group, makePackingTable(), bx, 0, retZ0 + 1.6);
      colliders.push(aabb(bx - 1.0, bx + 1.0, retZ0 + 1.1, retZ0 + 2.1));
    }
    // Stacked return totes & pallets
    const toteStart = scX0 + 1.4 + benchCount * 3.0;
    for (let i = 0; i < 4 && toteStart + i * 1.15 < scX1 - 1.0; i++) {
      const tx = toteStart + i * 1.15;
      place(group, makeToteStack({ count: 4 - (i % 2), color: 0x3a6485 }), tx, 0, retZ0 + 1.4);
      colliders.push(aabb(tx - 0.35, tx + 0.35, retZ0 + 1.0, retZ0 + 1.8));
    }
    if (retZ1 - retZ0 >= 7.5) {
      const pCols = Math.min(6, Math.floor((scX1 - scX0 - 1.8) / 2.0));
      const midRetZ = (retZ0 + 3.0 + retZ1 - 1.4) / 2;
      const pRows = retZ1 - retZ0 >= 10.5 ? [midRetZ - 1.3, retZ1 - 1.6] : [retZ1 - 1.6];
      pRows.forEach((pz, ri) => {
        for (let i = 0; i < pCols; i++) {
          const px = scX0 + 1.5 + i * 2.0;
          palletBayOutline(white, px, pz);
          if ((i + ri) % 4 === 3) {
            place(group, makePallet(), px, 0, pz, Math.PI / 2);
            colliders.push(aabb(px - 0.6, px + 0.6, pz - 0.55, pz + 0.55));
          } else {
            placeWrappedPallet(group, wraps, colliders, px, pz, { layers: 1 + ((i + ri) % 2), colour: BOX_COLORS[(i + ri) % 3] });
          }
        }
      });
    }
    place(group, makePalletJack(), scX1 - 2.0, 0, retZ0 + 3.8, -Math.PI / 2);
    place(group, makeBin(0x2f6f4e), scX1 - 0.7, 0, retZ0 + 0.8);
    place(group, makeBin(0x2c5f8a), scX1 - 0.7, 0, retZ0 + 1.7);
  }

  // Region 6d: South wall strip east of offices & personnel exit (spare pallet & consumables buffer)
  const swX0 = off.x1 + 9.5; // keeps south personnel exit at off.x1 + 6 completely clear
  const swX1 = laneX - 1.5;
  const swZ0 = off.z0 + 0.8;
  const swZ1 = B.south - 1.2;
  if (swX1 - swX0 >= 8.0 && swZ1 - swZ0 >= 4.0) {
    stripeBox(lines, swX0, swX1, swZ0, swZ1, 0.08);
    const cols = Math.min(10, Math.floor((swX1 - swX0 - 1.2) / 2.2));
    const pz = (swZ0 + swZ1) / 2;
    for (let i = 0; i < cols; i++) {
      const px = swX0 + 1.5 + i * 2.2;
      palletBayOutline(white, px, pz);
      if (i % 3 === 0) {
        place(group, makeEmptyPalletStack(5 + (i % 4)), px, 0, pz, Math.PI / 2);
        colliders.push(aabb(px - 0.62, px + 0.62, pz - 0.55, pz + 0.55));
      } else if (i % 3 === 1) {
        place(group, makeCartonMaterialStack({ height: 1.0 + (i % 2) * 0.25 }), px, 0, pz, Math.PI / 2);
        colliders.push(aabb(px - 0.62, px + 0.62, pz - 0.55, pz + 0.55));
      } else {
        place(group, makeToteStack({ count: 4, color: 0x2c5f8a }), px - 0.35, 0, pz);
        place(group, makeToteStack({ count: 3, color: 0x456b5e }), px + 0.35, 0, pz);
        colliders.push(aabb(px - 0.7, px + 0.7, pz - 0.4, pz + 0.4));
      }
    }
  }

  // ============================================================================
  // 7. PEDESTRIAN WALKWAY NETWORK, GUARD RAILS & ZEBRA CROSSWALKS
  // ============================================================================
  const southWalkZ = off.z0 - 1.1;
  // Central connector walkway: south office walkway north to I/O packing station (clear of CC corridor and trolley park)
  const connX = zone.x0 - 0.30;
  const connZ0 = zone.z1 + 0.3;
  const connZ1 = southWalkZ - 0.75;
  if (connZ1 - connZ0 > 3.0) {
    green.push({ x: connX, y: 0.005, z: (connZ0 + connZ1) / 2, sx: 1.10, sy: 0.004, sz: connZ1 - connZ0 });
    white.push(
      { x: connX - 0.57, y: 0.006, z: (connZ0 + connZ1) / 2, sx: 0.05, sy: 0.004, sz: connZ1 - connZ0 },
      { x: connX + 0.57, y: 0.006, z: (connZ0 + connZ1) / 2, sx: 0.05, sy: 0.004, sz: connZ1 - connZ0 },
    );
  }

  // Guard rails protecting the east pedestrian lane (laneX = B.east - 4) against Pallet/Carton & Charging zones
  if (seSpan >= 14.0) {
    const splitZ = seZ0 + seSpan * 0.56;
    addGuardRail(guardRails, laneX - 0.9, seZ0 + 0.5, laneX - 0.9, splitZ - 1.6);
    addGuardRail(guardRails, laneX - 0.9, splitZ + 1.6, laneX - 0.9, southWalkZ - 1.6);
    // Zebra crossing across the E-W forklift lane at splitZ (between Pallet Storage and Battery Charging)
    for (let z = splitZ - 1.1; z <= splitZ + 1.1; z += 0.55) {
      white.push({ x: laneX, y: 0.01, z, sx: 1.35, sy: 0.004, sz: 0.28 });
    }
  }
  // Zebra crossing across the main E-W aisle at io.z
  for (let z = io.z - 1.2; z <= io.z + 1.2; z += 0.55) {
    white.push({ x: laneX, y: 0.01, z, sx: 1.35, sy: 0.004, sz: 0.28 });
  }
  // Forklift highway centerline dashed yellow markings along x = (bounds.maxX + colX) / 2
  const hwyX = (bounds.maxX + colX) / 2 + 0.7;
  for (let z = B.north + 4; z < southWalkZ - 2.5; z += 3.6) {
    lines.push({ x: hwyX, y: 0.005, z, sx: 0.12, sy: 0.004, sz: 1.7 });
  }

  // Emit batched zone floor pads, guard rails, and transparent pallet stretch wraps (3 draw calls total!)
  if (floorPads.length) {
    group.add(instancedBoxes(new MeshLambertMaterial({ color: 0xffffff }), floorPads, { cast: false, receive: true }));
  }
  if (guardRails.length) {
    group.add(instancedBoxes(sharedLambert(0xf2c200), guardRails));
  }
  if (wraps.length) {
    const wrapMat = new MeshPhongMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      shininess: 90,
      depthWrite: false,
    });
    group.add(instancedBoxes(wrapMat, wraps, { cast: false, receive: false }));
  }
}
