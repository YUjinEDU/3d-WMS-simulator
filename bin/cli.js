#!/usr/bin/env node
"use strict";
// The command of the package (docs/design/package.md):
//   <command>                          the simulator (and, one link away, "My orders": how many people your orders need), from a small local server on this computer (http://localhost:3001)
//   <command> people orders.csv        how many pickers are enough; every other tool of the lab works the same way (see --help)
// Nothing is installed, downloaded or sent anywhere. Results of the lab are kept in ./lab-results of the folder you run it in.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const pkgRoot = path.join(__dirname, "..");
const pkg = require("../package.json");
const name = `npx ${pkg.name}`;
process.env.WAREHOUSE_LAB_CMD = name; // the lab's own help names the command the way it was started

const wrap = (text, width = 80) => text.split(" ").reduce((lines, w) => ((lines.at(-1) + " " + w).length > width ? lines.push(w) : (lines[lines.length - 1] = lines.at(-1) ? lines.at(-1) + " " + w : w), lines), [""]).join("\n");
const SERVE_HELP = `${wrap(`${pkg.name} ${pkg.version}: ${pkg.description}`)}

  ${name} people orders.csv
      how many pickers you need, and when the last order is packed
  ${name} check_orders orders.csv
      how your file is read, before anything runs
  ${name}
      the 3D simulator in your browser ("My orders", the page for your order file, one link away), from a small server on this computer

  ${name} lab-help
      options such as --deadline 11:30 and --column, and the other tools
  ${name} serve [--port N] [--no-open] [--host 127.0.0.1]
  ${name} --version
      the version of the package, the engine and its data, for a bug report

The page is served on localhost:3001, or the next free port; only this computer
can reach it unless you pass --host.
`;

class WrongUse extends Error {} // exit 2, as the lab's own command line (lab/cli.js)
function option(args, flag, takesValue) {
  const i = args.indexOf(flag);
  if (i < 0) return undefined;
  if (!takesValue) { args.splice(i, 1); return true; }
  if (args[i + 1] === undefined) throw new WrongUse(`${flag} needs a value, e.g. ${flag} 3001`);
  return args.splice(i, 2)[1];
}

function openBrowser(url) {
  const [cmd, ...args] = process.platform === "win32" ? ["cmd", "/c", "start", "", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  try { spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref(); } catch { /* the address is printed anyway */ }
}

async function serve(args) {
  const noOpen = option(args, "--no-open", false), host = option(args, "--host", true) || "127.0.0.1", port = Number(option(args, "--port", true) ?? process.env.PORT ?? 3001);
  if (args.length) throw new WrongUse(`unknown argument ${args[0]} for serve; see ${name} --help`);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new WrongUse("--port must be a number from 0 to 65535");
  // the web part of the package, or (in a checkout) the static-site build
  const root = [path.join(pkgRoot, "dist-package"), path.join(pkgRoot, "dist")].find((d) => fs.existsSync(path.join(d, "index.html")));
  if (!root) throw Error("the page is not built here (run `npm run build` in the repository, or use the package)");
  const data = (f) => path.join(pkgRoot, "data", f);
  const fallback = Object.fromEntries(["footwear.json", "cad_layout.json", "waves.json"].map((f) => [f, data(f)]));
  const { start } = require("../serve");
  const { url } = await start({ root, fallback, host, port, tries: port === 0 ? 1 : 20 });
  console.log(`The page is at ${url}  (My orders: ${new URL("ask/", url).href}; Ctrl+C stops it)`);
  if (!noOpen && process.stdout.isTTY && !process.env.CI) openBrowser(url);
}

async function main(argv) {
  const [first, ...rest] = argv;
  if (first === "--version" || first === "-v") process.argv.splice(2, 1, "--version"); // the lab says it, with the engine and data versions
  else if (first === undefined || first === "serve" || first.startsWith("--port") || first === "--no-open" || first === "--host") return serve(first === "serve" ? rest : argv);
  else if (first === "--help" || first === "-h" || first === "help" || first === "/?") return void process.stdout.write(SERVE_HELP);
  if (first === "lab-help") process.argv.splice(2, 1); // the lab's own list of tools
  require("../lab/cli.js"); // runs on load, with the arguments it was given
}
main(process.argv.slice(2)).catch((e) => {
  process.stderr.write(`Error: ${e.code === "EADDRINUSE" ? "that port is taken; give another with --port, e.g. --port 3002" : e.message}\n`);
  process.exitCode = e instanceof WrongUse ? 2 : 1;
});
