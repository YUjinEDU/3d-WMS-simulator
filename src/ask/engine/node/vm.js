"use strict";
// node:vm runs a researcher's own policy file (lab/lib/policy.js). The page offers only the built-in policies, so it has none.
const none = () => { throw Error("a policy file of your own cannot run on this page; use the command line (node lab/cli.js)"); };
module.exports = { createContext: none, runInContext: none };
