// All transforms below are observational. The simulation owns the grab, read and placement.
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, Vector3 } from "three";

const v = (x,y,z) => new Vector3(x,y,z);
const down = v(0,-1,0), up = v(0,1,0);
const unit = new BoxGeometry(1,1,1);
const smooth = x => { x = Math.min(1,Math.max(0,x)); return x*x*(3-2*x); };
const arc = (a,b,t) => a + Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;

function part(parent, name, color, size, at, lit = false) {
  const material = lit ? new MeshBasicMaterial({color}) : new MeshLambertMaterial({color});
  const m = new Mesh(unit,material);
  m.name = name;
  m.scale.set(...size);
  m.position.set(...at);
  parent.add(m);
  return m;
}

// A printed visual identifier. The engine reads the product identifier, not pixels.
function makeLabel(parcel) {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const label = part(parcel,"Product label",0xffffff,[.148,.001,.06],[0,.073,0]);
  const texture = new CanvasTexture(canvas);
  label.material.map = texture;
  let previous;
  return code => {
    if (previous === code) return;
    previous = code;
    ctx.fillStyle = "#fff"; ctx.fillRect(0,0,256,96);
    ctx.fillStyle = "#101418";
    let x = 10;
    for (const ch of String(code || "SKU").repeat(12)) {
      if (x >= 240) break;
      const bits = ch.charCodeAt(0);
      ctx.fillRect(x,8,2+(bits&3),53);
      x += 5+(bits&3)+((bits>>2)&3);
    }
    ctx.font = "bold 22px monospace";
    ctx.fillText(String(code),10,85,233);
    texture.needsUpdate = true;
  };
}

export function handheld(rig,parcel) {
  const group = new Group();
  group.visible = false;
  group.name = "RF terminal";
  rig.add(group);
  part(group,"Rubber shell",0x242c32,[.085,.036,.16],[0,0,0]);
  part(group,"Bumper",0xe67926,[.09,.041,.026],[0,0,-.07]);
  part(group,"Reader",0x101b21,[.063,.021,.009],[0,0,-.085]);
  part(group,"Display",0xcce6e8,[.069,.004,.092],[0,.019,-.012],true);
  part(group,"Keys",0x71818a,[.062,.004,.017],[0,.019,.056]);
  const light = part(group,"Read status",0xff8833,[.053,.005,.012],[0,.021,.02],true);
  const beam = part(group,"Scan line",0xff4025,[.0015,.0015,1],[0,0,0],true);
  // A visible support for the uppermost boxes beyond standing reach.
  const step = new Group();
  step.name = "High shelf step";
  step.visible = false;
  rig.add(step);
  part(step,"Deck",0x4a5660,[.37,.045,.41],[0,.2375,0]);
  for (const z of [-.17,.17]) part(step,"Support",0xe19335,[.34,.215,.045],[0,.1075,z]);
  return {group,light,beam,step,print:makeLabel(parcel)};
}

// Analytic two-link IK. Solve in the shoulder parent frame, keep the elbow below
// and outside the wrist, and include the 55 mm from wrist to palm in the lower link.
export function reachPalm(human,side,worldTarget) {
  const m = human.map, shoulder=m["shoulder"+side], elbow=m["forearm"+side], hand=m["hand"+side];
  const chest = shoulder.parent;
  chest.updateWorldMatrix(true,false);
  const axis = chest.worldToLocal(worldTarget.clone()).sub(shoulder.position);
  const upper=elbow.position.length(), lower=hand.position.length()+.055;
  const d = Math.max(Math.abs(upper-lower)+.0001,Math.min(upper+lower-.0001,axis.length()));
  axis.normalize();
  const pole = v(-.35,-1,side==="L" ? -.48 : .48);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along = (upper*upper-lower*lower+d*d)/(2*d);
  const bend = axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)));
  const fore = axis.multiplyScalar(d).sub(bend).normalize();
  shoulder.quaternion.setFromUnitVectors(down,bend.normalize());
  fore.applyQuaternion(shoulder.quaternion.clone().invert());
  elbow.quaternion.setFromUnitVectors(down,fore);
  hand.quaternion.identity();
  hand.updateWorldMatrix(true,false);
  return hand.localToWorld(v(0,-.055,0));
}

export function clearHandling(u) {
  u.device.group.visible = false;
  u.device.step.visible = false;
  u.human.group.rotation.y = 0;
  u.human.group.position.set(0,0,0);
  u.parcel.visible = false;
  if (u.releaseSlot) { u.releaseSlot(); u.releaseSlot = null; }
}

// An observer-only mask keeps the selected carton off the rack while in hand.
export function maskSlot(u, stock, loc, slot) {
  if (!slot || !loc.stockRow) return;
  if (u.releaseSlot) u.releaseSlot();
  const held = loc.heldSlots || (loc.heldSlots = new Set());
  held.add(slot);
  stock.drawRow(loc.stockRow);
  u.releaseSlot = () => {
    held.delete(slot);
    stock.drawRow(loc.stockRow);
  };
}

export function renderHandling(u, source, order, code, reach, pull, place, scanning, retry, paper=false) {
  const {rig,human,parcel,device,trolley} = u;
  const m = human.map;
  rig.updateWorldMatrix(true,false);
  trolley.group.updateWorldMatrix(true,false);
  const from = rig.worldToLocal(v(source.x,source.y,source.z));
  const slot = trolley.nextSlotForOrder(order);
  const to = v(slot.x,slot.y,slot.z).applyMatrix4(trolley.group.matrix);
  const start = -Math.atan2(from.z,from.x);
  // Approach the open side of the cart, including for the far compartment.
  const cartYaw = trolley.group.rotation.y;
  const nearSide = v(0,0,1).applyQuaternion(trolley.group.quaternion);
  const sign = nearSide.dot(from.clone().sub(trolley.group.position)) < 0 ? -1 : 1;
  const end = cartYaw + sign*Math.PI/2;
  // Reserve the tail of the placement for letting go and returning to the handle.
  const release = smooth((place-.84)/.16);
  place = Math.min(1, place/.84);
  const grip = smooth(reach);
  const take = smooth(pull);
  const yaw = arc(arc(0,start,grip),end,smooth((place-.03)/.62));
  const turn = new Quaternion().setFromAxisAngle(up,yaw);
  const local = (x,y,z) => v(x,y,z).applyQuaternion(turn);
  const world = a => rig.localToWorld(a.clone());

  // Withdraw horizontally before lifting. Move above the tote rim before lowering.
  const box = from.clone().lerp(local(.43,1.14,-.09),take);
  box.addScaledVector(local(-.14,0,0),Math.sin(Math.PI*take));
  const outside = to.clone().addScaledVector(nearSide,sign*.55-slot.z);
  outside.y += .05;
  box.lerp(outside,smooth(place/.67)).lerp(to,smooth((place-.67)/.33));
  const high = from.y>2.01;
  const rise = high ? .26*smooth((reach-.14)/.58)*(1-smooth((pull-.28)/.55)) : 0;
  const insert = smooth((place-.67)/.33);
  const pitch = Math.min(1,Math.max(0,(1.12-box.y+rise)/1.02)+.12*insert);
  human.updatePose({mode:"idle"});
  human.group.rotation.y = arc(yaw,0,release);
  // A step towards the actual slot allows the arm to stay at its anatomical length.
  const reachDistance = .44+.16*pitch-.22*smooth((box.y-rise-1.65)/.4);
  const clearance = Math.max(0,.55-sign*slot.z-reachDistance)*insert;
  const stance = box.clone().sub(local(reachDistance+clearance,0,-.08));
  stance.y = 0;
  human.group.position.copy(stance.multiplyScalar(grip*(1-release)));
  device.step.visible = high && place===0;
  if (device.step.visible) {
    device.step.rotation.y = start;
    device.step.position.set(from.x,0,from.z).sub(v(.38,0,-.08).applyAxisAngle(up,start));
    human.group.position.lerp(device.step.position, smooth(reach)*(1-smooth(pull/.65)));
  }
  const knee = Math.sqrt(pitch)*grip*1.34*(1-release);
  m.root.position.y = .92-.81*(1-Math.cos(knee))+rise;
  const stride = Math.sin(Math.PI*2*(grip+take+smooth(place)+release));
  for (const side of ["L","R"]) {
    const swing = (side==="L" ? 1 : -1)*stride*.23*(1-pitch);
    const lift = Math.max(0,swing);
    m["thigh"+side].rotation.z = knee+swing+lift;
    m["shin"+side].rotation.z = -2*(knee+lift);
    m["foot"+side].rotation.z = knee-swing+lift;
  }
  m.spine.rotation.z = -.05-grip*(1-release)*Math.min(1.12,pitch*1.1+clearance*1.9);
  m.head.rotation.z = grip*(1-release)*(box.y>1.55 ? .42 : -.22+.35*pitch);
  const offset = local(-.075,-.088,-.055);
  const target = local(.39,1.05,-.2).lerp(box.clone().add(offset),grip);
  target.lerp(v(.4,1.05,-.2),release);
  const palm = reachPalm(human,"L",world(target));
  const held = release>0 ? to : rig.worldToLocal(palm).sub(offset);
  parcel.visible = reach>=1;
  parcel.position.copy(world(held));
  parcel.quaternion.copy(rig.quaternion).multiply(turn);
  device.print(code);
  device.group.visible = !paper;
  const aim = held.clone().add(local(0,.074,0));
  const lens = aim.clone().add(local(-.10,.18,.20));
  const direction = aim.clone().sub(lens).normalize();
  const read = smooth((pull-.3)/.7)*(1-smooth(place/.42));
  const gripR = local(.29+.21*pitch-.22*insert,1.02-.6*pitch+rise,.27).add(human.group.position);
  const handle = gripR.lerp(lens.clone().addScaledVector(direction,-.085),read);
  const palmR = reachPalm(human,"R",world(handle.lerp(v(.4,1.05,.2),release)));
  device.group.position.copy(rig.worldToLocal(palmR));
  device.group.quaternion.setFromUnitVectors(v(0,0,-1),direction);
  device.light.material.color.setHex(retry ? 0xe04427 : scanning ? 0x25b884 : 0xffa132);
  device.beam.visible = scanning && read>.98;
  const length = device.group.position.distanceTo(aim)-.085;
  device.beam.scale.z = Math.max(0,length);
  device.beam.position.z = -.085-length/2;
}
