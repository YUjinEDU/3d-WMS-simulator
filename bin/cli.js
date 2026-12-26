#!/usr/bin/env node
"use strict";
// The command of the package (docs/design/package.md):
//   <command>                          the answer page (and, one link away, the 3D page), from a small local server on this computer (http://localhost:3001)
//   <command> people orders.csv        how many pickers are enough; every other tool of the lab works the same way (see --help)
// Nothing is installed, downloaded or sent anywhere. Results of the lab are kept in ./lab-results of the folder you run it in.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const pkgRoot = path.join(__dirname, "..");
const pkg = require("../package.json");
const name = `npx ${pkg.name}`;
process.env.WAREHOUSE_LAB_CMD = name; // the lab's own help names the command the way it was started

const SERVE_HELP = `${pkg.name} ${pkg.version}: ${pkg.description}

  ${name}                          open the page in the browser (how many pickers do you need? and the 3D warehouse), from a small server on this computer
  ${name} serve [--port N] [--no-open] [--host 127.0.0.1]
  ${name} people orders.csv        how many pickers do you need? (see ${name} people --help)
  ${name} --help | --version

Without a command, or with "serve", the page is served on localhost:3001, or the next free port. Only this computer can reach it
unless you pass --host. The lab (every other command) is listed by ${name} lab-help.
`;

function option(args, flag, takesValue) {
  const i = args.indexOf(flag);
  if (i < 0) return undefined;
  if (!takesValue) { args.splice(i, 1); return true; }
  if (args[i + 1] === undefined) throw Error(`${flag} needs a value`);
  return args.splice(i, 2)[1];
}

function openBrowser(url) {
  const [cmd, ...args] = process.platform === "win32" ? ["cmd", "/c", "start", "", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  try { spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref(); } catch { /* the address is printed anyway */ }
}

async function serve(args) {
  const noOpen = option(args, "--no-open", false), host = option(args, "--host", true) || "127.0.0.1", port = Number(option(args, "--port", true) ?? process.env.PORT ?? 3001);
  if (args.length) throw Error(`unknown argument ${args[0]}; see ${name} --help`);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("--port must be a number from 0 to 65535");
  // the web part of the package, or (in a checkout) the static-site build
  const root = [path.join(pkgRoot, "dist-package"), path.join(pkgRoot, "dist")].find((d) => fs.existsSync(path.join(d, "index.html")));
  if (!root) throw Error("the page is not built here (run `npm run build` in the repository, or use the package)");
  const data = (f) => path.join(pkgRoot, "data", f);
  const fallback = Object.fromEntries(["footwear.json", "cad_layout.json", "waves.json"].map((f) => [f, data(f)]));
  const { start } = require("../serve");
  const { url } = await start({ root, fallback, host, port, tries: port === 0 ? 1 : 20 });
  console.log(`The page is at ${url}  (the 3D warehouse: ${new URL("3d/", url).href}; Ctrl+C stops it)`);
  if (!noOpen && process.stdout.isTTY && !process.env.CI) openBrowser(url);
}

async function main(argv) {
  const [first, ...rest] = argv;
  if (first === "--version" || first === "-v") return void console.log(pkg.version);
  if (first === undefined || first === "serve" || first.startsWith("--port") || first === "--no-open" || first === "--host") return serve(first === "serve" ? rest : argv);
  if (first === "--help" || first === "-h" || first === "help") return void process.stdout.write(SERVE_HELP);
  if (first === "lab-help") process.argv.splice(2, 1); // the lab's own list of tools
  require("../lab/cli.js"); // runs on load, with the arguments it was given
}
main(process.argv.slice(2)).catch((e) => { process.stderr.write(`Error: ${e.message}\n`); process.exitCode = 1; });
