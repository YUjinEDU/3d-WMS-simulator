// Serves dist/ on http://localhost:3001 (PORT=<n> for another port): `npm start`. The page needs nothing else, it is the
// same set of files a static host serves (docs/design/static-site.md). `start()` below is also what the command of the npm
// package uses (bin/cli.js, docs/design/package.md), with the web part of the package and a fallback to its data/ folder.
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

// ---------- stale bundle guard ----------
// dist/ is gitignored and `npm start` never builds it, so after a pull, a checkout or an edit the browser can
// silently show code older than src/. Compare the newest source mtime with dist/app.js before serving.
// Choice: rebuild (not refuse). The person who starts the server wants to see the current source, a rebuild is
// ~30 s, and a refusal only moves the same `npm run build` onto them. A failed rebuild does refuse to serve.
// NO_REBUILD=1 serves the stale bundle anyway (fast restart) with the warning repeated and an X-Build-Stale header.
function newestMtime(entry) {
  let st;
  try { st = fs.statSync(entry); } catch (e) { return 0; }
  if (!st.isDirectory()) return st.mtimeMs;
  let newest = st.mtimeMs;
  for (const name of fs.readdirSync(entry)) {
    if (name === "node_modules" || name === ".git") continue;
    newest = Math.max(newest, newestMtime(path.join(entry, name)));
  }
  return newest;
}
function bundleState() {
  const bundle = path.join(root, "app.js");
  const built = fs.existsSync(bundle) ? fs.statSync(bundle).mtimeMs : 0;
  const src = Math.max(...["src", "data", "webpack.config.js"].map((e) => newestMtime(path.join(__dirname, e))));
  return { built, src, stale: built < src };
}
function guardBundle() {
  let staleServed = false;
  let state = bundleState();
  if (state.stale) {
    const when = (ms) => (ms ? new Date(ms).toISOString() : "never");
    const bar = "!".repeat(78);
    console.warn(`
${bar}
STALE BUNDLE: dist/app.js built ${when(state.built)}, newest file under src/ (or data/) changed ${when(state.src)}.
The browser would show OLDER code than the source.
${bar}`);
    if (process.env.NO_REBUILD === "1") {
      staleServed = true;
      console.warn("NO_REBUILD=1: serving the stale bundle anyway (responses carry X-Build-Stale: 1).");
    } else {
      console.warn("Rebuilding now (set NO_REBUILD=1 to skip) ...");
      const r = spawnSync(process.execPath, [require.resolve("webpack-cli/bin/cli.js")], {
        cwd: __dirname, stdio: "inherit",
      });
      state = bundleState();
      if (r.status !== 0 || state.stale) {
        console.error("Rebuild failed, refusing to serve a bundle that does not match the source. Run `npm run build` and read the error.");
        process.exit(1);
      }
      console.warn("Rebuild done, serving the fresh bundle.");
    }
  }
  return staleServed;
}

// ---------- files of the root, nothing else ----------
// `fallback`: names the root does not hold, sent from another folder (the package sends its three data files from data/ instead of
// holding them twice). Everything else that is not a file under the root is a 404.
function createServer({ root, fallback = {}, stale = false }) {
  return http.createServer((req, res) => {
    const headers = stale ? { "X-Build-Stale": "1" } : {};
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch (e) { rel = null; }
    if (rel !== null && !rel.endsWith("/")) { // a folder asked for without its slash (/3d): a static host sends the visitor to /3d/, and so does this, because the page's relative addresses need the slash
      const dir = path.join(root, rel);
      if ((dir + path.sep).startsWith(root + path.sep) && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) { res.writeHead(301, { ...headers, Location: rel + "/" + new URL(req.url, "http://localhost").search }); res.end(); return; }
    }
    if (rel !== null && rel.endsWith("/")) rel += "index.html";
    let file = rel === null ? null : path.join(root, rel);
    const inside = file !== null && (file === root || file.startsWith(root + path.sep));
    if (inside && !fs.existsSync(file) && Object.hasOwn(fallback, rel.slice(1))) file = fallback[rel.slice(1)];
    fs.stat(inside ? file : root, (err, st) => {
      if (!inside || err || !st.isFile() || req.method !== "GET" && req.method !== "HEAD") {
        // the same page a static host shows for an address that is not a file (dist/404.html; a plain text without it)
        const page = path.join(root, "404.html");
        if (fs.existsSync(page)) { const body = fs.readFileSync(page); res.writeHead(404, { ...headers, "Content-Type": TYPES[".html"], "Content-Length": body.length }); res.end(req.method === "HEAD" ? undefined : body); return; }
        res.writeHead(404, { ...headers, "Content-Type": "text/plain" });
        res.end("not found");
        return;
      }
      res.writeHead(200, { ...headers, "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Content-Length": st.size, "Cache-Control": "no-cache" });
      if (req.method === "HEAD") res.end(); else fs.createReadStream(file).pipe(res);
    });
  });
}

/** Listens on the first free port from `port` on (`tries` ports at most; port 0 asks the system); resolves to { server, url, port }. */
function start({ root, fallback, host, port, tries = 1, stale = false }) {
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      const server = createServer({ root, fallback, stale });
      server.once("error", (e) => { if (e.code === "EADDRINUSE" && left > 1) attempt(p + 1, left - 1); else reject(e); });
      server.listen(p, host, () => {
        const actual = server.address().port;
        resolve({ server, port: actual, url: `http://${host === "127.0.0.1" ? "localhost" : host || "localhost"}:${actual}` });
      });
    };
    attempt(port, tries);
  });
}

module.exports = { start, createServer };

if (require.main === module) {
  const staleServed = guardBundle();
  start({ root, port: Number(process.env.PORT || 3001), stale: staleServed }).then(({ url }) => console.log(`Serving dist/ at ${url}`), (e) => {
    // a stranger's first run: a plain sentence, not a stack trace
    console.error(e.code === "EADDRINUSE" ? `Port ${process.env.PORT || 3001} is already in use (another copy of this page, perhaps). Use another: PORT=3002 npm start (in PowerShell: $env:PORT=3002; npm start).` : `Could not start the server: ${e.message}`);
    process.exit(1);
  });
}
