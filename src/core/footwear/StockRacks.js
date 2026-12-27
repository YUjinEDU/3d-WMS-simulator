import { Box3, BoxBufferGeometry, Color, Frustum, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from "three";
import { boxSlots, CASE_CAPACITY, CASE_GRID, LARGE_BOX, PICK_CAPACITY, SMALL_BOX, SMALL_GRID } from "./layout";
import { cardboardTexture } from "./textures";
import { createInventory, totals } from "./inventory";

const unit = new BoxBufferGeometry();
const FULL = 60 * 0.0254; // single-faced (unpaired) rows use the whole rack depth
const matrix = new Matrix4();
const tint = new Color();
function batch(count, textured) {
  const material = new MeshLambertMaterial({ map: textured ? cardboardTexture() : null });
  const mesh = new InstancedMesh(unit, material, count);
  mesh.frustumCulled = false; // explicit row bounds below
  mesh.receiveShadow = true;
  return mesh;
}

function put(mesh, i, x, y, z, w, h, d, color) {
  mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
  mesh.setColorAt(i, color);
  mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
}

// Boxes occupy stable vertical stacks. Remove the selected carton, letting only
// its own stack settle. New stock goes to the shortest stack, back first.
function arrange(loc, cells, picked) {
  const small = loc.level <= 2;
  const columns = small ? SMALL_GRID.across * SMALL_GRID.deep : CASE_GRID.across;
  const stacks = loc.stacks || (loc.stacks = Array.from({ length: columns }, () => []));
  if (picked) stacks[picked.column].splice(picked.layer, 1);
  for (const cell of cells) {
    const needed = Math.ceil(cell.qty / (small ? 1 : 6));
    let n = 0;
    for (const stack of stacks) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] !== cell.index) continue;
        if (n >= needed) stack.splice(i, 1);
        else n++;
      }
    }
    while (n++ < needed) {
      const shortest = stacks.reduce((a,b) => a.length < b.length ? a : b);
      shortest.push(cell.index);
    }
  }
  loc.cartons = [];
  const perCell = new Array(18).fill(0);
  stacks.forEach((stack, column) => stack.forEach((index, layer) => {
    const k = small
      ? Math.floor(column / SMALL_GRID.across) * 18 + layer * SMALL_GRID.across + column % SMALL_GRID.across
      : layer * CASE_GRID.across + column;
    const slot = loc.slots[k];
    if (!slot) return; // a day of one's own (stockRule "enough") may hold more pairs of a product than the rack draws: the sim keeps them, the picture shows what fits
    slot.cells[0] = index;
    slot.layer = layer;
    slot.column = column;
    slot.ordinal = perCell[index]++;
    loc.cartons.push(slot);
  }));
}

export default class StockRacks {
  constructor(w) {
    this.w = w;
    this.frustum = new Frustum();
    this.projection = new Matrix4();
    const rows = new Map();
    this.bars = batch(w.locs.length, false);
    w.cartonGroup.add(this.bars);
    w.locs.forEach((l,i) => {
      const key = [l.sz, l.sx < w.io.x, l.level <= 2].join("|");
      if (!rows.has(key)) rows.set(key, { locs: [], bounds: new Box3(), small: l.level <= 2 });
      const row = rows.get(key);
      row.locs.push(l);
      row.bounds.expandByPoint(new Vector3(l.sx - l.sw / 2, l.base, l.sz - 0.8));
      row.bounds.expandByPoint(new Vector3(l.sx + l.sw / 2, l.base + l.height, l.sz + 0.8));
      l.stockRow = row;
      l.stockIndex = i;
      l.slots = boxSlots(l);
    });
    this.rows = [...rows.values()];
    for (const row of this.rows) {
      row.near = batch(row.locs.length * (row.small ? PICK_CAPACITY : CASE_CAPACITY), true);
      row.far = batch(row.locs.length, true);
      w.cartonGroup.add(row.near, row.far);
    }
    this.reset();
  }

  // A day of one's own (stockRule "enough") holds only what its orders need, so most shelves are empty and the page looks broken.
  // The picture fills the other places with the boxes the welcome has there: scenery that no tick reads (the sim never sees it).
  // A place the orders use is drawn from its real record, so it still empties when picked.
  reset() {
    const w = this.w;
    this.scenery = w.inventory && w.inventory.enough
      ? createInventory(w.locs, w.meta.refs, w.meta.replay.demand, 9173, { pickCapacity: PICK_CAPACITY, caseCapacity: CASE_CAPACITY }).locations
      : null;
    for (const l of this.w.locs) {
      l.stacks = null;
      this.sync(l, null, false);
    }
    this.style();
  }

  // True for a cell no order of this day uses: drawn as scenery, and says so when clicked.
  isScenery(cell) {
    return Boolean(this.scenery && cell.initial === 0);
  }

  sync(loc, picked = null, refresh = true) {
    const w = this.w;
    const real = w.inventory.locations.get(loc.id);
    const scenic = this.scenery && this.scenery.get(loc.id);
    const cells = scenic ? real.map((c, i) => c.initial === 0 ? scenic[i] : c) : real;
    arrange(loc, cells, picked);
    const { qty, max } = totals(cells);
    loc.fill = qty / max;
    loc.pairs = qty;
    const width = loc.sw * 0.82;
    put(this.bars, loc.stockIndex, loc.sx - width * (1 - loc.fill) / 2, loc.base - 0.08,
      loc.rackZ + loc.facing * (loc.depth === FULL ? loc.depth / 2 + 0.035 : loc.depth + 0.035), width * loc.fill, 0.047, 0.012, tint.setHSL(loc.fill * 0.33, 0.82, 0.49));
    if (refresh) {
      this.drawRow(loc.stockRow);
      w.hoverDirty = true;
    }
  }

  drawRow(row) {
    const w = this.w;
    let n = 0;
    row.locs.forEach((l, i) => {
      for (const slot of l.cartons) {
        if (slot === l.inTransit || l.heldSlots?.has(slot)) continue;
        const { x, y, z, size } = slot;
        put(row.near, n++, x, y, z, size.w, size.h, size.d, w.cartonColor(l, slot, slot.cells[0]));
      }
      const blocks = w.viewMode === "blocks";
      const full = row.small ? SMALL_GRID.high * SMALL_BOX.h : CASE_GRID.high * LARGE_BOX.h;
      const height = blocks ? l.height * 0.92 : full * (Math.max(0, l.cartons.length - (l.inTransit ? 1 : 0) - (l.heldSlots?.size || 0))) / (row.small ? PICK_CAPACITY : CASE_CAPACITY);
      const color = !blocks && w.colorMode === "real" && l.cartons.length ? w.cartonColor(l, l.cartons[0], i) : w.locColor(l);
      put(row.far, i, l.sx, l.base + height / 2, l.sz, l.sw * 0.95, height, l.depth * 0.96, color);
    });
    row.near.count = n;
  }

  style() {
    const topFade = this.w.nav && this.w.nav.mode === "top";
    for (const row of this.rows) {
      row.far.material.map = this.w.viewMode === "blocks" ? null : cardboardTexture();
      this.drawRow(row);
      const fade = !row.small && (this.w.colorMode === "picks" || topFade);
      for (const mesh of [row.near, row.far])
        Object.assign(mesh.material, { transparent: fade, opacity: fade ? 0.14 : 1, depthWrite: !fade, needsUpdate: true });
    }
  }

  cull(camera) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const isOrtho = !!camera.isOrthographicCamera;
    const orthoHalfH = isOrtho ? (camera.top - camera.bottom) / 2 : 0;
    for (const row of this.rows) {
      const visible = this.frustum.intersectsBox(row.bounds);
      const near = this.w.viewMode === "boxes" && (isOrtho ? orthoHalfH < 18 : row.bounds.distanceToPoint(camera.position) < 23);
      row.near.visible = visible && near;
      row.far.visible = visible && !near;
    }
  }

  counts() {
    return this.rows.reduce((sum, r) => {
      sum[r.small ? "small" : "large"] += r.near.count;
      return sum;
    }, { small: 0, large: 0 });
  }
}
