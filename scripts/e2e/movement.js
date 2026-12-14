// NODE_OPTIONS=--openssl-legacy-provider node scripts/e2e/movement.js
// Open out/movement-preview/index.html and press T to toggle trails.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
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
  const cdpPort = Number(process.env.CDP_PORT || 9355);
  const chrome = spawn(process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
    "--headless=new", "--remote-debugging-port=" + cdpPort, "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--window-size=1280,900", "--user-data-dir=" + dir + "/profile-" + cdpPort, "about:blank",
  ], { stdio: "ignore" });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(3000);
  const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {}; const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending[d.id]) pending[d.id](d.result);
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (!/Model/.test(t)) errors.push("console." + d.params.type + ": " + t.slice(0, 300));
    }
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("EXC: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 500));
  };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }); return r.exceptionDetails ? "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 300) : r.result?.value; };
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(s.data, "base64")); };
  try {
    await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
    await send("Page.navigate", { url: url.href });
    await send("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    for(let i=0;i<60 && !await ev("!!window.show");i++) await sleep(200);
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
    ws.close();
    chrome.kill();
  }
}
run().catch(e=>{console.error(e);process.exit(1);});
