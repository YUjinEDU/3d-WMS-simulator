// @ts-check
"use strict";
// What may be drawn from the unload shelf to the truck: every item carries the id of the engine object it stands for,
// and nothing else is drawn. Pure (no three.js); PackingStation.js only turns it into meshes. World metres.
const {shelfPlace, OVERFLOW} = require("../sim/shelfLayout");
const {packStepOf} = require("../sim/subsystems/packers");
const {CAGE_LOAD_SEC, LOT_LOAD_SEC, jackLead} = require("../sim/subsystems/outbound");

const DEPTH = {A:7.1, B:13.4, C:7.1}; // inside length of the trailers (footwear/assets/vehicles.js TRAILER_TYPES)
const PUSH = 0.7; // share of the loading time in which the container moves; the rest is the way back
const clamp = x => Math.max(0,Math.min(1,x));

// Outside of a carton (m): one stack of up to 3 pairs as a parcel, 3 x 2 pairs for a store.
function cartonSize(channel, units) {
  return channel === "ecom" ? {w:0.36, h:0.03+0.12*Math.max(1,units), d:0.22} : {w:0.6, h:0.32, d:0.4};
}
/** Where pair `i` lies in its carton, from the centre of the carton's floor. */
function pairInCarton(channel, i) {
  return channel === "ecom" ? {x:0, y:0.01+0.12*(i+0.5), z:0, w:0.33, h:0.115, d:0.19} :
    {x:(i%3-1)*0.195, y:0.01+0.12*(Math.floor(i/3)+0.5), z:0, w:0.19, h:0.115, d:0.33};
}
/** Cartons stacked on a W x D floor in rows and layers, in the order they came. Centres; y from that floor. */
function stack(cartons, W, D) {
  const out = [];
  let x = 0, z = 0, y = 0, deep = 0, high = 0, row = 0, layer = 0; // row, layer: index of their first carton
  const closeRow = () => { for (const p of out.slice(row)) p.x -= x/2; row = out.length; x = 0; z += deep; deep = 0; };
  const closeLayer = () => { for (const p of out.slice(layer)) p.z -= z/2; layer = out.length; z = 0; y += high; high = 0; };
  for (const c of cartons) {
    let {w,h,d} = cartonSize(c.channel,c.units);
    if (Math.floor(W/d)*Math.floor(D/w) > Math.floor(W/w)*Math.floor(D/d)) [w,d] = [d,w];
    if (x+w > W+1e-6) closeRow();
    if (z+d > D+1e-6) { closeRow(); closeLayer(); }
    out.push({carton:c, x:x+w/2, y:y+h/2, z:z+d/2, w, h, d});
    x += w; deep = Math.max(deep,d); high = Math.max(high,h);
  }
  closeRow(); closeLayer();
  return out;
}
const FLOOR = {CAGE:[0.74,0.68], PALLET:[1.0,1.2], LOT:[1.0,1.2], CART:[0.85,0.62]};

/** Pairs on the shelf of one table, standing on each other in the order they were put there. */
function shelfItems(sim, st) {
  const height = new Map(), items = [];
  let over = 0;
  for (const q of sim.pairsOnShelf(st.index).sort((a,b)=>a.no-b.no)) {
    if (q.column === OVERFLOW) { over++; continue; }
    const rank = height.get(q.column) || 0;
    height.set(q.column,rank+1);
    items.push({id:q.id, orderId:q.orderId, ...shelfPlace(st,q.column,rank)});
  }
  return {items, over};
}

function stationView(sim, st) {
  const w = st.packer, job = st.activeJob, packing = job && (!w || w.phase === "pack");
  const step = packing ? packStepOf(job) : null;
  // The direct flow has no single pairs, only how many: numbered, filled by the share of the time.
  const pairs = job?.pairs || Array.from({length:job?.count || 0},(_,i)=>({id:job.orderId+"/"+i, orderId:job.orderId,
    verifiedAt:step && (step.key === "seal" || step.key === "label" || step.key === "fill" && step.share*job.count >= i+1) ? 0 : undefined}));
  return {
    shelf:w ? shelfItems(sim,st) : {items:[], over:0},
    bench:packing ? {channel:job.channel, orderId:job.orderId, step:step.key, share:step.share, count:job.count,
      waiting:pairs.filter(q=>q.verifiedAt === undefined), inside:pairs.filter(q=>q.verifiedAt !== undefined)} : null,
    outgoing:st.outgoing || [],
    cart:w ? w.load : [],
    arms:w && !packing ? pairs.filter(q=>q.table === null) : []
  };
}

// The place of the k-th container of a load: from the nose, two abreast (26 pallets fill the Bay B trailer). dx: how far the truck is from its dock position.
function truckPlace(sim, bay, k, dx = 0) {
  const dock = sim.anchors["dock"+bay];
  return {x:sim.bounds.east+0.15+dx+DEPTH[bay]-0.7-Math.floor(k/2)*(bay === "B" ? 1.02 : 1.3), z:dock.z+(k%2 ? 0.6 : -0.6)};
}
const between = (a, b, f) => ({x:a.x+(b.x-a.x)*f, z:a.z+(b.z-a.z)*f});
// Along a way at an even pace.
function along(points, f) {
  const len = points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.z-points[i].z));
  let d = clamp(f)*len.reduce((a,b)=>a+b,0);
  for (let i = 0; i < len.length; i++) {
    if (d <= len[i]) return between(points[i],points[i+1],len[i] ? d/len[i] : 0);
    d -= len[i];
  }
  return points[points.length-1];
}
// Bay A cages and the Bay C lot: the engine has one loading time per container; the way is drawn across it:
// out of the row, along the door axis, then to the place inside.
function pushed(sim, bay, from, k, t) {
  const dock = sim.anchors["dock"+bay], to = truckPlace(sim,bay,k), way = [from,{x:from.x, z:dock.z},{x:dock.x+0.6, z:dock.z+(to.z-dock.z)*0.8},to];
  const out = t < PUSH, at = along(way,out ? t/PUSH : 1-(t-PUSH)/(1-PUSH));
  return {at:out ? at : to, person:{bay, x:at.x-0.95, z:at.z, heading:out ? 0 : Math.PI, pushing:out, travel:t}};
}

/** All containers with a carton in them, and the people who push them. */
function outboundView(sim) {
  const {bayA, bayB, bayC} = sim.outbound, containers = [], people = [];
  const add = (c, at, more = {}) => { if (c.cartons.length) containers.push({id:c.id, kind:c.kind, cartons:c.cartons, x:at.x, z:at.z, film:0, onJack:false, ...more}); };
  const parked = (c, bay, i) => c.kind === "LOT" || c.slot !== undefined ? sim.floorSpot(c) : // direct flow: no floor spots, side by side
    bay === "A" ? sim.anchors.bayACageSlots[Math.min(i,3)] : {x:sim.anchors.bayBPalletBuild.x-i*1.7, z:sim.anchors.bayBPalletBuild.z};

  const loadingA = bayA.truck.state === "loading", inA = bayA.truck.load?.containers.length || 0;
  bayA.readyCages.forEach((c,i)=>{
    if (i || !loadingA) return add(c,parked(c,"A",i));
    const move = pushed(sim,"A",parked(c,"A",0),inA,clamp(bayA.truck.elapsed/CAGE_LOAD_SEC));
    add(c,move.at);
    people.push(move.person);
  });
  add(bayA.openCage,parked(bayA.openCage,"A",bayA.readyCages.length));

  const sh = bayB.shuttle, inB = bayB.truck.load?.containers.length || 0;
  const pose = sh.path || !sim.traffic.packLine ? sh : sim.jackHome(); // before its first trip
  let jack = {x:pose.x, z:pose.z, heading:pose.heading+(sim.traffic.packLine && jackLead(sh) > 0 ? Math.PI : 0), loaded:Boolean(sh.load),
    moving:sh.active && sh.phase !== "load", active:sh.active};
  bayB.readyPallets.forEach((c,i)=>add(c,parked(c,"B",i),{film:1}));
  if (bayB.wrapPallet) add(bayB.wrapPallet,parked(bayB.wrapPallet,"B"),{film:clamp(1-bayB.wrapTimer/bayB.wrapPallet.wrapSec)});
  add(bayB.openPallet,parked(bayB.openPallet,"B",bayB.readyPallets.length),{film:bayB.wrapping && !bayB.wrapPallet ? 0.5 : 0});
  if (sh.load) {
    const t = sh.phase === "load" ? clamp(sh.elapsed/sim.jackLoadSec()) : 0, to = truckPlace(sim,"B",inB), way = [{x:sh.x, z:sh.z},to];
    const at = along(way,t < 0.5 ? t/0.45 : (1-t)/0.45), down = t >= 0.5;
    jack = {...jack, x:at.x, z:at.z, loaded:!down, moving:sh.phase !== "load" || Math.abs(t-0.5) > 0.05};
    add(sh.load,down ? to : at,{film:1, onJack:!down});
  }

  const c = bayC.truck, loadingC = c.state === "loading";
  add(bayC.lot,parked(bayC.lot));
  for (const [bay,b] of [["A",bayA],["B",bayB],["C",bayC]]) {
    const dx = Math.max(0,b.truck.x-(sim.bounds.east+3.2));
    (b.truck.load?.containers || []).forEach((box,k)=>{
      if (bay === "C" && loadingC && sim.traffic.packLine) { // closed and loaded at the start of the move
        const move = pushed(sim,"C",sim.floorSpot(box),k,clamp(c.elapsed/LOT_LOAD_SEC));
        people.push(move.person);
        return add(box,move.at);
      }
      add(box,truckPlace(sim,bay,k,dx),{film:bay === "B" ? 1 : 0});
    });
  }
  return {containers, people, jack};
}

const packingView = sim => ({stations:sim.packStations.map(st=>stationView(sim,st)), ...outboundView(sim)});
module.exports = {cartonSize, pairInCarton, stack, FLOOR, packingView, outboundView};
