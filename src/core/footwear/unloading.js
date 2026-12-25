// Move the existing trolley instance. popNextOrderBox rebuilds its matrices at
// handoff, when the shelf takes ownership. No independently timed prop or stock.
import {Matrix4, Quaternion, Vector3} from "three";
import {PAIR, SHELF} from "../sim/shelfLayout";
import {compartmentSlotLocal, TROLLEY_BOX} from "./props";
import {reachPalm} from "./handling";

const smooth = t => { const x=Math.min(1,Math.max(0,t)); return x*x*(3-2*x); };
const vec = (x,y,z) => new Vector3(x,y,z);

export function renderUnload(u,state,table) {
  const {t,compartmentIndex,slot,index}=state;
  const {human,rig,trolley}=u;
  const tote=trolley.allocator.totes[compartmentIndex];
  if (!tote?.boxes.length) return;
  // Earlier totes have been emptied. The last instance of this tote leaves first.
  const n=tote.boxes.length-1;
  const p=compartmentSlotLocal(compartmentIndex,n);
  const cart=trolley.group;
  cart.updateWorldMatrix(true,false);
  const start=cart.localToWorld(vec(p.x,p.y,p.z));
  const dest=vec(slot.x,slot.y,slot.z);
  const edge=table.z+SHELF.z-SHELF.depth/2;
  const dock=vec(table.x+SHELF.x,0,edge-.40);
  const foot=vec(start.x-.52,0,start.z);
  // Face the trolley, then turn to the shelf and push the pair along the deck.
  const back=smooth(t/.25), lift=smooth((t-.28)/.18), walk=smooth((t-.42)/.38);
  const insert=smooth((t-.80)/.20);
  const pos=(index ? dock.clone() : rig.position.clone()).lerp(foot,back).lerp(dock,walk);
  const yaw=-Math.PI/2*(1-back+walk);
  human.group.position.copy(rig.worldToLocal(pos.clone()));
  human.group.rotation.y=yaw-rig.rotation.y;
  const forward=vec(Math.cos(yaw),0,-Math.sin(yaw));
  const side=vec(-forward.z,0,forward.x);
  const carry=pos.clone().addScaledVector(forward,.36);
  carry.y=1.06+.055*Math.sin(Math.PI*walk);
  const box=start.clone().lerp(carry,lift)
    .lerp(vec(slot.x,slot.y,edge-.11),smooth((walk-.55)/.45)).lerp(dest,insert);
  const stride=2*Math.PI*(back+walk)/3.85;
  human.updatePose({mode:"walk",stride});
  const m=human.map;
  const low=Math.max(0,Math.min(1,(1.05-box.y)/.76))*back;
  const knee=Math.sqrt(low)*1.18;
  m.root.position.y-=.81*(1-Math.cos(knee));
  for(const s of ["L","R"]) {
    m["thigh"+s].rotation.z+=knee;
    m["shin"+s].rotation.z-=2*knee;
    m["foot"+s].rotation.z+=knee;
  }
  if (human.groundFeet) human.groundFeet(0);
  m.spine.rotation.z=-.09-.75*low-.26*insert;
  m.head.rotation.z=.28*(box.y-1.18);
  const rest=pos.clone().addScaledVector(forward,.34);
  rest.y=1.04;
  const grip=rest.lerp(box,back).addScaledVector(forward,-.10*insert);
  // The last part is a slide across the receiving deck, beyond arm's reach.
  if (insert>0) grip.z=Math.min(grip.z,edge+.22);
  grip.y-=.05;
  reachPalm(human,"L",grip.clone().addScaledVector(side,-.135));
  reachPalm(human,"R",grip.clone().addScaledVector(side,.135));
  // Keep the carton in the cart's coordinate system until clear of its tray.
  const q=cart.getWorldQuaternion(new Quaternion()).slerp(new Quaternion(),walk);
  const scale=vec(1,1,1).lerp(vec(PAIR.w/TROLLEY_BOX.w,PAIR.h/TROLLEY_BOX.h,PAIR.d/TROLLEY_BOX.d),walk);
  const world=new Matrix4().compose(box,q,scale);
  trolley.loaded.setMatrixAt(n,world.premultiply(cart.matrixWorld.clone().invert()));
  trolley.loaded.instanceMatrix.needsUpdate=true;
}
