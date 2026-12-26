import {BoxGeometry,Group,Mesh,MeshLambertMaterial,Vector3} from "three";
import {cardboardTexture} from "./textures";
import {FIXED_DT} from "../sim";
import {visitPose} from "../sim/rackLift";
import { t } from "../words";

export function makeSideTransfer(asset) {
  const slides=new Group();
  slides.name="Side transfer";
  asset.carriage.add(slides);
  const metal=new MeshLambertMaterial({color:0x424b50});
  const orange=new MeshLambertMaterial({color:0xec8729});
  const rails=[];
  for (const z of [-.16,.16]) {
    const rail=new Mesh(new BoxGeometry(1,.045,.06),metal);
    rail.position.set(0,.28,asset.loadAnchor.position.z+z);
    slides.add(rail);
    rails.push(rail);
  }
  const tray=new Mesh(new BoxGeometry(.72,.036,.52),orange);
  const carton=new Mesh(new BoxGeometry(.67,.385,.46),new MeshLambertMaterial({color:0xb98a60,map:cardboardTexture()}));
  const band=new Mesh(new BoxGeometry(.078,.388,.462),new MeshLambertMaterial({color:0xd6b487}));
  carton.add(band);
  tray.position.set(0,.32,asset.loadAnchor.position.z);
  carton.position.y=.212;
  tray.add(carton);
  slides.add(tray);
  slides.visible=false;
  return {slides,tray,carton,rails};
}

export function liftText(fl) {
  const {source,target}=fl.tasks[0];
  const r=fl.rackVisit;
  const phase=r ? t("lift.text", { level: r.level, phase: fl.elapsed<r.up?t("lift.up"):fl.elapsed<r.up+r.transfer?(r.pickup?t("lift.pull"):t("lift.load")):t("lift.down"), height: fl.liftY.toFixed(1) }) : t("lift.refill");
  return phase+" · "+source.loc.id+" → "+target.loc.id+(fl.rackCargo?t("lift.pairs", { pairs: fl.rackCargo.pairs }):"");
}

export function syncLift({asset,load,side},fl,sim,simDt,realDt) {
  const r=fl.rackVisit, two=fl.service==="replenish" && sim.config.liftRule==="two-stop";
  // Under the default lift rule the truck stands along the aisle as well: the goods go over to the rack at its side.
  const hand=!two && fl.phase==="lift" && (fl.tasks[0]?.target.loc || fl.pallet?.targetLoc) || null;
  const drive=["to_pickup","to_drop","to_home","to_charger"].includes(fl.phase) && !fl.isBlocked;
  asset.setDriving(drive ? 2.2 : 0);
  asset.setBeacon(fl.active || fl.phase==="to_home");
  asset.update(simDt,realDt);
  let height=fl.liftY;
  side.slides.visible=two || !!hand;
  if (two || hand) {
    const t=hand ? Math.min(1,fl.elapsed/fl.duration) : 0; // up until .45, over to the shelf, down from .55
    let reach=hand ? Math.max(0,Math.min(1,(.13-Math.abs(t-.5))/.08)) : 0;
    if (r) {
      const dt=fl.isBlocked?0:Math.max(0,FIXED_DT-(sim._accum||0));
      ({height,reach}=visitPose(r,Math.max(0,fl.elapsed-dt)));
    }
    const loc=hand || r && (r.pickup?fl.tasks[0].source:fl.tasks[0].target).loc;
    const carrier=asset.loadAnchor.position.z;
    const end=loc ? new Vector3(loc.sx-fl.x,0,loc.sz-fl.z).applyQuaternion(asset.group.quaternion.clone().invert()) : null;
    const dx=end?reach*end.x:0, dz=end?reach*(end.z-carrier):0;
    side.tray.position.set(dx,.32,carrier+dz);
    side.carton.visible=hand ? t<.5 : !!fl.rackCargo;
    side.rails.forEach((rail,i)=>{
      rail.position.x=dx/2;
      rail.position.z=carrier+dz/2+(i===0?-.16:.16);
      rail.rotation.y=-Math.atan2(dz,dx);
      rail.scale.x=Math.max(.62,Math.hypot(dx,dz));
    });
    if(asset.operator && r) {
      const m=asset.operator.map;
      m.head.rotation.y=m.chest.rotation.y=(end.x<0?1:-1)*(.26+.32*reach);
      m.spine.rotation.z=-.08-.13*reach;
      m.forearmR.rotation.z=.8+.18*reach;
    }
  }
  asset.setLift(Math.max(0,height-.25));
  load.visible=!two && !!fl.carrying && (!hand || fl.elapsed<fl.duration/2);
  if (load.visible && fl.service==="replenish") load.userData.setCases(fl.tasks.length);
  else if (load.visible) load.userData.setCases(4);
}
