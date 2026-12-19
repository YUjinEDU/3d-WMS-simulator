// Post hoc, exploratory: forced back-offs per M3-L1 test run (reads sealed records only). Run from the repo root.
const fs=require("fs"),path=require("path");const d="research/study1/out/confirm";
function find(o,acc){if(o&&typeof o==="object"){for(const[k,v]of Object.entries(o)){if(k==="forcedBackoffs"&&typeof v==="number")acc.push(v);else find(v,acc);}}return acc;}
let rows=[];for(const f of fs.readdirSync(d).filter(f=>f.startsWith("M3-L1")&&f.endsWith(".json"))){const v=find(JSON.parse(fs.readFileSync(path.join(d,f),"utf8")),[]);rows.push([f.match(/s(\d+)/)[1],v]);}
const s=rows.map(([u,v])=>[u,v.reduce((a,b)=>Math.max(a,b),0)]);const tot=s.reduce((a,[,v])=>a+v,0);
console.log("total",tot,"per run",tot/s.length);console.log(s.filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,8));
