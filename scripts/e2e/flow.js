const fs = require("fs");
const path = require("path");
const { launch, sleep } = require("./cdp");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = new URL(process.env.BASE_URL || "http://localhost:3041/");

let cdp;
(async () => {
  let logs = [];
  const errors = [];
  cdp = await launch({ dir, bundleOrigin: url.origin, onEvent: (d, { send }) => {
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
  } });
  const { send, ev, shot, waitFor } = cdp;
  const flush = (label) => { console.log(`--- ${label}\n` + (logs.join("\n") || "(no logs)")); logs = []; };

  await send("Page.navigate", { url: url.href });
  const depot = process.argv[3] || "DEPO-1";
  const item = `[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='${depot}')`;
  await waitFor(`!!${item}`);
  await ev(item + ".click()");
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
  await waitFor("!!document.querySelector('#Routing .list p')");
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
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => cdp?.close());
