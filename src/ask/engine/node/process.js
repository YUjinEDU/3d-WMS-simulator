"use strict";
// The few parts of Node's process the lab reads (store.js: env, cwd, pid; spec.js: cwd). No environment, the working folder is "/".
module.exports = { env: {}, cwd: () => "/", pid: 1, platform: "browser", argv: [], versions: {} };
