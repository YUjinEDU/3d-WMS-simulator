// One-time setup of a local, live Sentry for the simulator:
// - completes the forced admin password change on a fresh install (admin/admin) with a random password,
// - creates picker users (one Sentry user per picker; wave-create cancels the caller's own batches),
// - writes all of it to a local env file OUTSIDE this repo (default ~/.3d-wms-sentry/sentry.env).
// Secrets never go into the repo. Usage: node scripts/sentry/setup_live.js [--url http://localhost:5000]
//
// Also exports helpers used by `node scripts/test_wms_adapter.js --live`.

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ENV_FILE = process.env.SENTRY_ENV_FILE || path.join(os.homedir(), ".3d-wms-sentry", "sentry.env");
const PICKERS = ["sim-picker-1", "sim-picker-2"];

function readEnvFile(file = ENV_FILE) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function writeEnvFile(vars, file = ENV_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = "# Local Sentry credentials for the 3D warehouse simulator. Never commit.\n" +
    Object.entries(vars).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  fs.writeFileSync(file, body, { mode: 0o600 });
}

const randomPassword = () => "Sim" + crypto.randomBytes(18).toString("base64url") + "7";

async function api(url, method, p, body, token) {
  const res = await fetch(url + p, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  let json = {};
  try { json = await res.json(); } catch (e) { json = {}; }
  return { status: res.status, body: json };
}

async function login(url, username, password) {
  const r = await api(url, "POST", "/api/auth/login", { username, password });
  return r.status === 200 ? r.body.token : null;
}

/** Returns {SENTRY_URL, SENTRY_USERNAME, SENTRY_PASSWORD, SENTRY_PICKERS}, creating what is missing. */
async function ensureLiveCredentials(url = "http://localhost:5000") {
  const env = readEnvFile();
  env.SENTRY_URL = env.SENTRY_URL || url;
  env.SENTRY_USERNAME = env.SENTRY_USERNAME || "admin";
  let token = env.SENTRY_PASSWORD ? await login(url, env.SENTRY_USERNAME, env.SENTRY_PASSWORD) : null;
  if (!token) {
    // fresh install: admin/admin with a forced password change
    const t = await login(url, "admin", "admin");
    if (!t) throw Error(`Cannot log in to ${url}: no saved password in ${ENV_FILE} and admin/admin was refused`);
    const pw = randomPassword();
    const ch = await api(url, "POST", "/api/auth/change-password", { current_password: "admin", new_password: pw }, t);
    if (ch.status !== 200) throw Error("Password change failed: " + JSON.stringify(ch.body));
    env.SENTRY_USERNAME = "admin";
    env.SENTRY_PASSWORD = pw;
    writeEnvFile(env);
    token = await login(url, "admin", pw);
  }
  let pickers = {};
  try { pickers = JSON.parse(env.SENTRY_PICKERS || "{}"); } catch (e) { pickers = {}; }
  const users = await api(url, "GET", "/api/admin/users?per_page=1000", null, token);
  for (const name of PICKERS) {
    const existing = (users.body.users || []).find((u) => u.username === name);
    if (existing && pickers[name] && (await login(url, name, pickers[name].password))) continue;
    const password = randomPassword();
    const r = existing
      ? await api(url, "PUT", `/api/admin/users/${existing.user_id}`, { password, is_active: true }, token)
      : await api(url, "POST", "/api/admin/users", { username: name, password, full_name: `Simulator ${name}`, role: "USER",
        warehouse_ids: [1], allowed_functions: ["pick", "pack", "ship", "receive", "putaway", "count", "transfer"] }, token);
    if (r.status >= 300) throw Error(`Cannot create/update ${name}: ${JSON.stringify(r.body)}`);
    pickers[name] = { username: name, password };
  }
  env.SENTRY_PICKERS = JSON.stringify(pickers);
  writeEnvFile(env);
  return { ...env, token };
}

/** Creates a fresh warehouse (code) and grants the picker users access to it. Returns its id. */
async function createLiveWarehouse(env, code, name) {
  const url = env.SENTRY_URL;
  const token = env.token || (await login(url, env.SENTRY_USERNAME, env.SENTRY_PASSWORD));
  const r = await api(url, "POST", "/api/admin/warehouses", { warehouse_code: code, warehouse_name: name }, token);
  if (r.status !== 201) throw Error("Cannot create warehouse: " + JSON.stringify(r.body));
  const id = r.body.warehouse_id;
  const users = await api(url, "GET", "/api/admin/users?per_page=1000", null, token);
  for (const name2 of PICKERS) {
    const u = (users.body.users || []).find((x) => x.username === name2);
    if (!u) continue;
    const ids = [...new Set([...(u.warehouse_ids || []), id])];
    // Only warehouse_ids: sending warehouse_id too makes Sentry v1.37 assign the column twice (500).
    const up = await api(url, "PUT", `/api/admin/users/${u.user_id}`, { warehouse_ids: ids }, token);
    if (up.status >= 300) throw Error(`Cannot grant ${name2} warehouse ${id}: ${JSON.stringify(up.body)}`);
  }
  return id;
}

/** Id of the warehouse with this code; created (and granted to the picker users) when missing. */
async function resolveWarehouse(env, code, name) {
  const token = env.token || (await login(env.SENTRY_URL, env.SENTRY_USERNAME, env.SENTRY_PASSWORD));
  if (!token) throw Error("Cannot log in to " + env.SENTRY_URL);
  const r = await api(env.SENTRY_URL, "GET", "/api/admin/warehouses?per_page=1000", null, token);
  if (r.status !== 200) throw Error("Cannot list warehouses: " + JSON.stringify(r.body));
  const hit = (r.body.warehouses || []).find((x) => x.warehouse_code === code);
  if (hit) return { id: hit.warehouse_id, created: false };
  return { id: await createLiveWarehouse({ ...env, token }, code, name || "3D simulator (synthetic) " + code), created: true };
}

module.exports = { ENV_FILE, PICKERS, readEnvFile, ensureLiveCredentials, createLiveWarehouse, resolveWarehouse };

if (require.main === module) {
  const i = process.argv.indexOf("--url");
  ensureLiveCredentials(i > 0 ? process.argv[i + 1] : "http://localhost:5000")
    .then((env) => console.log(`Sentry at ${env.SENTRY_URL}: admin login OK; pickers ${Object.keys(JSON.parse(env.SENTRY_PICKERS)).join(", ")}; credentials in ${ENV_FILE} (outside the repo)`))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
