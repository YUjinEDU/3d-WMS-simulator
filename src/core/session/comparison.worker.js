"use strict";
const {t} = require("../words");
const {WarehouseSim,buildHeadlessLayout}=require("../sim");
const {engineOptions}=require("./scenario");
const {compareFrom}=require("./comparison");
const {repeat}=require("./findings");
const {RunLog}=require("./runLog");
const {FILES}=require("../footwearLayout");

async function read(name) {
  const response=await fetch(name+".json",{cache:"no-store"});
  if (!response.ok) throw Error(t("cmp.err.load", { name }));
  return response.json();
}

self.onmessage=async ({data:{source,change,minutes,again}})=>{
  try {
    const [data,cad,{waves,skus,demand}]=await Promise.all(FILES.worker.map(read));
    const create=initial=>new WarehouseSim({...buildHeadlessLayout(data,initial.strategy,cad),
      refs:data.refs,waves,skus,demand,...engineOptions(initial)});
    const progress=progress=>self.postMessage({progress});
    const result=again ? repeat(again.initial,again.spec,create,RunLog,progress) :
      compareFrom(source,__BUILD_INFO__,change,minutes,create,progress);
    self.postMessage({result});
  } catch(err) { self.postMessage({error:err.message}); }
};
