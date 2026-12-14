import * as T from "three";
import { createHumanPicker } from "../../src/core/footwear/human";
import { makePickingTrolley } from "../../src/core/footwear/props";
import { makeOrderPicker, makeEcomPackStation } from "../../src/core/footwear/assets";
import { simulate } from "../movement_scenes";

const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1280,800);
document.body.style.margin=0;
document.body.appendChild(renderer.domElement);
let trails=true, last;
window.onkeydown=e=>{ if(e.key==="t"){trails=!trails;window.show(...last);} };
window.show=(name,tick,top)=>{
  last=[name,tick,top];
  const scene=new T.Scene();
  scene.background=new T.Color(0xe7ebed);
  scene.add(new T.HemisphereLight(0xffffff,0x938579,1.05));
  const sun=new T.DirectionalLight(0xfff4df,.85);
  sun.position.set(-3,8,5); scene.add(sun);
  function box(x,y,z,w,h,d,color) {
    const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color}));
    m.position.set(x,y,z); scene.add(m);
  }
  box(0,-.07,0,45,.14,35,0xb5bfc4);
  const grid=new T.GridHelper(32,32,0x919fa5,0xa7b2b7);
  grid.position.y=.002; scene.add(grid);
  const {frames}=simulate(name);
  const row=frames[tick];
  const [cx,cz,width]=({aisle:[2.6,.4,8],squeeze:[0,0,5],lift:[-2,.3,8],lanes:[0,0,15],packing:[2.6,0,9]})[name];
  const end=name==="aisle"?2.25:name==="squeeze"?2.5:name==="lift"?-4.5:0;
  if(end) for(const sign of [-1,1]) for(let i=0;i<4;i++) {
    const x=end-1.25-i*2.5,z=1.25*sign;
    box(x+1.21,1.25,z, .08,2.5,.94,0x214e7a);
    for(const y of [.18,1.14,2.1]) {
      box(x,y,z,2.42,.10,.98,0xe17a20);
      for(let k=-1;k<=1;k++) box(x+k*.76,y+.38,z,.71,.64,.85,0xb58a56+(k+1)*0x090906);
    }
  }
  if(name==="packing") {
    const desk=makeEcomPackStation().group;
    desk.position.set(2.6,0,-1.9); scene.add(desk);
  }
  for(const side of [-1,1]) box(cx,.008,cz+side*(end? .71:2.15),width*2,.01,.045,0xffca36);
  for(const [i,a] of row.entries()) {
    const root=new T.Group(); scene.add(root);
    root.position.set(a.x,0,a.z);root.rotation.y=-(a.heading||0);
    if(a.vehicle) {
      const truck=makeOrderPicker().group;truck.rotation.y=-Math.PI/2;root.add(truck);
    } else if(!a.parked) {
      const worker=createHumanPicker(i%4);
      worker.updatePose({mode:a.v>.1?"walk":"idle",stride:Math.abs(a.x)+a.z});
      root.add(worker.group);
    }
    if(a.parked||a.cart) {
      const cart=makePickingTrolley().group;
      cart.position.x=a.parked?0:1.02;root.add(cart);
    }
    const shadow=new T.Mesh(new T.CircleGeometry(1,32),new T.MeshBasicMaterial({color:0x192632,transparent:true,opacity:.16}));
    shadow.rotation.x=-Math.PI/2;shadow.position.y=.017;
    shadow.scale.set(a.vehicle?1.6:.4,a.vehicle ? .57 : .32,1);root.add(shadow);
    if(!trails||a.parked) continue;
    const pts=frames.slice(0,tick+1).filter((r,k)=>!k||Math.hypot(r[i].x-frames[k-1][i].x,r[i].z-frames[k-1][i].z)>.001)
      .map(r=>new T.Vector3(r[i].x,.035,r[i].z));
    if(pts.length>2) scene.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),80,.027,6,false),
      new T.MeshBasicMaterial({color:i%2?0xbf3640:0x00769d})));
  }
  const camera=top?new T.OrthographicCamera(-width/2,width/2,width/3.2,-width/3.2,.1,80):new T.PerspectiveCamera(57,1.6,.05,80);
  if(top) camera.position.set(cx,16,cz+.001);
  else if(name==="squeeze") camera.position.set(2.9,1.6,.28);
  else if(name==="aisle") camera.position.set(6.7,1.62,2.7);
  else camera.position.set(cx+width*.22,1.65,cz+width*.69);
  camera.lookAt(cx,top?0:.83,cz);
  renderer.render(scene,camera);
  return {calls:renderer.info.render.calls,path:frames.map(r=>r.map(a=>[a.x,a.z]))};
};
