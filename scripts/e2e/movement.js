// NODE_OPTIONS=--openssl-legacy-provider node scripts/e2e/movement.js
// Open out/movement-preview/index.html and press T to toggle trails.
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const { launch } = require("./cdp");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const preview = path.join(dir,"movement-preview");
fs.mkdirSync(preview,{recursive:true});
fs.writeFileSync(path.join(preview,"index.html"),'<body><script src="view.js"></script><script>show("lanes",150,true)</script>');
const url = require("url").pathToFileURL(path.join(preview,"index.html"));
const {simulate} = require("../movement_scenes");
const webpack = require("webpack");
async function run() {
  await new Promise((resolve,reject)=>webpack({
    mode:"development",entry:path.resolve(__dirname,"movement_view.js"),
    output:{path:preview,filename:"view.js"}
  },(err,stats)=>err||stats.hasErrors()?reject(err||Error(stats.toString())):resolve()));
  const errors = [];
  const cdp = await launch({ dir, windowSize: "1280,900", onEvent: (d) => {
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (!/Model/.test(t)) errors.push("console." + d.params.type + ": " + t.slice(0, 300));
    }
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("EXC: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 500));
  } });
  const { send, ev, shot, waitFor } = cdp;
  try {
    await send("Page.navigate", { url: url.href });
    await send("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    await waitFor("!!window.show", 12000);
    for(const [name,tick] of Object.entries({aisle:140,squeeze:95,lift:163,lanes:150,packing:154})) {
      const expected=simulate(name).frames.map(r=>r.map(a=>[a.x,a.z]));
      for(const view of ["top","eye"]) {
        const result=await ev("show('"+name+"',"+tick+","+(view==="top")+")");
        if(!result?.path) throw Error(result+" "+errors.join(" "));
        assert.deepEqual(result.path,expected);
        console.log(name,view,result.calls,"draw calls, trajectories match");
        await shot("movement-"+name+"-"+view);
      }
    }
    assert.deepEqual(errors,[]);
  } finally {
    await cdp.close();
  }
}
run().catch(e=>{console.error(e);process.exit(1);});
