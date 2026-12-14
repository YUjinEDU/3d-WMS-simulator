// Runs one scenario through LocalWms and through SentryWms against scripts/sentry/fake_sentry.js and
// asserts equal outcomes: seed -> wave -> picks (wrong scan, short) -> complete -> pack -> ship ->
// transfer / receive / put-away -> reconcile. Plus seam (InformationLayer-shaped) parity, retries,
// no-resume, raw HTTP shape checks and the silent-shortfall guard at model level.
// What this proves: LocalWms and the fake agree, and the HTTP adapter maps ids, shapes and errors
// correctly against the fake. It does NOT prove conformance with a live Sentry (none was run).

const assert = require("node:assert/strict");
const { LocalWms } = require("../src/core/sim/wms/LocalWms");
const { SentryWms, mapError, buildImportPayloads } = require("../src/core/sim/wms/SentryWms");
const { ERROR_CODES: E, stockMap } = require("../src/core/sim/wms/WmsAdapter");
const { SO_STATUS, BATCH_STATUS, TASK_STATUS } = require("../src/core/sim/constants");
const mapping = require("../src/core/sim/wms/mapping");
const { startFakeSentry } = require("./sentry/fake_sentry");
const footwear = require("../data/footwear.json");
const wavesData = require("../data/waves.json");

const PASSWORD = "fake-only-test";
const USERS = ["admin", "picker-1", "picker-2"].map((u) => ({ username: u, password: PASSWORD, role: u === "admin" ? "ADMIN" : "USER" }));
const LIVE = process.argv.includes("--live");
// Live runs share one database across runs, so ids get a per-run tag and each run gets its own warehouse.
const TAG = LIVE ? "L" + Date.now().toString(36).toUpperCase() + "-" : "";
let checks = 0;
const failures = [];
const eq = (a, b, msg) => {
  checks++;
  if (!LIVE) return assert.deepStrictEqual(a, b, msg);
  try { assert.deepStrictEqual(a, b, msg); console.log("  live PASS " + msg); } catch (e) {
    failures.push(msg);
    console.log(`  live FAIL ${msg}\n    sentry: ${JSON.stringify(a).slice(0, 600)}\n    local:  ${JSON.stringify(b).slice(0, 600)}`);
  }
};
const yes = (v, msg) => eq(!!v, true, msg);

const SEED = mapping.buildSeed(footwear, wavesData, { strategy: "RANDOM", waveCount: 3 });
for (const o of SEED.orders) { o.orderId = TAG + o.orderId; o.soNumber = mapping.soNumber(o.orderId); }
const seedData = { locations: SEED.locations, skus: SEED.skus, orders: SEED.orders, initialStock: SEED.initialStock };
const upcOf = new Map(SEED.skus.map((s) => [s.sku, s.upc]));

function makeSentry(url, extra = {}) {
  return new SentryWms({ baseUrl: url, username: "admin", password: PASSWORD, warehouseId: 1, warehouseCode: "SIM", ratePerSec: 0, concurrency: 4, retryBaseMs: 1,
    pickers: { "picker-1": { username: "picker-1", password: PASSWORD }, "picker-2": { username: "picker-2", password: PASSWORD } }, ...extra });
}

const pickTask = (t) => t && { sku: t.sku, bin: t.bin, qty: t.qty, status: t.status, pickSequence: t.pickSequence, barcode: t.barcode };
const res = (r) => (r.ok ? { ok: true } : { ok: false, code: r.code });

// ---------------------------------------------------------------------------------- core scenario
async function coreScenario(w) {
  const T = []; // transcript
  const ctx = (simTime) => ({ simTime });
  const truth = stockMap(SEED.initialStock); // physical stock, kept by the "sim" (this test)
  const phys = (bin, sku, d) => { const k = bin + "\u0000" + sku; truth.set(k, (truth.get(k) || 0) + d); };

  const c = await w.connect(ctx(0));
  yes(c.ok, "connect " + c.message);
  const s = await w.seed(seedData, ctx(0));
  yes(s.ok, "seed " + s.message);
  T.push(["seed", s.bins, s.items, s.stockRows, (s.importErrors || []).length]);

  const wave0 = SEED.orders.filter((o) => o.waveId === String(wavesData.waves[0][0])).slice(0, 6).map((o) => o.orderId);
  const rel = await w.releaseOrders(wave0, ctx(1));
  T.push(["release", rel.ok, rel.released, rel.already]);
  const rel2 = await w.releaseOrders([wave0[0], "nope/1"], ctx(1));
  T.push(["release-again", rel2.already, rel2.unknown]);

  // coverage pre-flight: an order for more units than exist
  const sku0 = SEED.initialStock[0].sku;
  const big = { orderId: TAG + "TEST/BIG", lines: [{ sku: sku0, qty: 100000 }] };
  await w.releaseOrders([big], ctx(2));
  const cov = await w.waveCreate([...wave0.slice(0, 2), TAG + "TEST/BIG"], "picker-2", ctx(2));
  T.push(["coverage", res(cov), cov.details]);
  const covRetry = await w.waveCreate([TAG + "TEST/BIG"], "picker-2", { simTime: 2, excludeOrderIds: [TAG + "TEST/BIG"] });
  T.push(["coverage-exclude-all", res(covRetry)]);

  const wave = await w.waveCreate(wave0, "picker-1", ctx(3));
  yes(wave.ok, "waveCreate " + wave.message);
  const batchId = wave.batchId;
  T.push(["wave", wave.tasks.map(pickTask), wave.cancelledBatches]);
  const dup = await w.waveCreate([wave0[0]], "picker-2", ctx(3));
  T.push(["already-in-batch", res(dup), dup.details && dup.details.orderId]);

  // wrong scan: no state change
  let next = await w.taskNext(batchId, ctx(4));
  const first = next.task;
  const wrongUpc = [...upcOf.values()].find((u) => u !== first.barcode);
  const wrong = await w.pickConfirm(first, wrongUpc, first.qty, ctx(4));
  T.push(["wrong-scan", res(wrong), /^Wrong item scanned/.test(wrong.message)]);
  const over = await w.pickConfirm(first, first.barcode, first.qty + 1, ctx(4));
  T.push(["over-pick", res(over)]);
  const early = await w.batchComplete(batchId, ctx(4));
  T.push(["complete-early", res(early)]);
  T.push(["after-wrong-scan", pickTask((await w.taskNext(batchId, ctx(4))).task)]);

  // pick loop; the 2nd task is short: someone lost the units physically (truth -qty), WMS still has them
  let i = 0, shortTask = null;
  for (;;) {
    next = await w.taskNext(batchId, ctx(10 + i));
    if (next.done) break;
    const t = next.task;
    if (i === 1) {
      phys(t.bin, t.sku, -t.qty); // shrinkage the WMS does not know about
      const sh = await w.pickShort(t, 0, ctx(10 + i));
      T.push(["short", res(sh), sh.shortage]);
      shortTask = t;
    } else {
      const r = await w.pickConfirm(t, t.barcode, t.qty, ctx(10 + i));
      T.push(["confirm", res(r), r.remainingTasks]);
      phys(t.bin, t.sku, -t.qty);
    }
    i++;
  }
  const again = await w.pickConfirm(first, first.barcode, first.qty, ctx(30));
  T.push(["confirm-twice", res(again)]);
  const done = await w.batchComplete(batchId, ctx(31));
  T.push(["complete", res(done), done.summary]);
  const twice = await w.batchComplete(batchId, ctx(31));
  T.push(["complete-twice", res(twice)]);
  T.push(["batch", (await w.batchTasks(batchId, ctx(31))).status]);

  // packing and shipping
  const shipEarly = await w.shipFulfill(wave0[0], "CARRIER-B", "TRK-1", ctx(40));
  T.push(["ship-before-pack", res(shipEarly)]);
  for (const id of wave0) {
    const o = await w.order(id, ctx(41));
    T.push(["order-picked", id, o.status, o.lines]);
    const notOn = await w.packVerifyScan(id, [...upcOf.values()].find((u) => !o.lines.some((l) => upcOf.get(l.sku) === u)), 1, ctx(41));
    T.push(["pack-not-on-order", res(notOn)]);
    const incomplete = o.lines.some((l) => l.picked > 0) ? await w.packCompleteOrder(id, ctx(41)) : null;
    if (incomplete) T.push(["pack-complete-early", res(incomplete)]);
    for (const l of o.lines) {
      if (l.picked <= l.packed) continue;
      const v = await w.packVerifyScan(id, upcOf.get(l.sku), l.picked - l.packed, ctx(42));
      T.push(["pack-verify", res(v), v.lineComplete, v.allVerified]);
      const v2 = await w.packVerifyScan(id, upcOf.get(l.sku), 1, ctx(42));
      T.push(["pack-verify-again", res(v2)]);
    }
    const pc = await w.packCompleteOrder(id, ctx(43));
    T.push(["pack-complete", res(pc)]);
    const sh = await w.shipFulfill(id, "CARRIER-B", "TRK-" + id, ctx(44));
    T.push(["ship", res(sh), sh.linesShipped, sh.totalQuantity]);
    T.push(["order-final", (await w.order(id, ctx(44))).status]);
  }

  // replenishment = transfer (reserve -> face), then receive + put-away
  const reserve = SEED.initialStock.find((r) => r.bin.match(/-\d[34]$/) && r.qty >= 2);
  const face = SEED.locations.find((l) => !l.reserve && l.binType === "Pickable");
  const tr = await w.transferMove(reserve.bin, face.id, reserve.sku, 2, "replenishment", ctx(50));
  T.push(["replenish", res(tr), tr.fromRemaining, tr.toQuantity]);
  phys(reserve.bin, reserve.sku, -2); phys(face.id, reserve.sku, 2);
  const tooMuch = await w.transferMove(reserve.bin, face.id, reserve.sku, 99999, "replenishment", ctx(50));
  T.push(["replenish-too-much", res(tooMuch)]);
  const same = await w.transferMove(face.id, face.id, reserve.sku, 1, "move", ctx(50));
  T.push(["move-same-bin", res(same)]);

  const rcvSku = SEED.skus[5].sku;
  const rc = await w.poReceive(TAG + "PO-TEST-1", [{ sku: rcvSku, ordered: 12, qty: 6 }], "STG-IN-01", ctx(60));
  T.push(["receive", res(rc), rc.poStatus]);
  const overR = await w.poReceive(TAG + "PO-TEST-1", [{ sku: rcvSku, qty: 7 }], "STG-IN-01", ctx(61));
  T.push(["over-receipt", res(overR)]);
  const rc2 = await w.poReceive(TAG + "PO-TEST-1", [{ sku: rcvSku, qty: 6 }], "STG-IN-01", ctx(62));
  T.push(["receive-rest", res(rc2), rc2.poStatus]);
  phys("STG-IN-01", rcvSku, 12);
  const pa = await w.putawayConfirm(rcvSku, "STG-IN-01", face.id, 10, ctx(63));
  T.push(["putaway", res(pa)]);
  phys("STG-IN-01", rcvSku, -10); phys(face.id, rcvSku, 10);

  // reconcile: exactly the phantom units from the short
  const trueStock = [...truth].filter(([, q]) => q > 0).map(([k, qty]) => { const [bin, sku] = k.split("\u0000"); return { bin, sku, qty }; });
  const rec = await w.reconcile(trueStock, ctx(70));
  T.push(["reconcile", rec.ok, rec.mismatches, rec.phantomUnits, rec.missingUnits]);
  const actualAtShort = truth.get(shortTask.bin + "\u0000" + shortTask.sku) || 0;
  eq(rec.mismatches, [{ bin: shortTask.bin, sku: shortTask.sku, wms: actualAtShort + shortTask.qty, actual: actualAtShort, delta: shortTask.qty, kind: "phantom" }],
    `${w.backend}: reconcile reports exactly the short's phantom units`);
  const inv = await w.inventory(null, ctx(70));
  T.push(["inventory-hash", inv.rows.length, inv.rows.reduce((s, r) => s + r.onHand * 7 + r.allocated * 13, 0)]);
  T.push(["inventory-face", (await w.inventory(face.id, ctx(70))).rows]);
  return T;
}

// ---------------------------------------------------------------------------------- no-resume
async function noResume(w) {
  const ctx = { simTime: 100 };
  const ids = SEED.orders.filter((o) => o.waveId === String(wavesData.waves[1][0])).slice(0, 4).map((o) => o.orderId);
  await w.releaseOrders(ids, ctx);
  const a = await w.waveCreate(ids.slice(0, 2), "picker-1", ctx);
  const b = await w.waveCreate(ids.slice(2, 4), "picker-2", ctx);
  const a2 = await w.waveCreate(ids.slice(0, 1), "picker-1", ctx); // same picker again: batch a is reverted
  const out = [res(a), res(b), res(a2), a2.cancelledBatches.length, (await w.batchTasks(a.batchId, ctx)).status, (await w.batchTasks(b.batchId, ctx)).status];
  await w.batchCancel(a2.batchId, ctx);
  await w.batchCancel(b.batchId, ctx);
  out.push((await w.batchTasks(b.batchId, ctx)).status, (await w.order(ids[3], ctx)).lines);
  return out;
}

// ---------------------------------------------------------------------------------- seam scenario
async function seamScenario(w) {
  const wv = wavesData.waves[2];
  const orderIds = mapping.expandWaveOrders(wv);
  // stops like the sim builds them: one unit per pick line, at the WMS-chosen-or-not cell
  const faceBinOf = new Map();
  for (const r of SEED.initialStock) if (!/-\d[34]$/.test(r.bin) && !faceBinOf.has(r.sku)) faceBinOf.set(r.sku, r.bin);
  const stops = wv[2].slice(0, 8).map((idx, i) => {
    const key = wavesData.skus[idx];
    const bin = faceBinOf.get(key) || "UNSLOTTED";
    return { orderId: orderIds[i], cell: { key, index: 0, loc: { id: bin } }, loc: { id: bin } };
  }).filter((s) => s.loc.id !== "UNSLOTTED");
  const actor = { id: "picker-1" }, sup = { id: "sup" };
  const cw = w.createWave({ waveId: TAG + wv[0], orderIds: [...new Set(stops.map((s) => s.orderId))], stops, actor, supervisor: sup, simTime: 200 });
  const out = [["createWave", cw.batchId, [...cw.stopTaskMap.values()]]];
  if (cw.done) out.push(["createWave-done", res(await cw.done)]); else out.push(["createWave-done", res(cw)]);
  const units = [...cw.stopTaskMap.values()];
  const wrong = w.scan(actor, { taskId: units[0], barcode: "000000000000", simTime: 201 });
  out.push(["scan-wrong", res(wrong.done ? await wrong.done : wrong)]);
  units.forEach((u, i) => {
    if (i === 2) w.reportShort(actor, sup, { taskId: u, qtyFound: 0, simTime: 202 + i });
    else if (i !== 3) w.confirmPick(actor, { taskId: u, qty: 1, simTime: 202 + i });
    // unit 3 is never reported: completeBatch shorts it
  });
  const cb = w.completeBatch(actor, cw.batchId, 220);
  out.push(["completeBatch", res(cb.done ? await cb.done : cb)]);
  out.push(["nextTask", w.nextTask(cw.batchId) && w.nextTask(cw.batchId).id]);
  const soIds = [...new Set(stops.map((s) => s.orderId))];
  for (const so of soIds) {
    const pk = w.packComplete({ id: "packer" }, sup, { soId: so, simTime: 230 });
    out.push(["packComplete", so, res(pk.done ? await pk.done : pk)]);
  }
  const sh = w.ship({ id: "shipper" }, { orderIds: soIds, carrier: "CARRIER-B", simTime: 240 });
  const shr = sh.done ? await sh.done : sh;
  out.push(["ship", res(shr), shr.results.map(res)]);
  for (const so of soIds) out.push(["status", so, (await w.order(w.wmsOrderId(so), { simTime: 241 })).status]);
  const tf = w.transfer(actor, { source: { key: SEED.initialStock[0].sku, loc: { id: SEED.initialStock[0].bin } }, targetDeltas: [{ target: { loc: { id: "PACK-01" } }, pairs: 1 }], simTime: 250 });
  out.push(["transfer", res(tf.done ? await tf.done : tf)]);
  const rv = w.receive({ id: "rcv" }, { skuPairs: [{ skuKey: SEED.skus[7].sku, qty: 6 }, { skuKey: SEED.skus[8].sku, qty: 6 }], varianceShort: 2, simTime: 260, poId: TAG + "PO-SIM-1" });
  out.push(["receive", rv.id, res(rv.done ? await rv.done : rv), (rv.done ? await rv.done : rv).poStatus]);
  await w.drain();
  out.push(["divergences", w.divergences().map((d) => d.type)]);
  return out;
}

// ---------------------------------------------------------------------------------- fire-and-forget
// The sim calls the seam from its tick without awaiting. One customer order recurs in two waves
// (7,189 recurrences in the dataset). Everything must still land in order after drain().
async function seamFireAndForget(w) {
  const faceRows = SEED.initialStock.filter((r) => !/-\d[34]$/.test(r.bin) && r.qty >= 3);
  const mk = (r) => ({ orderId: "C1", cell: { key: r.sku, index: 0, loc: { id: r.bin } }, loc: { id: r.bin } });
  const sup = { id: "sup" }, p1 = { id: "picker-1" }, p2 = { id: "picker-2" };
  const a = w.createWave({ waveId: TAG + "FF1", orderIds: ["C1"], stops: [mk(faceRows[0]), mk(faceRows[1])], actor: p1, supervisor: sup, simTime: 400 });
  for (const t of a.stopTaskMap.values()) w.confirmPick(p1, { taskId: t, qty: 1, simTime: 401 });
  const b = w.createWave({ waveId: TAG + "FF2", orderIds: ["C1"], stops: [mk(faceRows[2])], actor: p2, supervisor: sup, simTime: 402 });
  for (const t of b.stopTaskMap.values()) w.confirmPick(p2, { taskId: t, qty: 1, simTime: 403 });
  const ns = w.reportShort(p2, sup, { taskId: null, qtyFound: 0, skuKey: faceRows[0].sku, simTime: 403 }); // InformationLayer.recordWaveShortLine
  w.completeBatch(p1, a.batchId, 404);
  w.completeBatch(p2, b.batchId, 405);
  w.packVerify({ id: "packer" }, sup, { soId: "C1", simTime: 406 }); // InformationLayer packVerify = verify + PACKED
  w.packComplete({ id: "packer" }, sup, { soId: "C1", simTime: 407 });
  const s1 = w.ship({ id: "shipper" }, { orderIds: ["C1"], simTime: 408 });
  const s2 = w.ship({ id: "shipper" }, { orderIds: ["C1"], simTime: 409 });
  const rv = w.receive({ id: "rcv" }, { skuPairs: [{ skuKey: SEED.skus[9].sku, qty: 6 }], simTime: 410, poId: TAG + "PO-FF-1" });
  await w.drain();
  const r1 = s1.done ? await s1.done : s1, r2 = s2.done ? await s2.done : s2, rr = rv.done ? await rv.done : rv;
  return [res(ns), ns.ignored, res(r1), res(r2), rr.status,
    (await w.order(TAG + "FF1/C1", { simTime: 411 })).status, (await w.order(TAG + "FF2/C1", { simTime: 411 })).status, w.wmsOrderId("C1")];
}

// Deterministic check of the queue's rate and concurrency caps on a virtual clock.
async function queueCaps() {
  const { RequestQueue } = require("../src/core/sim/wms/SentryWms");
  // Virtual timers: sleep() resolves when the driver advances the clock to its wake time.
  let now = 0, active = 0, maxActive = 0;
  const timers = [];
  const sleep = (ms) => new Promise((r) => timers.push({ at: now + ms, r }));
  const q = new RequestQueue({ concurrency: 2, ratePerSec: 4, now: () => now, sleep });
  const starts = [];
  let done = false;
  const all = Promise.all([0, 1, 2, 3, 4].map(() => q.push(async () => {
    starts.push(now); active++; maxActive = Math.max(maxActive, active);
    await sleep(600); // each request holds a connection for 600 ms
    active--;
  }))).then(() => { done = true; });
  while (!done) {
    await new Promise((r) => setImmediate(r));
    if (!timers.length) continue;
    timers.sort((x, y) => x.at - y.at);
    const t = timers.shift(); now = t.at; t.r();
  }
  await all;
  return { starts, maxActive, sent: q.stats.sent };
}

// ---------------------------------------------------------------------------------- main
async function main() {
  const fake = await startFakeSentry(0, { users: USERS });
  try {
    // raw HTTP shape checks against the fake
    const post = (p, body, token) => fetch(fake.url + p, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
    const bad = await post("/api/auth/login", { username: "admin", password: "wrong" });
    eq(bad.status, 401, "bad login 401");
    const login = await (await post("/api/auth/login", { username: "admin", password: PASSWORD })).json();
    eq(Object.keys(login).sort(), ["token", "user"], "login body keys");
    eq((await post("/api/picking/complete-batch", { batch_id: 1 })).status, 401, "no token 401");

    // core parity
    const local = new LocalWms();
    const sentry = makeSentry(fake.url);
    const tl = await coreScenario(local);
    const ts = await coreScenario(sentry);
    for (let k = 0; k < Math.max(tl.length, ts.length); k++) eq(ts[k], tl[k], `core step ${k} (${tl[k] && tl[k][0]})`);
    const codes = tl.filter((x) => x[1] && x[1].code).map((x) => x[0] + ":" + x[1].code);
    yes(codes.includes("wrong-scan:WRONG_ITEM") && codes.includes("coverage:INSUFFICIENT_COVERAGE") && codes.includes("complete-early:PENDING_TASKS")
      && codes.includes("ship-before-pack:INVALID_STATE") && codes.includes("over-receipt:OVER_RECEIPT") && codes.includes("pack-not-on-order:NOT_ON_ORDER"), "expected typed errors seen: " + codes.join(" "));

    // raw shape: wrong scan and coverage bodies as Sentry sends them
    const tok = login.token;
    const anyTask = fake.db.tasks.find((t) => t.status === "PICKED");
    const raw = await post("/api/picking/confirm", { pick_task_id: anyTask.pick_task_id, scanned_barcode: "x", quantity_picked: 1 }, tok);
    eq([raw.status, Object.keys(await raw.json())], [400, ["error"]], "confirm error body is {error}");
    eq(mapError(409, { error_type: "insufficient_coverage", error: "x" })[0], E.INSUFFICIENT_COVERAGE, "mapError 409 coverage");
    eq(mapError(400, { error: "Wrong item scanned. Expected SKU: A-1" })[0], E.WRONG_ITEM, "mapError wrong scan");
    eq(mapError(403, { error: "password_change_required" })[0], E.PASSWORD_CHANGE_REQUIRED, "mapError forced password change");

    // no-resume parity (one Sentry user per picker)
    eq(await noResume(sentry), await noResume(local), "no-resume parity");

    // seam parity (InformationLayer shapes)
    const sl = await seamScenario(local);
    const ss = await seamScenario(sentry);
    for (let k = 0; k < Math.max(sl.length, ss.length); k++) eq(ss[k], sl[k], `seam step ${k} (${sl[k] && sl[k][0]})`);

    const ffl = await seamFireAndForget(local);
    const ffs = await seamFireAndForget(sentry);
    eq(ffs, ffl, "fire-and-forget seam parity (recurring order id, no awaits)");
    if (process.env.WMS_DEBUG) console.log("fire-and-forget", JSON.stringify(ffl));
    eq(ffl.slice(5, 7), [SO_STATUS.SHIPPED, SO_STATUS.SHIPPED], "both waves' SOs of a recurring order shipped");
    const qc = await queueCaps();
    eq(qc, { starts: [0, 250, 600, 850, 1200], maxActive: 2, sent: 5 }, "queue: 4 req/s rate cap and concurrency 2 on a virtual clock");

    // retries: 500 twice then success; 429 with Retry-After; timeouts on writes are not retried
    await post("/__fault", { method: "POST", path: "/api/picking/wave-create", status: 500, count: 2 });
    await post("/__fault", { method: "GET", path: "/api/admin/inventory", status: 429, count: 1, retryAfter: 0 });
    const before = sentry.q.stats.retried;
    const extra = { orderId: "TEST/RETRY", lines: [{ sku: SEED.initialStock[3].sku, qty: 1 }] };
    await sentry.releaseOrders([extra], { simTime: 300 });
    const rw = await sentry.waveCreate(["TEST/RETRY"], "picker-2", { simTime: 300 });
    yes(rw.ok, "wave-create succeeds after two 500s");
    yes((await sentry.inventory(null, { simTime: 300 })).ok, "inventory read succeeds after 429");
    eq(sentry.q.stats.retried - before, 3, "three retries");
    const flaky = makeSentry(fake.url, { fetch: async (u, o) => { if (o.method === "POST" && /confirm/.test(u)) { const e = new Error("aborted"); e.name = "AbortError"; throw e; } return fetch(u, o); } });
    await flaky.connect({ simTime: 301 });
    const ut = await flaky.pickConfirm({ taskId: "1", batchId: "1", qty: 1 }, "x", 1, { simTime: 301 });
    eq(ut.code, E.UNKNOWN_OUTCOME, "write timeout -> UNKNOWN_OUTCOME, not retried");

    // silent-shortfall guard at model level (unreachable through wave-create's pre-flight)
    const m = new LocalWms();
    m.seed(seedData);
    const oid = SEED.orders[0].orderId;
    m.releaseOrders([oid]);
    const wm = m.waveCreate([oid], "p");
    for (const t of wm.tasks) m.pickConfirm(t, t.barcode, t.qty);
    m.orders.get(oid).lines[0].picked -= 1; // a line that lost a unit with no SHORT marker
    eq(m.batchComplete(wm.batchId).code, E.SILENT_SHORTFALL, "silent-shortfall guard");

    // payload labelling
    const P = buildImportPayloads(seedData, { warehouseId: 1, warehouseCode: "SIM" });
    yes(P.adjustments.every((a) => /SYNTHETIC/.test(a.memo)), "opening stock marked synthetic");
    yes(P.bins.filter((b) => b.description).every((b) => b.pick_sequence >= mapping.RESERVE_SEQUENCE_OFFSET), "reserve bins walked last");

    console.log(`WMS adapter parity OK: ${checks} checks; core steps ${tl.length}, seam steps ${sl.length}; HTTP requests to fake ${fake.db.requests.length}; ` +
      `Sentry queue ${JSON.stringify(sentry.q.stats)}; seam divergences ${JSON.stringify(sl[sl.length - 1][1])}`);
  } finally {
    fake.server.close();
  }
}

// ---------------------------------------------------------------------------------- live
// Same scenarios against a real Sentry (scripts/sentry/setup_live.js must have run, or will run now).
// Fault injection, the fake's raw table checks and the model-level guard are fake/local-only.
async function mainLive() {
  const { ensureLiveCredentials, createLiveWarehouse, ENV_FILE } = require("./sentry/setup_live");
  const env = await ensureLiveCredentials(process.env.SENTRY_URL || "http://localhost:5000");
  const code = "SIM" + TAG.replace(/[^A-Z0-9]/g, "");
  const warehouseId = await createLiveWarehouse(env, code, `Simulator test ${TAG.slice(0, -1)}`);
  const pk = JSON.parse(env.SENTRY_PICKERS);
  console.log(`LIVE Sentry ${env.SENTRY_URL}, warehouse ${code} (#${warehouseId}), run tag ${TAG}, credentials from ${ENV_FILE}`);
  const sentry = new SentryWms({ baseUrl: env.SENTRY_URL, username: env.SENTRY_USERNAME, password: env.SENTRY_PASSWORD, warehouseId, warehouseCode: code,
    ratePerSec: 4, concurrency: 2, timeoutMs: 600000, pickers: { "picker-1": pk["sim-picker-1"], "picker-2": pk["sim-picker-2"] } });
  const raw = (method, p, body, token) => fetch(env.SENTRY_URL + p, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });

  eq((await raw("POST", "/api/auth/login", { username: "sim-picker-1", password: "wrong-password-1" })).status, 401, "live: bad login 401");
  const t0 = Date.now();
  const local = new LocalWms();
  const tl = await coreScenario(local);
  const ts = await coreScenario(sentry);
  console.log(`core scenario on live Sentry took ${((Date.now() - t0) / 1000).toFixed(0)} s, ${sentry.requestLog.length} requests`);
  for (let k = 0; k < Math.max(tl.length, ts.length); k++) eq(ts[k], tl[k], `core step ${k} (${tl[k] && tl[k][0]})`);

  const login = await (await raw("POST", "/api/auth/login", { username: env.SENTRY_USERNAME, password: env.SENTRY_PASSWORD })).json();
  eq(Object.keys(login).includes("token"), true, "live: login body has token");
  const firstTask = sentry.taskCache.keys().next().value;
  const r = await raw("POST", "/api/picking/confirm", { pick_task_id: Number(firstTask), scanned_barcode: "x", quantity_picked: 1 }, login.token);
  const body = await r.json();
  eq([r.status, Object.keys(body), /already PICKED|already SHORT/.test(body.error)], [400, ["error"], true], "live: confirm on a done task -> 400 {error: 'Pick task is already ...'}");

  eq(await noResume(sentry), await noResume(local), "no-resume parity");
  const sl = await seamScenario(local);
  const ss = await seamScenario(sentry);
  for (let k = 0; k < Math.max(sl.length, ss.length); k++) eq(ss[k], sl[k], `seam step ${k} (${sl[k] && sl[k][0]})`);
  const ffl = await seamFireAndForget(local);
  const ffs = await seamFireAndForget(sentry);
  eq(ffs, ffl, "fire-and-forget seam parity (recurring order id, no awaits)");
  eq(ffs.slice(5, 7), [SO_STATUS.SHIPPED, SO_STATUS.SHIPPED], "both waves' SOs of a recurring order shipped");

  console.log(`\nLIVE summary: ${checks - failures.length}/${checks} checks passed; queue ${JSON.stringify(sentry.q.stats)}; requests ${sentry.requestLog.length}`);
  if (failures.length) { console.log("FAILED:\n  " + failures.join("\n  ")); process.exit(1); }
}

(LIVE ? mainLive() : main()).catch((e) => { console.error(e); process.exit(1); });
