#!/usr/bin/env node
"use strict";
// The package as a person gets it (docs/design/package.md): `npm pack` the repository, put the tarball in a new empty folder outside it,
// and use it there, with nothing installed beforehand.
//   1. the tarball is under 5 MB;
//   2. `npx <tarball> people orders.csv` in an empty folder answers, results go to ./lab-results of that folder;
//   3. the same after `npm install <tarball>` and with the package folder read-only (POSIX: chmod; everywhere: nothing in it changed);
//   4. `npx <tarball>` serves the page: the page, its scripts, the three data files (from the package's data/) and nothing outside;
//   5. the package holds no `dependencies` (three.js is in the bundle) and the bin and files named in package.json exist.
// Run:  node scripts/test_package.js [--keep]      (takes about a minute; no browser, one simulator process: the people runs take --jobs 1)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const repo = path.join(__dirname, "..");
const pkg = require("../package.json");
const keep = process.argv.includes("--keep");
const LIMIT = 5 * 1024 * 1024;

// npm and npx without a shell (a .cmd file needs one on Windows): their scripts, next to this node
function tool(name) {
  const dirs = [path.dirname(process.env.npm_execpath || ""), path.join(path.dirname(process.execPath), "node_modules", "npm", "bin"), path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin")];
  for (const dir of dirs) { const script = path.join(dir, `${name}-cli.js`); if (fs.existsSync(script)) return [process.execPath, script]; }
  throw Error(`cannot find ${name}-cli.js next to ${process.execPath}`);
}
function run(name, args, { cwd, env = {}, timeout = 300000 } = {}) {
  const [exe, script] = tool(name);
  const r = spawnSync(exe, [script, ...args], { cwd, encoding: "utf8", timeout, env: { ...process.env, npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false", ...env } });
  return { code: r.status, out: r.stdout || "", err: r.stderr || "" };
}
const listing = (dir) => {
  const out = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { const s = fs.statSync(p); out.push(`${path.relative(dir, p)}:${s.size}:${s.mtimeMs}`); } } })(dir);
  return out.sort().join("\n");
};
// The package folder made unwritable for this user: chmod on POSIX, a deny entry for writing and deleting (icacls) on Windows. false: could not.
const readOnly = (dir, on) => {
  if (process.platform !== "win32") return spawnSync("chmod", ["-R", on ? "a-w" : "u+w", dir]).status === 0;
  const who = os.userInfo().username;
  const args = on ? [dir, "/deny", `${who}:(OI)(CI)(WD,AD,DC)`, "/T", "/Q"] : [dir, "/remove:d", who, "/T", "/Q"];
  return spawnSync("icacls", args).status === 0;
};

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wms-package-"));
  assert.ok(!path.resolve(tmp).startsWith(repo), "the test folder must be outside the repository");
  const cache = path.join(tmp, "npm-cache"), env = { npm_config_cache: cache };
  let step = "";
  try {
    // 1. pack (the prepack script builds dist-package/)
    step = "npm pack";
    fs.mkdirSync(path.join(tmp, "pack"));
    const pack = run("npm", ["pack", "--pack-destination", path.join(tmp, "pack"), "--json"], { cwd: repo, env });
    assert.equal(pack.code, 0, `npm pack failed:\n${pack.err}`);
    const info = JSON.parse(pack.out.slice(pack.out.lastIndexOf("\n[\n") + 1))[0] /* prepack prints its own output before the JSON */, tarball = path.join(tmp, "pack", info.filename);
    const size = fs.statSync(tarball).size;
    console.log(`1. ${info.filename}: ${(size / 1048576).toFixed(2)} MB packed, ${(info.unpackedSize / 1048576).toFixed(1)} MB unpacked, ${info.entryCount} files`);
    assert.ok(size < LIMIT, `the package is ${size} bytes, the limit is ${LIMIT}`);
    // 5. the manifest of the package
    const packed = JSON.parse(spawnSync(process.execPath, ["-e", `process.stdout.write(JSON.stringify(require(${JSON.stringify(path.join(repo, "package.json"))})))`], { encoding: "utf8" }).stdout);
    assert.equal(Object.keys(packed.dependencies || {}).length, 0, "the package must not depend on anything at run time");
    const names = new Set(info.files.map((f) => f.path));
    for (const bin of Object.values(pkg.bin)) assert.ok(names.has(bin), `bin ${bin} is not in the tarball`);
    for (const must of ["dist-package/index.html", "dist-package/app.js", "data/footwear.json", "data/waves.json", "data/cad_layout.json", "lab/cli.js", "LICENSE"]) assert.ok(names.has(must), `${must} is not in the tarball`);
    console.log("5. no dependencies; the bin, the page, the data and the licence are in it");

    const orders = path.join(repo, "lab", "samples", "people", "single_lines.csv");
    const answers = (cwd, args, label) => {
      const r = run("npx", args, { cwd, env, timeout: 600000 });
      assert.equal(r.code, 0, `${label} exited ${r.code}:\n${r.err}\n${r.out}`);
      assert.match(r.out, /pickers? (and \d packers? )?(are|is) enough|Say\s+when\s+it\s+has\s+to\s+be\s+out/, // the terminal wraps at 80 columns; single_lines has every order there at the start and no deadline: it names crews and asks (crew.js climbOf)
         `${label}: no answer in\n${r.out}`);
      return r;
    };

    // 2. npx from an empty folder, nothing installed
    step = "npx people";
    const empty = path.join(tmp, "empty");
    fs.mkdirSync(empty);
    fs.copyFileSync(orders, path.join(empty, "orders.csv"));
    // `npx <absolute path of a tarball>` does nothing, silently, on Windows (npm 11): the tarball is named with --package
    const a = answers(empty, ["--yes", "--package", tarball, "--", pkg.name, "people", "orders.csv", "--seeds", "1,2", "--maxPickers", "4", "--jobs", "1"], "npx people");
    assert.ok(fs.existsSync(path.join(empty, "lab-results", "results")), "no results in ./lab-results of the working folder");
    assert.match(a.err, /Results are kept in .*lab-results/);
    console.log(`2. npx <tarball> people orders.csv: exit 0, ${a.out.split("\n")[0]}\n   results in ${path.join("empty", "lab-results")}`);

    // 3. installed, the package folder read-only and the working folder the user's
    step = "install";
    const install = path.join(tmp, "install");
    fs.mkdirSync(install);
    const inst = run("npm", ["install", "--no-save", "--no-package-lock", tarball], { cwd: install, env });
    assert.equal(inst.code, 0, `npm install failed:\n${inst.err}`);
    const home = path.join(install, "node_modules", pkg.name);
    assert.ok(fs.existsSync(path.join(home, "package.json")), "installed package not found");
    fs.copyFileSync(orders, path.join(install, "orders.csv"));
    const before = listing(home), locked = readOnly(home, true);
    // a write into the folder must now fail, or the proof below proves nothing
    if (locked) assert.throws(() => fs.writeFileSync(path.join(home, "probe.txt"), "x"), /EACCES|EPERM/, "the package folder is still writable");
    try {
      const b = answers(install, ["--no-install", pkg.name, "people", "orders.csv", "--seeds", "1,2", "--maxPickers", "4", "--jobs", "1"], "installed people");
      console.log(`3. installed, ${locked ? "folder not writable, " : ""}run in another folder: exit 0, ${b.out.split("\n")[0]}`);
    } finally { readOnly(home, false); }
    assert.equal(listing(home), before, "something in the package folder was written or changed");
    assert.ok(fs.existsSync(path.join(install, "lab-results", "results")), "no results in ./lab-results of the working folder");
    console.log("   nothing in the package folder changed; results in install/lab-results");

    // 4. the page
    step = "serve";
    const server = spawn(process.execPath, [path.join(home, "bin", "cli.js"), "serve", "--port", "0", "--no-open"], { cwd: install, stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    server.stdout.on("data", (d) => (said += d)); server.stderr.on("data", (d) => (said += d));
    try {
      const url = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(Error(`the server said nothing:\n${said}`)), 20000);
        server.once("exit", (c) => reject(Error(`the server exited ${c}:\n${said}`)));
        const look = setInterval(() => { const m = said.match(/http:\/\/localhost:\d+/); if (m) { clearInterval(look); clearTimeout(t); resolve(m[0]); } }, 50);
      });
      const get = async (p) => { const r = await fetch(url + p); return { status: r.status, type: r.headers.get("content-type"), body: Buffer.from(await r.arrayBuffer()) }; };
      const index = await get("/");
      assert.equal(index.status, 200); assert.match(index.type, /text\/html/);
      assert.match(index.body.toString("utf8"), /<script src="?app\.js/, "/ is not the simulator");
      const people = await get("/ask/");
      assert.equal(people.status, 200); assert.match(people.type, /text\/html/);
      assert.match(people.body.toString("utf8"), /page\.js/, "/ask/ is not the people page");
      assert.equal((await get("/3d/")).status, 200, "/3d/ (the forwarder)");
      for (const p of ["/app.js", "/comparison.js", "/page.css", "/studio.css", "/type/pretendard.css", "/footwear-base.json", "/footwear-RANDOM.json", "/warehouse.jpg"]) assert.equal((await get(p)).status, 200, p);
      for (const p of ["/footwear.json", "/waves.json", "/cad_layout.json"]) { const r = await get(p); assert.equal(r.status, 200, p); JSON.parse(r.body.toString("utf8")); }
      assert.equal(JSON.stringify(JSON.parse((await get("/footwear.json")).body)), JSON.stringify(JSON.parse(fs.readFileSync(path.join(repo, "data", "footwear.json"), "utf8"))), "footwear.json differs from the repository's");
      for (const p of ["/package.json", "/../package.json", "/%2e%2e/package.json", "/lab/cli.js", "/data/waves.json", "/nothing"]) assert.equal((await get(p)).status, 404, `${p} must be 404`);
      // every font the stylesheet names is in the package
      const css = (await get("/type/pretendard.css")).body.toString("utf8");
      const fonts = [...css.matchAll(/url\(\.\/([^)]+)\)/g)].map((m) => m[1]);
      assert.ok(fonts.length > 5, "no fonts named");
      for (const f of fonts) assert.equal((await get("/type/" + f)).status, 200, f);
      console.log(`4. page served at ${url}: index, scripts, styles, ${fonts.length} fonts, the three data files from data/; 404 for paths outside`);
    } finally { server.kill(); }
    console.log("package: all passed");
  } catch (e) { e.message = `[${step}] ${e.message}`; throw e; }
  finally {
    if (keep) console.log("kept", tmp);
    else try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch (e) { console.log("could not remove", tmp); }
  }
}
main().catch((e) => { console.error(e.stack || e); process.exit(1); });
