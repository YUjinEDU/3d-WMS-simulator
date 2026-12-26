import {CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry} from "three";
import {instancedBoxes} from "./util3d";
import {roleView} from "../session/roleView";
import { t } from "../words";

// Middle room in the existing south office strip. Local +z points towards the back wall.
export function controlRoom(parent, office) {
  const room=new Group();
  room.name="Operations office";
  room.position.set((office.x0+office.x1)/2,0,office.z1-.22);
  parent.add(room);
  const batches=new Map();
  function box(color,x,y,z,sx,sy,sz) {
    if (!batches.has(color)) batches.set(color,[]);
    batches.get(color).push({x,y,z,sx,sy,sz});
  }
  const graphite=0x26323a, trim=0x49545a, amber=0xec7526, oak=0xc3a787;
  const depth=room.position.z-office.z0;
  box(0xa9afb0,0,.014,-depth/2,8.75,.028,depth);
  box(0xd8d8d3,0,1.64,0,8.76,3.28,.06);
  box(graphite,0,1.85,-.09,4.37,2.15,.12);
  box(amber,0,.735,-.12,4.37,.034,.08);
  for(const side of [-1,1]) {
    const x=side*1.94, z=-depth*.42;
    box(oak,x,.76,z,2.32,.055,.9);
    for(const dx of [-1,1]) box(trim,x+dx,.385,z,.055,.74,.8);
    // Two low-profile displays, swivel chair, keyboard and scanner cradle.
    for(const dx of [-.38,.38]) {
      box(graphite,x+dx,.91,z+.18,.075,.25,.07);
      box(graphite,x+dx,1.18,z+.18,.73,.42,.055);
      box(0x617882,x+dx,1.18,z+.146,.68,.37,.01);
      for(let j=0;j<4;j++) box(j===0?amber:0xc8d6d9,x+dx-.05,1.29-.069*j,z+.137,.49-j*.055,.021,.009);
    }
    box(trim,x,.799,z-.21,.51,.025,.17);
    box(graphite,x-.38,.81,z-.2,.067,.046,.105);
    box(graphite,x,.25,z-.98,.085,.45,.085);
    box(trim,x,.49,z-.98,.52,.095,.48);
    box(trim,x,.83,z-1.19,.52,.66,.078);
    for(const dx of [-.22,.22]) box(graphite,x+dx,.085,z-.98,.075,.08,.53);
    // Side storage with binders and an equipment drawer.
    const cabinet=side*3.36;
    box(0xa6afb0,cabinet,1.06,-.34,1.42,2.1,.55);
    for(let j=0;j<3;j++) {
      box(0xf3efe8,cabinet,.97+j*.48,-.63,1.37,.44,.06);
      box(trim,cabinet,.99+j*.48,-.67,.23,.034,.02);
    }
    for(let j=0;j<7;j++) box(j===1?amber:trim,cabinet-.51+j*.12,2.29,-.36,.096,.35,.34);
    box(0xe4e4dd,x,3.19,z,1.75,.045,.48);
  }
  for(const [color,parts] of batches) room.add(instancedBoxes(new MeshLambertMaterial({color}),parts));
  const canvas=document.createElement("canvas");
  canvas.width=1280; canvas.height=600;
  const ctx=canvas.getContext("2d"), map=new CanvasTexture(canvas);
  const panel=new Mesh(new PlaneGeometry(4.24,2),new MeshBasicMaterial({map}));
  panel.rotation.y=Math.PI;
  panel.position.set(0,1.85,-.16);
  room.add(panel);
  let lastSim,lastSecond,access;
  function update(sim,camera,allowed) {
    const near=camera.position.distanceToSquared(room.position)<160;
    room.visible=near;
    if (!near || !sim) return;
    const sec=Math.floor(sim.simTime);
    if (lastSim===sim && lastSecond===sec && access===allowed) return;
    lastSim=sim; lastSecond=sec; access=allowed;
    ctx.fillStyle="#f4f5f4";ctx.fillRect(0,0,1280,600);
    function text(value,x,y,size,color="#20282e") {
      ctx.fillStyle=color;ctx.font="600 "+size+"px Malgun Gothic, sans-serif";
      ctx.fillText(String(value),x,y);
    }
    ctx.fillStyle="#273138";ctx.fillRect(0,0,1280,98);
    text(t("office.title"),42,66,44,"white");
    if (allowed) {
      const summary=roleView(sim,"supervisor").tables.find(t=>t.id==="summary");
      text("+"+[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,"0")).join(":"),969,65,42,"#ffac68");
      summary.rows.slice(0,6).forEach(({values:[name,count]},i)=>{
        const x=48+i%3*408,y=164+Math.floor(i/3)*202;
        text(name,x,y,34,"#586269");text(count,x,y+98,76);
      });
      text(t("office.basis"),168,562,32,"#56626b");
    } else text(t("office.screen"),48,207,52);
    map.needsUpdate=true;
  }
  room.visible=false;
  return {update};
}
