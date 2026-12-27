// Draws what packingView (session/packingView.js) lists between the unload shelf and the trucks: pairs, cartons, cages,
// pallets, film, tape and labels. Every instance stands for one engine object; there is no filler and no cap. A few
// growing instanced meshes in world coordinates, so an idle area costs no draw calls.
import { CanvasTexture, Group, MeshLambertMaterial, Sprite, SpriteMaterial, Vector3 } from "three";
import { reachPalm } from "./handling";
import { cardboardTexture } from "./textures";
import { cartonSize, pairInCarton, stack, FLOOR } from "../session/packingView";
import { SHELF, PAIR } from "../sim/shelfLayout";
import { Kit, instanced, setInstance, commit, palletParts, makeRollCage, OUT_SPOT, PALLET_TOP, ROLL_CAGE } from "./assets";
import { t } from "../words";

const BENCH_TOP = 0.92, CARTON_X = 0.3, CARTON_Z = 0.15, WAIT_X = [-0.72, -0.37], CART_DECK = 0.225, CART_X = 0.85;
const KRAFT = 0xb88b58, KRAFT_DARK = 0xa07444, TAPE = 0xd9c08c, PAPER = 0xfafaf5, INK = 0x1d1f21;
// Box tint by order, so the pairs of one order can be told apart on the shelf. Colours repeat; the order list has the ids.
const TINTS = [0xe0a458, 0x7fa8d1, 0x8fbf88, 0xd98880, 0xb79ad0, 0xe6cf6b, 0x79bdb5, 0xc9a48a];
export function orderTint(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

export class Pool {
  constructor(group, material, size, options) {
    Object.assign(this, { group, material, options, size, n: 0 });
    this.grow(size);
  }
  grow(size) {
    const old = this.mesh;
    this.size = size;
    this.mesh = instanced(this.material, size, this.options);
    if (old) {
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      this.mesh.instanceColor.array.set(old.instanceColor.array);
      this.group.remove(old);
      old.dispose();
    }
    this.group.add(this.mesh);
  }
  put(x, y, z, sx, sy, sz, color, ry) {
    if (this.n === this.size) this.grow(this.size * 2);
    setInstance(this.mesh, this.n++, x, y, z, sx, sy, sz, color, ry);
  }
  begin() { this.n = 0; }
  end() { commit(this.mesh, this.n); this.mesh.visible = this.n > 0; }
}

function textSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 64;
  const texture = new CanvasTexture(canvas), sprite = new Sprite(new SpriteMaterial({ map: texture }));
  sprite.scale.set(1.2, 0.3, 1);
  let shown;
  return { sprite, set(text) {
    sprite.visible = Boolean(text);
    if (!text || shown === text) return;
    shown = text;
    const c = canvas.getContext("2d");
    c.fillStyle = "#7a2f14"; c.fillRect(0, 0, 256, 64);
    c.fillStyle = "#fff"; c.font = "bold 34px \"Pretendard Variable\", sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(text, 128, 34);
    texture.needsUpdate = true;
  } };
}

export default class PackingGoods {
  constructor(parent) {
    this.group = new Group();
    parent.add(this.group);
    const solid = () => new MeshLambertMaterial({ color: 0xffffff }), card = () => new MeshLambertMaterial({ map: cardboardTexture() });
    const parts = (geometry) => [new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), 8, { geometry }];
    this.pools = {
      pairs: new Pool(this.group, card(), 256),
      cartons: new Pool(this.group, card(), 128),
      flat: new Pool(this.group, solid(), 256),
      cages: new Pool(this.group, ...parts(makeRollCage().group.children[0].geometry)),
      pallets: new Pool(this.group, ...parts(palletParts(new Kit()).geometry())),
      film: new Pool(this.group, new MeshLambertMaterial({ color: 0xe8f0f6, transparent: true, opacity: 0.32, depthWrite: false }), 8, { cast: false }),
    };
    this.signs = [];
  }

  begin() { for (const p of Object.values(this.pools)) p.begin(); }
  end() { for (const p of Object.values(this.pools)) p.end(); }

  pair(q, x, y, z, w = PAIR.w, h = PAIR.h, d = PAIR.d, ry = 0) {
    this.pools.pairs.put(x, y, z, w - 0.006, h - 0.004, d - 0.006, orderTint(q.orderId), ry);
  }

  // A closed carton with its tape and shipping label. at: centre of its floor.
  carton(p, at, ry = 0, y0 = 0) {
    const c = Math.cos(ry), s = Math.sin(ry), x = at.x + p.x * c + p.z * s, z = at.z - p.x * s + p.z * c, y = y0 + p.y, top = y + p.h / 2;
    this.pools.cartons.put(x, y, z, p.w - 0.008, p.h - 0.004, p.d - 0.008, KRAFT, ry);
    this.pools.flat.put(x, top, z, p.w - 0.01, 0.003, 0.045, TAPE, ry);
    this.pools.flat.put(x + 0.25 * p.w * c, top + 0.002, z - 0.25 * p.w * s, 0.1, 0.004, 0.13, PAPER, ry);
  }

  // The same with its size given, for what moves every frame: x, z of its middle, y0 of its floor.
  box(x, y0, z, w, h, d, ry = 0) {
    this.pools.cartons.put(x, y0 + h / 2, z, w - 0.008, h - 0.004, d - 0.008, KRAFT, ry);
    this.pools.flat.put(x, y0 + h, z, w - 0.01, 0.003, 0.045, TAPE, ry);
    this.pools.flat.put(x + 0.25 * w * Math.cos(ry), y0 + h + 0.002, z - 0.25 * w * Math.sin(ry), 0.1, 0.004, 0.13, PAPER, ry);
  }

  pile(cartons, floor, at, y0, ry = 0) {
    for (const p of stack(cartons, ...floor)) this.carton(p, at, ry, y0);
  }

  station(st, v, i, packer, outPile = true) {
    for (const b of v.shelf.items) this.pair(b, b.x, b.y, b.z);
    const sign = this.signs[i] || (this.signs[i] = textSprite());
    if (!sign.sprite.parent) this.group.add(sign.sprite);
    sign.sprite.position.set(st.x + SHELF.x, SHELF.top + 0.35, st.z + SHELF.z);
    sign.set(v.shelf.over ? t("pg.over", { over: v.shelf.over }) : "");
    if (outPile) this.pile(v.outgoing, FLOOR.PALLET, { x: st.x + OUT_SPOT.x, z: st.z + OUT_SPOT.z }, PALLET_TOP);
    if (v.bench) this.bench(st, v.bench, packer);
  }

  // The job on the bench: unchecked pairs on the left, the open carton filling up, then flaps, tape and label.
  bench(st, b, packer) {
    const { w, h, d } = cartonSize(b.channel, b.count), x = st.x + CARTON_X, z = st.z + CARTON_Z, y = BENCH_TOP, flat = this.pools.flat;
    // The first pair to verify is on top. Keep drawing that same unit until the engine
    // moves it into inside. The hands follow its path, then the tape and waybill.
    const hands = (cx,cy,cz,spread) => {
      if (!packer) return;
      const {human,walker}=packer;
      walker.position.x += Math.max(-.61,Math.min(.62,cx-walker.position.x));
      human.map.spine.rotation.z=-.24;
      human.map.head.rotation.z=-.25;
      human.map.chest.rotation.y=0;
      reachPalm(human,"L",new Vector3(cx-spread,cy,cz));
      reachPalm(human,"R",new Vector3(cx+spread,cy,cz));
    };
    b.waiting.forEach((q, n) => {
      const i=b.waiting.length-1-n, sx=st.x+WAIT_X[i%2], sy=y+PAIR.h*(Math.floor(i/2)+.5);
      if (!packer || n || b.step!=="fill") return this.pair(q,sx,sy,z);
      const phase=b.share*b.count-b.inside.length;
      const ramp=t=>{const a=Math.max(0,Math.min(1,t));return a*a*(3-2*a);};
      const take=ramp((phase-.16)/.2), across=ramp((phase-.36)/.38), drop=ramp((phase-.74)/.23);
      const p=pairInCarton(b.channel,b.inside.length);
      const high=Math.max(sy+.09,y+h+.09);
      const cx=sx+(x+p.x-sx)*across, cy=sy+(high-sy)*take+(y+p.y-high)*drop;
      this.pair(q,cx,cy,z,PAIR.w,PAIR.h,PAIR.d,b.channel==="ecom"?0:across*Math.PI/2);
      const approach=ramp(phase/.16);
      hands(x+(sx-x)*approach+(cx-sx),cy+.12*(1-approach),z+.04,.15+(p.w/2-.15)*across);
    });
    b.inside.forEach((q, i) => { const p = pairInCarton(b.channel, i); this.pair(q, x + p.x, y + p.y, z + p.z, p.w, p.h, p.d); });
    const up = b.step === "box" ? Math.max(0.03, b.share) : 1, shut = b.step === "seal" ? Math.min(1, b.share * 2) : b.step === "label" ? 1 : 0;
    for (const s of [-1, 1]) {
      flat.put(x, y + h * up / 2, z + s * d / 2, w, h * up, 0.008, KRAFT, 0);
      flat.put(x + s * w / 2, y + h * up / 2, z, 0.008, h * up, d, KRAFT_DARK, 0);
      if (up === 1) { // the long flaps: upright and open, folded in when it is sealed
        const reach = d / 2 * shut, stand = d / 2 * (1 - shut);
        if (reach > 0.01) flat.put(x, y + h + 0.004, z + s * (d / 2 - reach / 2), w, 0.006, reach, KRAFT, 0);
        if (stand > 0.01) flat.put(x, y + h + stand / 2, z + s * d / 2, w, stand, 0.006, KRAFT, 0);
      }
    }
    const taped = b.step === "seal" ? Math.max(0, b.share * 2 - 1) : b.step === "label" ? 1 : 0;
    if (b.step==="box") hands(x,y+h*up,z+.08,w/2);
    if (b.step==="seal") hands(taped ? x+w*(taped-.5) : x,y+h+.04,z,taped ? .06 : w*.35);
    if (taped > 0) flat.put(x - w / 2 * (1 - taped), y + h + 0.009, z, w * taped, 0.003, 0.045, TAPE, 0);
    if (b.step === "label") { // from the printer onto the carton
      const t = Math.min(1, b.share * 1.5), lx = st.x + 0.62 + (x + w * 0.25 - st.x - 0.62) * t, lz = st.z - 0.04 + 0.19 * t, ly = 1.14 + (y + h + 0.012 - 1.14) * t;
      hands(lx,ly+.025,lz+.04,.055);
      flat.put(lx, ly, lz, 0.1, 0.004, 0.13, PAPER, 0);
      flat.put(lx, ly + 0.003, lz + 0.02, 0.07, 0.003, 0.03, INK, 0);
    }
  }

  // Carried by a packer at pos/heading (local +x is the walking direction).
  carried(v, pos, heading, cart) {
    const c = Math.cos(heading), s = Math.sin(heading);
    if (cart) this.pile(v.cart, FLOOR.CART, { x: pos.x + CART_X * c, z: pos.z - CART_X * s }, CART_DECK, heading);
    else v.arms.forEach((q, i) => this.pair(q, pos.x + 0.42 * c, 0.85 + (i + 0.5) * PAIR.h, pos.z - 0.42 * s, PAIR.d, PAIR.h, PAIR.w, heading));
  }

  container(c, x, z) {
    const lift = c.onJack ? 0.1 : 0;
    if (c.kind === "CAGE") {
      this.pools.cages.put(x, 0, z, 1, 1, 1, 0xffffff, Math.PI); // open side to the packer
      return this.pile(c.cartons, FLOOR.CAGE, { x, z }, ROLL_CAGE.deckY);
    }
    this.pools.pallets.put(x, lift, z, 1, 1, 1, 0xffffff, Math.PI / 2);
    const placed = stack(c.cartons, ...FLOOR.PALLET);
    for (const p of placed) this.carton(p, { x, z }, 0, PALLET_TOP + lift);
    if (c.film > 0) {
      const h = placed.reduce((m, p) => Math.max(m, p.y + p.h / 2), 0) * c.film;
      this.pools.film.put(x, PALLET_TOP + lift + h / 2, z, 1.03, h, 1.23, 0xffffff, 0);
    }
  }
}
