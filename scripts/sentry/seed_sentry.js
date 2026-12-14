// Build Sentry import payloads from the simulator dataset, write them as JSON and CSV, and optionally
// POST them to a live Sentry.
//
//   node scripts/sentry/seed_sentry.js [--strategy RANDOM] [--date 2023-01-05 | --waves 3] [--out DIR]
//                                      [--post] [--release] [--warehouse-code SIM3D] [--warehouse-id N]
//
// Output (default DIR: <os tmp>/3d-wms-sentry-seed, outside the repo):
//   zones.json, bins.csv, items.csv, inventory-adjustments.csv, sales-orders.csv, manifest.json
// The CSVs match Sentry's admin import columns (POST /api/admin/import/<entity>, max 5000 rows/request).
// Data honesty: opening stock and order->SKU lines are SYNTHETIC; every stock row carries a memo saying so,
// and manifest.json records it.
// --post logs in with SENTRY_URL / SENTRY_USERNAME / SENTRY_PASSWORD (or the env file written by
// setup_live.js) and imports zones, bins, items and stock; --release also imports the sales orders.
// The target warehouse is looked up by --warehouse-code and created when missing; --warehouse-id is only
// used when given explicitly. Never seed into Sentry's demo warehouses. Exits non-zero on any import error.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const mapping = require("../../src/core/sim/wms/mapping");
const { SentryWms, buildImportPayloads } = require("../../src/core/sim/wms/SentryWms");

function arg(name, dflt) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : dflt;
}
const flag = (name) => process.argv.includes("--" + name);

function toCsv(rows) {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return cols.join(",") + "\n" + rows.map((r) => cols.map((c) => cell(r[c])).join(",")).join("\n") + "\n";
}

async function main() {
  const footwear = require("../../data/footwear.json");
  const wavesData = require("../../data/waves.json");
  const strategy = arg("strategy", "RANDOM");
  const date = arg("date", null);
  const waves = arg("waves", null);
  const warehouseCode = arg("warehouse-code", process.env.SENTRY_WAREHOUSE_CODE || "SIM3D");
  const explicitId = arg("warehouse-id", process.env.SENTRY_WAREHOUSE_ID || null);
  let env = {};
  if (flag("post") && !process.env.SENTRY_PASSWORD) env = require("./setup_live").readEnvFile();
  const creds = { SENTRY_URL: process.env.SENTRY_URL || env.SENTRY_URL, SENTRY_USERNAME: process.env.SENTRY_USERNAME || env.SENTRY_USERNAME,
    SENTRY_PASSWORD: process.env.SENTRY_PASSWORD || env.SENTRY_PASSWORD };
  let warehouseId = explicitId !== null ? Number(explicitId) : null;
  if (flag("post") && warehouseId === null) {
    const wh = await require("./setup_live").resolveWarehouse(creds, warehouseCode);
    warehouseId = wh.id;
    console.log(`Warehouse ${warehouseCode}: #${wh.id} (${wh.created ? "created" : "existing"})`);
  }
  const out = arg("out", path.join(os.tmpdir(), "3d-wms-sentry-seed"));

  const seed = mapping.buildSeed(footwear, wavesData, { strategy, date: date || undefined, waveCount: waves !== null ? Number(waves) : (date ? undefined : 3) });
  const P = buildImportPayloads(seed, { warehouseId, warehouseCode });
  const soRows = seed.orders.flatMap((o) => o.lines.map((l) => ({ so_number: o.soNumber, sku: mapping.toSentrySku(l.sku), quantity: l.qty, warehouse_id: warehouseId, customer: "synthetic (simulator)" })));

  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "zones.json"), JSON.stringify(P.zones, null, 2));
  fs.writeFileSync(path.join(out, "bins.csv"), toCsv(P.bins));
  fs.writeFileSync(path.join(out, "items.csv"), toCsv(P.items));
  fs.writeFileSync(path.join(out, "inventory-adjustments.csv"), toCsv(P.adjustments));
  fs.writeFileSync(path.join(out, "sales-orders.csv"), toCsv(soRows));
  const manifest = {
    source: seed.meta.source,
    synthetic: seed.meta.synthetic,
    strategy, inventorySeed: seed.meta.inventorySeed, date, waves: waves !== null ? Number(waves) : null, warehouseId, warehouseCode,
    counts: { zones: P.zones.length, bins: P.bins.length, items: P.items.length, stockRows: P.adjustments.length,
      stockUnits: P.adjustments.reduce((s, a) => s + a.qty, 0), salesOrders: seed.orders.length, salesOrderLines: soRows.length },
    mapping: {
      bins: "location id -> bin_code; levels 1-2 Pickable in zone <aisle letter>; levels 3-4 Pickable in zone RSV with pick_sequence >= 1000000; STG-IN-01 / PACK-01 Staging",
      items: "REF|size -> sku REF-size; upc = GS1 prefix-2 in-house number by index",
      orders: "SO-<wave>-<Customer_Order>; lines assigned to orders in sequence (synthetic)",
    },
  };
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Wrote Sentry import files to ${out}: ${JSON.stringify(manifest.counts)}`);

  if (!flag("post")) return;
  let pickers;
  try { pickers = env.SENTRY_PICKERS ? JSON.parse(env.SENTRY_PICKERS) : undefined; } catch (e) { pickers = undefined; }
  const w = new SentryWms({ baseUrl: creds.SENTRY_URL, username: creds.SENTRY_USERNAME,
    password: creds.SENTRY_PASSWORD, warehouseId, warehouseCode, pickers, timeoutMs: 600000 });
  const c = await w.connect({ simTime: 0 });
  if (!c.ok) throw Error(`connect: ${c.code} ${c.message}`);
  const s = await w.seed({ locations: seed.locations, skus: seed.skus, orders: seed.orders, initialStock: seed.initialStock }, { simTime: 0 });
  if (!s.ok) throw Error(`seed: ${s.code} ${s.message}`);
  console.log(`Seeded Sentry: bins ${s.bins}, items ${s.items}, stock rows ${s.stockRows}, import errors ${s.importErrors.length}`);
  if (s.importErrors.length) { console.error(JSON.stringify(s.importErrors.slice(0, 10), null, 2)); process.exitCode = 1; }
  if (flag("release")) {
    const r = await w.releaseOrders(seed.orders.map((o) => o.orderId), { simTime: 0 });
    if (!r.ok) throw Error(`release: ${r.code} ${r.message}`);
    console.log(`Released ${r.released.length} SOs (${r.already.length} already present)`);
    if (r.importErrors && r.importErrors.length) { console.error(JSON.stringify(r.importErrors.slice(0, 10), null, 2)); process.exitCode = 1; }
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
