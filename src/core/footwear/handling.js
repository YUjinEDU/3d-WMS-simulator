// All transforms below are observational. The simulation owns the grab, read and placement.
import { BoxGeometry, BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, Vector3 } from "three";
import { SCANNER_FROM_LABEL } from "../sim/pdaGeometry";
import { terminalView } from "../session/scanText";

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

// The engine reads identifiers. Use their EAN-13 modules on the printed label as well.
const odd = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const parity = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
export function labelBars(code) {
  if (!/^\d{13}$/.test(code)) return "";
  const right = digit => odd[digit].replace(/[01]/g,b=>b==="1"?"0":"1");
  const left = [...code.slice(1,7)].map((d,i)=>parity[code[0]][i]==="L" ? odd[d] : [...right(d)].reverse().join(""));
  return "101"+left.join("")+"01010"+[...code.slice(7)].map(right).join("")+"101";
}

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
    const bars = labelBars(String(code));
    for (let i=0;i<bars.length;i++) if (bars[i]==="1") ctx.fillRect(33+2*i,8,2,53);
    ctx.font = "bold 22px monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(code),128,bars?85:56,233);
    texture.needsUpdate = true;
  };
}

function displayScreen(surface) {
  const canvas=document.createElement("canvas");
  canvas.width=192; canvas.height=256;
  const ctx=canvas.getContext("2d"), map=new CanvasTexture(canvas);
  surface.material.map=map;
  // Render a default crisp WMS terminal screen immediately so standalone previews also show a live display.
  function drawDefault(code) {
    ctx.fillStyle="#eef3f5"; ctx.fillRect(0,0,192,256);
    ctx.fillStyle="#1b3244"; ctx.fillRect(0,0,192,50);
    ctx.font='bold 22px "Pretendard Variable", sans-serif'; ctx.fillStyle="#ffffff"; ctx.fillText("P1   08/24",12,33);
    ctx.fillStyle="#178556"; ctx.fillRect(10,62,172,36);
    ctx.fillStyle="#ffffff"; ctx.font='bold 20px "Pretendard Variable", sans-serif'; ctx.fillText("SCAN READY",24,87);
    ctx.fillStyle="#1e2932"; ctx.font="bold 18px monospace";
    ctx.fillText("LOC: P-01-12",12,128);
    ctx.fillText("TOTE: A  QTY:1",12,158);
    ctx.fillStyle="#455562"; ctx.font="bold 16px monospace";
    ctx.fillText(code || "2000000000015",12,192);
    ctx.fillStyle="#d8e3e8"; ctx.fillRect(12,210,168,30);
    ctx.fillStyle="#1b3244"; ctx.font='bold 16px "Pretendard Variable", sans-serif'; ctx.fillText("WMS RF LINK OK",28,231);
    map.needsUpdate=true;
  }
  drawDefault();
  let last;
  return (sim,p) => {
    const d=p.pda;
    const key=[p.id,p.batchId,p.stopCursor,d?.stage,d?.attempt,d?.code].join("/");
    if(last===key) return;
    last=key;
    const view=terminalView(sim,p.id);
    ctx.fillStyle="#eef3f5";ctx.fillRect(0,0,192,256);
    ctx.fillStyle="#1b3244";ctx.fillRect(0,0,192,48);
    ctx.font='bold 23px "Pretendard Variable", sans-serif';ctx.fillStyle="#fff";ctx.fillText(view.id+"   "+view.done+"/"+view.total,10,33);
    ctx.fillStyle=view.tone==="bad"?"#b82920":"#178556";
    ctx.fillRect(10,56,172,34);
    ctx.fillStyle="#fff";ctx.font='bold 19px "Pretendard Variable", sans-serif';ctx.fillText(view.state,16,80,160);
    ctx.fillStyle="#22303a";ctx.font='bold 19px "Pretendard Variable", sans-serif';
    for (const [i,[,value]] of view.rows.slice(0,4).entries()) ctx.fillText(String(value),10,122+i*32,170);
    map.needsUpdate=true;
  };
}

// Triangular laser scan fan spreading from the front imager window (z=0) to the barcode (z=-1).
function makeScanFan() {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute([
    -0.014, 0, 0,   0.014, 0, 0,   0.056, 0, -1,
    -0.014, 0, 0,   0.056, 0, -1, -0.056, 0, -1,
  ], 3));
  const mat = new MeshBasicMaterial({ color: 0xff2416, transparent: true, opacity: 0.24, side: DoubleSide, depthWrite: false });
  const m = new Mesh(geo, mat);
  m.name = "Scan fan";
  return m;
}

export function handheld(rig,parcel) {
  const group = new Group();
  group.visible = false;
  group.name = "RF terminal";
  rig.add(group);
  // Rugged industrial gun-grip RF terminal (Zebra MC9300 / Honeywell CK65 style)
  part(group,"Rubber shell",0x20262b,[.082,.034,.175],[0,0,.008]);
  // Protective orange rubber drop bumpers (front head + rear tail)
  part(group,"Head bumper",0xe86d1c,[.090,.042,.034],[0,.002,-.064]);
  part(group,"Tail bumper",0xe86d1c,[.086,.038,.018],[0,0,.092]);
  // Recessed dark glass 1D/2D imager scan window at z = -0.085 (exact lens reference)
  part(group,"Reader bezel",0x12171b,[.068,.028,.012],[0,.002,-.081]);
  part(group,"Reader",0x0a1116,[.056,.018,.006],[0,.002,-.085]);
  // Ergonomic angled pistol grip + yellow trigger button underneath
  const grip = part(group,"Pistol grip",0x1b2025,[.038,.092,.042],[0,-.054,.024]);
  grip.rotation.x = 0.24;
  const trigger = part(group,"Scan trigger",0xf2b400,[.024,.028,.018],[0,-.038,-.002]);
  trigger.rotation.x = 0.24;
  // Bright backlit 4.3" LCD screen framed by a dark bezel on the top (+Y) face
  part(group,"Screen bezel",0x111518,[.074,.005,.096],[0,.017,-.014]);
  const display=displayScreen(part(group,"Display",0xffffff,[.066,.004,.086],[0,.0195,-.014],true));
  // Tactile physical numeric keypad + prominent yellow scan key below the display
  part(group,"Keypad plate",0x2e363d,[.068,.004,.054],[0,.018,.060]);
  part(group,"Scan key",0xf2b400,[.026,.005,.014],[0,.020,.041],true);
  for (let r = 0; r < 3; r++) {
    for (let c = -1; c <= 1; c++) {
      part(group,"Key",0x66737d,[.014,.004,.009],[c*.020,.020,.056+r*.012]);
    }
  }
  const light = part(group,"Read status",0x25b884,[.052,.005,.008],[0,.021,-.062],true);
  // Crisp red laser beam core + wide fan cone + horizontal laser line on the barcode
  const beam = part(group,"Scan line",0xff1f14,[.0035,.0035,1],[0,0,0],true);
  const fan = makeScanFan();
  fan.position.set(0, 0, -.085);
  group.add(fan);
  const spot = part(group,"Scan spot",0xff160e,[.105,.004,.007],[0,0,0],true);
  // A visible support for the uppermost boxes beyond standing reach.
  const step = new Group();
  step.name = "High shelf step";
  step.visible = false;
  rig.add(step);
  part(step,"Deck",0x4a5660,[.37,.045,.41],[0,.2375,0]);
  for (const z of [-.17,.17]) part(step,"Support",0xe19335,[.34,.215,.045],[0,.1075,z]);
  return {group,light,beam,fan,spot,step,display,print:makeLabel(parcel)};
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

export function renderHandling(u, source, order, code, reach, pull, place, scanning, retry, paper=false, reaim=0, fault=null) {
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
  const box = from.clone().lerp(local(.43,1.136,-.09),take);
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
  const reachDistance = .43+.16*pitch-.22*smooth((box.y-rise-1.65)/.4);
  const clearance = Math.max(0,.55-sign*slot.z-reachDistance)*insert;
  const stance = box.clone().sub(local(reachDistance+clearance,0,-.09));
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
  if (human.groundFeet) human.groundFeet(rise);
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
  // Turn the whole box in the palm. The label is fixed to the cardboard.
  if (fault==="turned") {
    const flip = Math.PI*(1-smooth(reaim));
    const base = .0725*Math.abs(Math.cos(flip))+.135*Math.abs(Math.sin(flip));
    parcel.position.y += base-.0725;
    parcel.rotateX(flip);
  }
  device.print(code);
  device.group.visible = !paper;
  const aim = held.clone().add(local(0,.074,0));
  const {x,y,z} = SCANNER_FROM_LABEL;
  const lens = aim.clone().add(local(x,y,z));
  const targetLabel = fault==="shelf" ? aim.clone().add(local(.34,0,0)) : aim;
  const direction = targetLabel.clone().sub(lens).normalize();
  const read = smooth((pull-.3)/.7)*(1-smooth(place/.42))*(1-.48*Math.sin(Math.PI*reaim));
  const gripR = local(.29+.21*pitch-.22*insert,1.02-.6*pitch+rise,.27).add(human.group.position);
  const handle = gripR.lerp(lens.clone().addScaledVector(direction,-.085),read);
  const palmR = reachPalm(human,"R",world(handle.lerp(v(.4,1.05,.2),release)));
  device.group.position.copy(rig.worldToLocal(palmR));
  // Orient -Z strictly along the scan direction while keeping the LCD display (+Y) facing upward toward operator/camera.
  const lookM = new Matrix4().lookAt(v(0,0,0), direction, up);
  device.group.quaternion.setFromRotationMatrix(lookM);
  device.light.material.color.setHex(retry ? 0xe04427 : scanning ? 0x25b884 : 0xffa132);
  device.beam.visible = scanning && read>.98;
  const length = device.group.position.distanceTo(targetLabel)-.085;
  device.beam.scale.z = Math.max(0,length);
  device.beam.position.z = -.085-length/2;
  if (device.fan) {
    device.fan.visible = device.beam.visible;
    device.fan.scale.z = Math.max(0, length);
  }
  if (device.spot) {
    device.spot.visible = device.beam.visible;
    device.spot.position.z = -.085 - Math.max(0, length);
  }
}
