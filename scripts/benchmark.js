"use strict";
// Cold process per sample. Keep invariant checks and loading out of engine-only time.
const {performance} = require("node:perf_hooks");
const os = require("node:os");
const {spawnSync} = require("node:child_process");
const {createHash} = require("node:crypto");
if (process.argv[2] === "--sample") {
  const {create} = require("./session");
  const {FIXED_DT, unitLedger} = require("../src/core/sim");
  const {checkpoint} = require("../src/core/session/recording");
  const sim = create({strategy:"CLASS-BASED",pickers:Number(process.argv[3]),packers:4,forklifts:2,
    seed:9173,stockSeed:9173,rngMode:"isolated",dispatchPolicy:"shipped",fifoBatch:false,freezePlan:false,settings:{}});
  const t = performance.now();
  for (let i=0; i<4*3600/FIXED_DT; i++) sim.step(FIXED_DT);
  const engineMs = performance.now()-t;
  if (unitLedger(sim,{scanCells:true}).closure !== 0) throw Error("ledger mismatch");
  const hash = createHash("sha256").update(JSON.stringify([sim.getKpis(),checkpoint(sim)])).digest("hex");
  console.log(JSON.stringify({engineMs,peakMiB:process.resourceUsage().maxRSS/1024,hash}));
} else {
  const version = require("./model_version");
  const result = {...version,node:process.version,cpu:os.cpus()[0].model,os:os.platform(),hours:4,seed:9173,measurements:[]};
  function stats(values) {
    values.sort((a,b)=>a-b);
    return {min:values[0],median:values[Math.floor(values.length/2)],max:values.at(-1)};
  }
  for (const pickers of [3,6,8]) {
    const runs = [];
    for(let i=0;i<6;i++) {
      const start = performance.now();
      const r=spawnSync(process.execPath,[__filename,"--sample",String(pickers)],{encoding:"utf8"});
      const wallMs=performance.now()-start;
      if(r.status!==0) throw Error(r.stderr);
      const sample=JSON.parse(r.stdout);
      if (i>0) runs.push({...sample,wallMs});
    }
    if(new Set(runs.map(r=>r.hash)).size !== 1) throw Error("Non-deterministic results");
    const summary = {pickers, samples:runs.length, engineMs:stats(runs.map(r=>r.engineMs)),wallMs:stats(runs.map(r=>r.wallMs)),
      peakMiB:Math.max(...runs.map(r=>r.peakMiB)),hash:runs[0].hash};
    console.error(pickers,summary);
    result.measurements.push(summary);
  }
  console.log(JSON.stringify(result,null,2));
}
