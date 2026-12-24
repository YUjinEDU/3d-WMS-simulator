"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const root = path.resolve(__dirname,"..");
function fingerprint(dir) {
  const hash = createHash("sha256");
  const base = path.join(root,dir);
  for (const file of fs.readdirSync(base,{recursive:true}).filter(f=>/\.(js|json)$/.test(f)).sort()) {
    hash.update(file.replaceAll("\\","/")).update("\0");
    hash.update(fs.readFileSync(path.join(base,file),"utf8").replace(/\r\n/g,"\n")).update("\0");
  }
  return hash.digest("hex");
}
module.exports = {model:fingerprint("src"), data:fingerprint("data")};
