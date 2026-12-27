"use strict";
// The one list of tools. The command line, the Python client and the MCP server all call these and nothing else.
const { check } = require("./schema");
const TOOLS = [...require("../tools/run"), ...require("../tools/study"), ...require("../tools/floor"), ...require("../tools/outside"), ...require("../tools/training"), ...require("../tools/people"), ...require("../tools/why"), ...require("../tools/rooms")];
const byName = new Map(TOOLS.map((t) => [t.name, t]));

async function call(name, input = {}, context = {}) {
  const tool = byName.get(name);
  if (!tool) throw Error(`no tool "${name}". Tools: ${[...byName.keys()].join(", ")}`);
  check(tool.schema, input, name);
  return tool.run(input, { baseDir: process.cwd(), ...context });
}
module.exports = { TOOLS, call };
