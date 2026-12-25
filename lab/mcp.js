"use strict";
// P28: the lab's tools for any MCP client, over standard input and output (one JSON-RPC message per line).
// Serves the per-request revision 2026-07-28 and clients that still open with the initialize handshake.
const readline = require("node:readline");
const fs = require("node:fs");
const path = require("node:path");
const { TOOLS, call } = require("./lib/tools");

// Input files can also appear inside variants and nested trial settings.
function checkInputFiles(value, root) {
  if (!value || typeof value !== "object") return;
  for (const [key, input] of Object.entries(value)) {
    if (typeof input === "string" && ["file", "browserFile", "slotting"].includes(key)) {
      const local = (file) => {
        const rel = path.relative(root, file);
        if (path.isAbsolute(rel) || rel === ".." || rel.startsWith(".." + path.sep))
          throw Error("MCP input files must be inside the server working directory");
      };
      const file = path.resolve(root, input);
      local(file);
      local(fs.realpathSync(file));
      if (!fs.statSync(file).isFile()) throw Error("MCP input must be a regular file");
    } else checkInputFiles(input, root);
  }
}

const MODERN = ["2026-07-28"], LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const KEY = "io.modelcontextprotocol/";
const SERVER = { name: "warehouse-lab", version: "1.0.0" };
const INSTRUCTIONS = "Simulates a footwear picking warehouse on this computer. Start with describe, or check_orders when the user has an order CSV; then run. "
  + "Every answer has an id for history and report. Pass on the limits and assumptions in the answers: these are simulated results, compared between settings, not forecasts. File paths are relative to the folder the server was started in.";
const tools = TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema, annotations: { readOnlyHint: Boolean(t.readOnly), destructiveHint: false, openWorldHint: false } }));
class RpcError extends Error { constructor(code, message, data) { super(message); Object.assign(this, { code, data }); } }

function serve(input = process.stdin, output = process.stdout) {
  console.log = console.info = console.error; // stdout carries protocol messages only
  const send = (m) => output.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), running = new Map();
  let last = Promise.resolve();

  async function callTool(id, params) {
    if (!TOOLS.some((t) => t.name === params.name)) throw new RpcError(-32602, `Unknown tool: ${params.name}`);
    const stop = new AbortController(), token = params._meta?.progressToken;
    running.set(id, stop);
    // One tool at a time: each may use several simulator processes.
    const mine = last.then(async () => {
      let n = 0;
      if (stop.signal.aborted) return null;
      const onProgress = (done, total) => { if (token !== undefined && !stop.signal.aborted) send({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message: `${done} of ${total} trials` } }); };
      try {
        const baseDir = fs.realpathSync(process.cwd());
        checkInputFiles(params.arguments, baseDir);
        const answer = await call(params.name, params.arguments ?? {}, { baseDir, onProgress, signal: stop.signal });
        return { content: [{ type: "text", text: JSON.stringify(answer) }], isError: false };
      } catch (e) { return { content: [{ type: "text", text: e.message }], isError: true }; }
    });
    last = mine;
    const result = await mine;
    running.delete(id);
    return stop.signal.aborted ? null : result;
  }

  async function answer({ id, method, params = {} }) {
    if (method === "initialize") return { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: SERVER, instructions: INSTRUCTIONS };
    const meta = params._meta ?? {}, version = meta[KEY + "protocolVersion"], modern = version !== undefined || method === "server/discover";
    if (modern) {
      if (typeof version !== "string" || typeof meta[KEY + "clientCapabilities"] !== "object") throw new RpcError(-32602, `_meta needs ${KEY}protocolVersion and ${KEY}clientCapabilities`);
      if (!MODERN.includes(version)) throw new RpcError(-32022, "Unsupported protocol version", { supported: MODERN, requested: version });
    }
    const wrap = (result, cache) => result && (modern ? { resultType: "complete", ...result, ...(cache && { ttlMs: 3600000, cacheScope: "public" }), _meta: { [KEY + "serverInfo"]: SERVER } } : result);
    if (method === "server/discover") return wrap({ supportedVersions: MODERN, capabilities: { tools: {} }, instructions: INSTRUCTIONS }, true);
    if (method === "ping" && !modern) return {};
    if (method === "tools/list") return wrap({ tools }, true);
    if (method === "tools/call") return wrap(await callTool(id, params));
    throw new RpcError(-32601, `Method not found: ${method}`);
  }

  async function receive(line) {
    if (!line.trim()) return;
    let m;
    try { m = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: "Parse error" } }); }
    if (m === null || typeof m !== "object" || Array.isArray(m) || m.jsonrpc !== "2.0" || typeof m.method !== "string" || (m.params !== undefined && (m.params === null || typeof m.params !== "object"))) return send({ id: m?.id ?? null, error: { code: -32600, message: "Invalid Request" } });
    if (m.id === undefined) { if (m.method === "notifications/cancelled") running.get(m.params?.requestId)?.abort(); return; }
    if ((typeof m.id !== "string" && !Number.isInteger(m.id)) || running.has(m.id)) return send({ id: null, error: { code: -32600, message: "Invalid or reused request id" } });
    try {
      const result = await answer(m);
      if (result) send({ id: m.id, result }); // null: cancelled, so nothing more is sent
    } catch (e) { send({ id: m.id, error: { code: e.code ?? -32603, message: e.message, ...(e.data && { data: e.data }) } }); }
  }
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  lines.on("line", receive);
  lines.on("close", () => process.exit(0)); // the client went away; simulator processes end with this one
}
module.exports = { serve };
if (require.main === module) serve();
