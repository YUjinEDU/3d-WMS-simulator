// node --openssl-legacy-provider scripts/e2e/handling.js
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const webpack = require("webpack");
const dir = path.join(__dirname,"out","handling-preview");
async function run(){
  fs.mkdirSync(dir,{recursive:true});
  fs.copyFileSync(path.join(__dirname,"handling_preview.html"),path.join(dir,"index.html"));
  await new Promise((resolve,reject)=>webpack({
    mode:"development",entry:path.join(__dirname,"handling_view.js"),output:{path:dir,filename:"view.js"}
  },(err,stats)=>err || stats.hasErrors()?reject(err || Error(stats.toString())):resolve()));
  const {ev,send,waitFor,close,shot}=await launch({dir,windowSize:"1000,730"});
  try {
    await send("Page.navigate",{url:require("url").pathToFileURL(path.join(dir,"index.html")).href});
    await waitFor("typeof window.frame==='function'");
    for(const side of [-1,1]) for(const height of [.335,1.15,2.24]) {
      for(const [pull,place] of [[0,0],[.5,0],[1,0],[1,.5],[1,.84],[1,1]]) {
        const index=height<1?34:height>2?16:1;
        const result=await ev("frame("+[height,side,pull,place,index,.31].join(",")+")");
        const note=JSON.stringify({side,height,pull,place,result});
        if (place<1) assert(result.contact<.001,note);
        if (!pull) assert(result.grab<.001,note);
        if (place>=.84) assert(result.placed<.001,note);
        if (pull===1 && !place) {
          assert(result.physical && result.opticalError<.001,note);
          assert(result.aim<.001,note);
          assert(Math.abs(result.range-Math.hypot(.1,.18,.2))<.001,note);
        }
      }
    }
    for (const fault of ["turned","shelf"]) {
      assert.equal(await ev("frame(1,1,1,0,0,0,1,'"+fault+"').physical"),false,fault);
    }
    for(const [name,[height,time]] of Object.entries({low:[.335,28],high:[2.24,28],scan:[1.15,60],place:[1.15,95]})) {
      await ev("el('height').value='"+height+"';el('time').value='"+time+"';draw()");
      await shot(name);
    }
    assert(await ev("finish()"));
    console.log("Hand contact, scanner aim, shelf and tote positions passed at 36 poses");
  } finally {await close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});
