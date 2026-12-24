"use strict";
const {WarehouseSim,buildHeadlessLayout}=require("../sim");
const {engineOptions}=require("./scenario");
const {compareFrom}=require("./comparison");

async function read(name) {
  const response=await fetch(name+".json",{cache:"no-store"});
  if (!response.ok) throw Error("데이터를 불러오지 못했습니다. "+name);
  return response.json();
}

self.onmessage=async ({data:{source,change,minutes}})=>{
  try {
    const [data,cad,{waves,skus,demand}]=await Promise.all(["footwear","cad_layout","waves"].map(read));
    const create=initial=>new WarehouseSim({...buildHeadlessLayout(data,initial.strategy,cad),
      refs:data.refs,waves,skus,demand,...engineOptions(initial)});
    const result=compareFrom(source,__BUILD_INFO__,change,minutes,create,
      progress=>self.postMessage({progress}));
    self.postMessage({result});
  } catch(err) { self.postMessage({error:err.message}); }
};
