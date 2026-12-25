import * as T from "three";
import { createHumanPicker } from "../../src/core/footwear/human";
import { handheld, renderHandling, clearHandling } from "../../src/core/footwear/handling";
import { makePickingTrolley } from "../../src/core/footwear/props";
import { readable, scanPose } from "../../src/core/sim/pda";

const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(960,540);
document.body.style.margin="0";
document.body.appendChild(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color(0xe7ebed);
scene.add(new T.HemisphereLight(0xffffff,0x828089,1));
const sun = new T.DirectionalLight(0xfff6ed,.65);
sun.position.set(3,5,2);
scene.add(sun,new T.GridHelper(8,32,0xb8bdc0,0xd3d9dd));
const camera = new T.PerspectiveCamera(32,16/9,.01,30);
const rig = new T.Group(), human = createHumanPicker(), trolley = makePickingTrolley();
const parcel = new T.Mesh(new T.BoxGeometry(.35,.145,.27),new T.MeshLambertMaterial({color:0xb48455}));
rig.add(human.group,trolley.group);
trolley.group.position.x=1.02;
const device=handheld(rig,parcel);
const u={rig,human,trolley,parcel,device};
scene.add(rig,parcel);
const v = (x,y,z)=>new T.Vector3(x,y,z);

const shelf = new T.Mesh(new T.BoxGeometry(.85,.04,.43),new T.MeshLambertMaterial({color:0x556573}));
const stored = new T.Mesh(parcel.geometry,parcel.material);
rig.add(shelf,stored);
const posts = [-.415,.415].map(x=>{
  const post = new T.Mesh(new T.BoxGeometry(.035,2.38,.04),shelf.material);
  post.position.set(x,1.19,0);
  rig.add(post);
  return post;
});
window.frame = (height,side,pull,place,index=0,angle=0,reach=1,fault=null) => {
  stored.position.set(0,height,side*.92);
  stored.visible=reach<1;
  shelf.position.set(0,height-.094,side*.92);
  for (const post of posts) post.position.z=side*1.1;
  rig.rotation.y=angle;
  rig.position.set(.3,0,-.25);
  rig.updateMatrixWorld(true);
  const source=rig.localToWorld(v(0,height,side*.92));
  trolley.clear();
  for(let i=0;i<index;i++) trolley.placeOrderBox("TEST",new T.Color(0xab7546));
  renderHandling(u,source,"TEST","2000000000015",reach,pull,place,pull===1 && !place,false,false,0,fault);
  scene.updateMatrixWorld(true);
  const palm=human.map.handL.localToWorld(v(0,-.055,0));
  const lens=device.group.localToWorld(v(0,0,-.085));
  const end=device.group.localToWorld(v(0,0,-.085-device.beam.scale.z));
  const aim=parcel.localToWorld(v(0,.074,0));
  const label = parcel.getObjectByName("Product label");
  const normal=v(0,1,0).transformDirection(label.matrixWorld);
  const physical=readable({lens,aim:end,label:label.getWorldPosition(v(0,0,0)),normal});
  const expected=scanPose().lens;
  const localLens=human.group.worldToLocal(lens.clone());
  const slot=trolley.nextSlotForOrder("TEST");
  const dest=trolley.group.localToWorld(v(slot.x,slot.y,slot.z));
  const c=rig.position;
  camera.position.copy(c).add(v(3.75,2.27,3.95*side));
  camera.lookAt(c.x+.25,1.14,c.z+side*.32);
  renderer.render(scene,camera);
  return {
    physical, opticalError:localLens.distanceTo(expected),
    contact:palm.distanceTo(parcel.localToWorld(v(-.075,-.088,-.055))),
    grab:parcel.position.distanceTo(source), placed:parcel.position.distanceTo(dest),
    aim:end.distanceTo(aim), range:lens.distanceTo(aim)
  };
};
window.finish=()=>{clearHandling(u);return !parcel.visible && !device.group.visible && !device.step.visible;};
