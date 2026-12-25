"use strict";
// P18: saved results as plain pages: tables of what was stored, nothing recomputed, no scripts, no network.
const store = require("./store");
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const flat = (v) => (v === null || v === undefined ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 16px;color:#1c2430}h1{font-size:22px}h2{font-size:17px;margin-top:28px}
.scroll{overflow-x:auto}table{border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #d8dde4;padding:5px 10px;text-align:left;vertical-align:top}td.n{text-align:right;font-variant-numeric:tabular-nums}
th{background:#f3f5f8}pre{background:#f3f5f8;padding:12px;overflow:auto;max-height:420px;font-size:12px}a{color:#1b5fae}</style><h1>${esc(title)}</h1>${body}</html>\n`;
const table = (head, rows) => `<div class="scroll"><table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) =>
  (c && c.html ? `<td>${c.html}</td>` : `<td${typeof c === "number" ? ' class="n"' : ""}>${esc(flat(c))}</td>`)).join("")}</tr>`).join("")}</table></div>`;

const isRows = (v) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && !Array.isArray(x));
function settings(rows) {
  const metrics = Object.keys(rows[0].metrics), change = (c) => (c ? `${c.mean > 0 ? "+" : ""}${c.mean} (${c.better} better, ${c.worse} worse of ${c.of})` : "");
  return table(["Metric", ...rows.flatMap((r, i) => (i ? [r.name, "change"] : [r.name]))], metrics.map((m) => [m, ...rows.flatMap((r, i) => (i ? [r.metrics[m]?.mean ?? null, change(r.metrics[m]?.change)] : [r.metrics[m]?.mean ?? null]))])) +
    table(["Setting", "Stuck runs", "Failed runs", "Trials"], rows.map((r) => [r.name, r.stuck, r.failed, r.trials.map((t) => t.id ?? "error").join(" ")]));
}
function section(key, v) {
  const h = `<h2>${esc(key)}</h2>`;
  if (isRows(v) && v[0].metrics && v[0].trials) return h + settings(v);
  if (isRows(v)) { const cols = [...new Set(v.flatMap(Object.keys))]; return h + table(cols, v.map((r) => cols.map((c) => r[c]))); }
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return h + `<ul>${v.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  if (v && typeof v === "object") return h + `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
  return h + `<p>${esc(flat(v))}</p>`;
}
function report(id) {
  if (!id) return store.save(store.at("reports", "index.html"), page("Warehouse lab: saved results", table(["When (UTC)", "Result", "Tool", "Name", "Trials", "Engine"], store.listResults().map((r) => {
    const link = report(r.id); // write each page so the links work
    return [r.createdAt.slice(0, 19).replace("T", " "), { html: `<a href="${esc(r.id)}.html">${esc(r.id)}</a>` }, r.tool, r.name ?? "", r.trials, link && r.model];
  }))));
  const r = store.readResult(id);
  if (!r) throw Error(`no saved result ${id}`);
  return store.save(store.at("reports", store.safe(id) + ".html"), page(r.input.name || r.id, `<p>${esc(r.tool)}, ${esc(r.createdAt)}. <a href="index.html">All results</a></p>` +
    Object.entries(r.output).filter(([, v]) => v !== null).map(([k, v]) => section(k, v)).join("") + `<h2>Asked for</h2><pre>${esc(JSON.stringify(r.input, null, 2))}</pre><h2>Made by</h2><pre>${esc(JSON.stringify(r.versions, null, 2))}</pre>`));
}
module.exports = { report };
