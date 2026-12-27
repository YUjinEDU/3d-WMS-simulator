// Shared Chrome DevTools Protocol harness for the browser e2e scripts.
// launch() starts headless Chrome on its own ephemeral debugging port and temp profile
// (a fixed port can silently attach to another worktree's live page even when the HTTP
// ports differ), waits for Chrome to publish its DevTools endpoint, optionally checks that
// the server under test serves this worktree's dist/app.js, opens a fresh tab and connects.
// Env: CDP_PORT (default 0 = ephemeral), CHROME_PATH.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function verifyBundle(origin) {
  const app = await fetch(new URL("/app.js", origin));
  const local = fs.readFileSync(path.resolve(__dirname, "../../dist/app.js"));
  if (!app.ok || !Buffer.from(await app.arrayBuffer()).equals(local))
    throw Error("Wrong server at " + origin + " (app.js differs from this worktree's dist/app.js)");
}

// Options: dir (screenshot folder), windowSize ("W,H"), bundleOrigin (verify dist/app.js
// served there), onEvent(d, cdp) (called for every CDP message, after pending replies).
// dialogs (default true): the page's alert/confirm is logged and accepted, so a script cannot hang on it.
async function launch({ dir, windowSize = "1400,900", bundleOrigin, onEvent, hardware = false, dialogs = true } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "cdp-"));
  const requestedPort = Number(process.env.CDP_PORT || 0);
  const chrome = spawn(process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
    "--headless=new", "--remote-debugging-port=" + requestedPort,
    ...(hardware ? ["--enable-gpu"] : ["--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]),
    "--window-size=" + windowSize, "--user-data-dir=" + profile, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const endpoint = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Chrome did not publish its CDP endpoint")), 20000);
    chrome.once("error", reject);
    chrome.once("exit", code => reject(Error("Chrome exited before CDP connection: " + code)));
    let output = "";
    chrome.stderr.on("data", chunk => {
      output = (output + chunk).slice(-4096);
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)\s/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
  });

  let ws = null;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    // Allow Chrome to flush its profile before removing the private test directory.
    if (chrome.exitCode === null && chrome.signalCode === null && chrome.pid) {
      const exited = new Promise(resolve => chrome.once("exit", resolve));
      const fallback = setTimeout(() => chrome.kill("SIGKILL"), 5000);
      try {
        if (ws?.readyState === 1) ws.send(JSON.stringify({id:-1,method:"Browser.close"}));
        else chrome.kill();
        await exited;
      } finally { clearTimeout(fallback); }
    }
    if (ws && ws.readyState <= 1) ws.close();
    await fs.promises.rm(profile, { recursive:true, force:true, maxRetries:8, retryDelay:200 });
  };

  try {
    const browser = await endpoint;
    const cdpPort = new URL(browser).port;
    const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    if (version.webSocketDebuggerUrl !== browser) throw Error("CDP endpoint belongs to another browser");
    if (bundleOrigin) {
      await verifyBundle(bundleOrigin);
      console.log("Verified bundle", bundleOrigin, "Chrome PID", chrome.pid, "CDP", cdpPort);
    }
    const tab = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0; const pending = {};
    const failPending = reason => {
      for (const call of Object.values(pending)) call.reject(Error(reason));
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      pending[++id] = { resolve, reject };
      ws.send(JSON.stringify({ id, method, params }));
    });
    const ev = async expression => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) {
        const page = await send("Runtime.evaluate", {expression: "JSON.stringify([location.href,document.readyState,typeof window.__wms])"});
        throw Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) +
          "\nPage " + page.result?.value + "\nExpression " + expression.slice(0, 240));
      }
      return r.result.value;
    };
    const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(s.data, "base64")); };
    // Poll a page expression until truthy; throws on timeout. A question asked while the page is being replaced (right after
    // Page.navigate) is lost with the old page: that is "not yet", and it is asked again.
    const between = (e) => /Inspected target navigated or closed|Execution context was destroyed|Cannot find context/.test(e.message);
    const waitFor = async (predicate, timeout = 45000) => {
      const deadline = Date.now() + timeout;
      do {
        if (await ev(predicate).catch((e) => { if (between(e)) return false; throw e; })) return;
        await sleep(150);
      } while (Date.now() < deadline);
      throw Error("Timed out waiting for " + predicate + " at " + await ev("location.href"));
    };
    const cdp = { chrome, cdpPort, send, ev, shot, waitFor, sleep, close };

    ws.onclose = () => failPending("Chrome closed the CDP connection");
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && pending[d.id]) {
        const { resolve, reject } = pending[d.id];
        delete pending[d.id];
        if (d.error) reject(Error(d.error.message));
        else resolve(d.result);
      }
      if (d.method === "Inspector.targetCrashed") failPending("Chrome renderer crashed");
      if (onEvent) onEvent(d, cdp);
      // a window.alert or confirm of the page stops every later call until somebody answers it: say what it said, and accept it (dialogs: false when the script answers itself)
      if (dialogs && d.method === "Page.javascriptDialogOpening") {
        console.error("DIALOG (" + d.params.type + "): " + d.params.message);
        send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
      }
    };
    await send("Log.enable"); await send("Runtime.enable"); await send("Page.enable");
    await send("Inspector.enable");
    return cdp;
  } catch (error) {
    await close();
    throw error;
  }
}

module.exports = { launch, verifyBundle, sleep };
