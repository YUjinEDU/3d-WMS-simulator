"use strict";
// Which engine made a run? A saved run opens only where the same engine and data are in use (recording.js validate).
// The model hash covers the files the simulation loads, followed from the entry points below through their
// requires, so a change of a screen, a text or a style keeps older runs readable. Study manifests hash whole
// folders themselves (scripts/research) and do not use this.
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const root = path.resolve(__dirname,"..");
const ENTRIES = ["src/core/sim","src/core/session/scenario","src/core/session/recording"];

const resolve = file => {
  const found = [file,file+".js",file+".json",path.join(file,"index.js")].find(f=>fs.existsSync(f) && fs.statSync(f).isFile());
  if (!found) throw Error("model_version: 파일을 찾을 수 없음 "+file);
  return found;
};
/** Every file reached from the entries. A require it cannot follow is an error, never a file left out in silence. */
function modelFiles(entries = ENTRIES.map(e=>path.join(root,e))) {
  const seen = new Set(), open = entries.map(resolve);
  while (open.length) {
    const file = open.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.endsWith(".json")) continue;
    const text = fs.readFileSync(file,"utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm,"");
    if (/\brequire\((?!\s*["'])|\bimport\s*\(/.test(text)) throw Error("model_version: 이름을 알 수 없는 require "+file);
    for (const [,name] of text.matchAll(/(?:\brequire\(\s*|\bfrom\s+|\bimport\s+)["']([^"']+)["']/g)) {
      if (!name.startsWith(".")) throw Error("model_version: 엔진이 외부 패키지를 씀 "+name+" ("+file+")");
      open.push(resolve(path.resolve(path.dirname(file),name)));
    }
  }
  return [...seen];
}
function fingerprint(files) {
  const hash = createHash("sha256");
  const name = f => path.relative(root,f).replaceAll("\\","/");
  for (const file of files.sort((a,b)=>name(a) < name(b) ? -1 : 1)) {
    hash.update(name(file)).update("\0");
    hash.update(fs.readFileSync(file,"utf8").replace(/\r\n/g,"\n")).update("\0");
  }
  return hash.digest("hex");
}
const under = dir => fs.readdirSync(path.join(root,dir),{recursive:true}).filter(f=>/\.(js|json)$/.test(f)).map(f=>path.join(root,dir,f));
module.exports = {model:fingerprint(modelFiles()), data:fingerprint(under("data"))};
// Not part of the version itself: webpack stamps the enumerable fields into the bundle.
Object.defineProperty(module.exports,"modelFiles",{value:modelFiles});
