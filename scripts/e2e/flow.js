const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = new URL(process.env.BASE_URL || "http://localhost:3041/");

const cdpPort = Number(process.env.CDP_PORT || 9334);
const chrome = spawn(process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
  "--headless=new", "--remote-debugging-port=" + cdpPort, "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--window-size=1400,900", "--user-data-dir=" + dir + "/profile-" + cdpPort, "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await sleep(3000);
  const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {}; let logs = [];
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending[d.id]) {
      const { resolve, reject } = pending[d.id];
      delete pending[d.id];
      if (d.error) reject(Error(d.error.message));
      else resolve(d.result);
    }
    if (d.method === "Log.entryAdded") {
      const { level, text, url: resource } = d.params.entry;
      // Chromium probes the default icon and reports readback stalls under SwiftShader.
      if ((level === "warning" && /GL Driver Message .*Performance.*GPU stall due to ReadPixels/.test(text)) ||
          (resource === url.origin + "/favicon.ico" && /404/.test(text))) {
        console.warn("Browser diagnostic", resource, text);
      } else if (level === "error" || (level === "warning" && /WebGL/i.test(text))) {
        errors.push([resource, text]);
      }
    }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled") {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (["error","assert"].includes(d.params.type) || (d.params.type === "warning" && /WebGL/i.test(t))) errors.push(t);
      if (!/Model/.test(t)) logs.push("console." + d.params.type + ": " + t.slice(0, 200));
    }
    if (d.method === "Runtime.exceptionThrown") logs.push("EXC: " + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
    if (d.method === "Page.javascriptDialogOpening") { logs.push("DIALOG: " + d.params.message); send("Page.handleJavaScriptDialog", { accept: true }); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending[++id] = { resolve, reject };
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async expression => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(s.data, "base64")); };
  const flush = (label) => { console.log(`--- ${label}\n` + (logs.join("\n") || "(no logs)")); logs = []; };

  await send("Log.enable"); await send("Runtime.enable"); await send("Page.enable");
  await send("Page.navigate", { url: url.href });
  await sleep(2500);
  const depot = process.argv[3] || "DEPO-1";
  await ev(`[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='${depot}').click()`);
  await sleep(6000);
  flush("load");

  // ---- Filter: weight + product ----
  await ev("document.getElementById('weight_category').click()");
  await ev("document.getElementById('product_category').click()");
  await sleep(300);
  console.log("weight options:", await ev("document.querySelectorAll('.weight_category_container fieldset input').length"),
    "product options:", await ev("document.querySelectorAll('.product_category_container fieldset input').length"));
  await ev("document.querySelector('.weight_category_container fieldset input').click()");
  await ev("document.querySelector('#Panel .filters_container button').click()");
  await sleep(3500);
  await shot("filter");
  flush("filter(weight)");

  // ---- Routing ----
  await ev("document.querySelector('#MainOps span.reset').click()");
  await ev("document.getElementById('BtnRouting').click()");
  await sleep(2500);
  console.log("orders listed:", await ev("document.querySelectorAll('#Routing .list p').length"));
  await shot("routing-list");
  flush("list orders");
  await ev("document.querySelector('#Routing .list p').click()");
  await sleep(4000);
  await shot("routing-draw");
  await require("./check_scene")(send, ev);
  console.log("routing info:", await ev("document.querySelector('#Title .routing_info').innerText"));
  require("node:assert/strict").match(await ev("document.querySelector('#Title .routing_info').innerText"), /\S/);
  flush("draw routing");
  require("node:assert/strict").deepEqual(errors, []);
  ws.close(); chrome.kill(); process.exit(0);
})().catch(error => { chrome.kill(); console.error(error); process.exit(1); });
