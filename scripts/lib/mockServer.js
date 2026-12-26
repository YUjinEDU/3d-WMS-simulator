"use strict";
// Starts mock-server.js on a free port for a test and stops it again. NO_REBUILD: the server must not start a webpack
// build of its own inside a test (it would only warn that dist/ is older than src/).
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on("error", reject);
});

async function startMockServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ["mock-server.js"], { cwd: path.join(__dirname, "..", ".."), env: { ...process.env, PORT: String(port), NO_REBUILD: "1" }, stdio: "ignore" });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(origin + "/api/GetDepots")).ok) return { origin, stop: () => child.kill() }; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }
  child.kill();
  throw new Error("mock-server.js did not come up");
}
module.exports = { startMockServer };
