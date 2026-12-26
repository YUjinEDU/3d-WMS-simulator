"use strict";
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
function check(ok, label, fix, optional = false) {
  console.log(ok ? "OK" : optional ? "INFO" : "FAIL", label, ok ? "" : "→ " + fix);
  if (!ok && !optional) process.exitCode = 1;
}
check(Number(process.versions.node.split(".")[0]) >= 20, process.version, "Node 20, 22, 24 중 하나로 실행하세요.");
check(typeof WebSocket === "function", "WebSocket (Chrome E2E)", "Chrome 검사는 Node 22 이상이 필요합니다.", true);
for (const name of Object.keys({...require("../package.json").dependencies, ...require("../package.json").devDependencies})) {
  check(fs.existsSync(path.join(root, "node_modules", name, "package.json")), name, "npm ci");
}
for (const file of ["footwear.json","waves.json","cad_layout.json"]) {
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(root,"data",file), "utf8")); } catch {}
  const valid = file === "waves.json" ? data?.waves?.length && data?.skus?.length :
    file === "footwear.json" ? data?.strategies?.RANDOM : data && Object.keys(data).length;
  check(valid, "data/" + file, "git status -- data/" + file + " 로 누락이나 변경을 확인하세요.");
}
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
check(fs.existsSync(chrome), "Chrome (E2E)", "CHROME_PATH에 Chrome 실행 파일 경로를 지정하세요.", true);
const port = Number(process.env.PORT || 3001);
const server = net.createServer();
if (!Number.isInteger(port) || port < 1 || port > 65535) check(false, "PORT", "1~65535 범위로 설정하세요.");
else server.once("error", err => check(false, "PORT " + port + " " + err.code, "이미 실행 중인 서버를 확인하거나 PORT를 변경하세요."))
  .listen(port, () => { check(true, "PORT " + port); server.close(); });
