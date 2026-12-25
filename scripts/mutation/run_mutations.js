const fs = require("node:fs");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "../..");
const base = "610cdb34e11eb34cf0fc4a8f448a443d1acc4dca";
const inv = "footwear/inventory", route = "footwear/routing", grid = "footwear/TrafficGrid";
const info = "sim/InformationLayer", sim = "sim/WarehouseSim";
const sub_outbound = "sim/subsystems/outbound";
const sub_packing = "sim/subsystems/packing";
const sub_packers = "sim/subsystems/packers";
const sub_inbound = "sim/subsystems/inbound";
const sub_forklifts = "sim/subsystems/forklifts";
const sub_dispatch = "sim/subsystems/dispatch";
const sub_picking = "sim/subsystems/picking";
// WarehouseSim methods by subsystem (src/core/sim/subsystems/, roadmap step 5.5).
const sub_kpis = "sim/subsystems/kpis";
const movement = "sim/movement/index";
const following = "sim/movement/following";
const routeStep = "sim/movement/routeStep";
const autonomy = "sim/movement/autonomy";
const scanning = "sim/subsystems/scanning";
const suites = {
  test_movement: [
    // Rule F: only the head of an aisle's arrival-order queue enters.
    [grid,"if (firstInQueue !== agentId) {","if (false) {"],
    // Forklift wait registration: a refused forklift must close the aisle to new pickers.
    [grid,"aisle.forkliftWaiters.add(forkliftId);","void 0;"],
    // A forklift in an aisle wait must shrink its hold to its footprint (step 2.5a-3).
    [sub_forklifts,"if (lockWait && !moved) {","if (false) {"],
    // A truck turning in place towards the aisle it waits for is driving: it keeps its route mid-pivot.
    [sub_forklifts,"if (lockWait && !moved) {","if (lockWait && Math.hypot(fl.x - x0, fl.z - z0) <= 1e-4) {"],
    // A redirected truck at rest without a granted route re-plans from where it stands (no via corner).
    [sub_forklifts,"if (fl.routeVia && !fl.holdWait && (!st || Math.hypot(st.vx, st.vz) <= 0.05)) {","if (false) {"],
    // The route claim shrinks as the truck leaves an aisle.
    [sub_forklifts,"for (const aid of [...fl.routeAisles]) if (!keep.has(aid) && !body.has(aid)) fl.routeAisles.delete(aid);","void 0;"],
    // Reservation geometry: a point (pivot disc) against a segment is clamped onto the segment.
    ["sim/movement/forkliftTraffic","sN = Math.min(Math.max(-d, 0), a); sD = a; } // point CD","sN = -d; sD = a; } // point CD"],
    // Stop-exclusive dispatch: no pickup next to a forklift standing there.
    [sub_forklifts,"return !this.forklifts.some((o) => o !== fl && shapesConflict(stop,","return true || !this.forklifts.some((o) => o !== fl && shapesConflict(stop,"],
    // Pickers beyond a lowered picker count must still be stepped until back at staging (defect 5).
    [sub_picking,"const nPickers = this.pickerLoopEnd();","const nPickers = this.pickerCount;"],
    // Exclusive aisle cells: a follower is refused the cell its leader holds (moved from test_congestion, which
    // no longer reaches it: following and rule F stop the follower first in every congestion run).
    [grid,"if (owner && owner !== agentId)","if (false)"],
    [movement,"const HORIZON = 3.9","const HORIZON = -100"],
    [movement,"const budget = accel*dt","const budget = 100"],
    [movement,"const CLEARANCE = 1.25","const CLEARANCE = 0"],
    [movement,"const RIGHT = 1","const RIGHT = -1"],
    [movement,"const PERSONAL_SPACE = .55","const PERSONAL_SPACE = .05"],
    [movement,"const PITCH = 1.18","const PITCH = 0"],
    ["sim/movement/rackClearance","const halfW = grid.corridorUsableHalfW || 0.87","const halfW = 0.55"],
    [movement,"if (b.offRoute && !a.inStaging) continue;","if (false) continue;"],
    [movement,"if (loadA !== loadB) return loadB > loadA;","if (false) return loadB > loadA;"],
    ["sim/movement/rackClearance","const RACK_CLEARANCE_ENABLED = true;","const RACK_CLEARANCE_ENABLED = false;"],
    // Forklift aisle-wait intent set ignored at grant, and no trunk re-plan for a waiter refused by a standing
    // forklift (constructed fixtures in test_movement; seeds 77 and 50 no longer reach either stand-off).
    [sub_forklifts,"if (o.intentAisles.size && !(","if (false && o.intentAisles.size && !("],
    [sub_forklifts,"if (fl.holdWait && fl.routeTo && options.length === 1","if (false && fl.holdWait && fl.routeTo && options.length === 1"],
    // Picker yields to forklift (random-tie seed 1018 fixture): a picker out of the aisle must give it up.
    [grid,"leaveAisleIfOut(agentId, x, z, trolley) {","leaveAisleIfOut(agentId, x, z, trolley) { return false;"],
    // Refuge walk keeps to the aisle axis while body and trolley share the aisle (CLASS-BASED 8P seed 1 fixture).
    [routeStep,"? { x: target.x, z } : target;","? target : target;"],
    // The 60 s backstop must reach the sim (reset() once nulled the forklift backoff handler).
    [sim,"for (const r of this.traffic.vehicleBackoffRequests.splice(0)) this.backOffForklift(r.id, r.others, r.streak);","this.traffic.vehicleBackoffRequests.length = 0;"],
    // End stand of a grant past a waiting forklift kept clear of the waiter's route (F0 dev seed 11035 fixture).
    [sub_forklifts,"if (!res && end) {","if (false) {"],
    // A forklift backed off in a forklift cycle retreats, and resumes its job from the retreat point (retreat fixture).
    [sub_forklifts,"if (others.length && this.retreatForklift(fl)) return;","if (false) return;"],
    // Two trucks in each other's turn disc: the third back-off in a row reverses out, never through a picker behind.
    [sub_forklifts,"if (others.length && streak >= REVERSE_STREAK && this.reverseForklift(fl)) return;",""],
    [sub_forklifts,"if (inWay) {","if (false) {"],
    [sub_forklifts,"this.setForkliftRoute(fl, r.resume.x, r.resume.z);",""],
    // A second back-off during a retreat keeps the job stop (new retreat, and the 20 s stand).
    [sub_forklifts,"fl.retreat ? { ...fl.retreat.resume } : { x: fl.routeTo.x","false ? { ...fl.retreat.resume } : { x: fl.routeTo.x"],
    [sub_forklifts,"if (fl.retreat) { fl.routeTo = { ...fl.retreat.resume }; fl.retreat = null; }",""],
  ],
  test_inventory: [
    [inv,"caseCapacity = 28","caseCapacity = 29"],
    [inv,"change(state, source, -putAway);",""],
    [inv,"state.kpi.shortUnslotted++;","state.kpi.shortStockout++;"],
    [inv,"state.kpi.shortNoPickFace++;","state.kpi.shortUnslotted++;"],
    [inv,"state.kpi.shortWaitingReplenish++;","state.kpi.shortStockout++;"],
    [inv,"return face.qty === 0 || knownDemand > face.qty;","return true;",true],
    [inv,"group.reserve.length ? group.reserve : group.face","group.face"],
    [inv,"source.key !== target.key","false"],
    [inv,"Math.min(6, source.qty);","Math.min(7, source.qty);"],
    [route,"orderedStops: best.orderedStops,","orderedStops: best.orderedStops.slice(1),"],
    [route,"orderedStops: best.orderedStops,","orderedStops: best.orderedStops.reverse(),"],
    [route,"tote.boxes.push","this.totes[0].boxes.push"],

    [info,"if (cell && qtyFound > 0) this.adjustSystemQty(cell, -qtyFound);","if (cell) this.adjustSystemQty(cell, -1);"],
    [info,"if (so.shortQty > 0) {","if (false) {"],
    [info,"ok: false, retryDelay: 2.4","ok: true, retryDelay: 2.4"],
    [info,"task.status = TASK_STATUS.PICKED;","task.status = TASK_STATUS.SHORT;"],
    [info,"so.status = SO_STATUS.PACKED;","so.status = SO_STATUS.SHIPPED;"],
  ],
  test_congestion: [
    [grid,"aisle.pickers.size === 0 && !aisle.forklift","!aisle.forklift"],
    [grid,"detectAndResolveDeadlocks() {","detectAndResolveDeadlocks() { return [];"],
    [sim,"this.traffic.detectAndResolveDeadlocks();",""],
    ["sim/parameters","const touch = sampleTriangular","const touch = 5 * sampleTriangular"],
    ["sim/parameters","irng() < params.interruptionProb","false"],
    [sub_forklifts,"this.config.vehicleDrainPctPerActiveHour / 3600","65 / 3600"],
    [sub_picking,"const baseSpeed = (this.config.walkSpeedTrolley","const baseSpeed = 1.5 * (this.config.walkSpeedTrolley"],
    [sim,"createStreams(this.config.seed, {","createStreams(Math.random() * 4294967296, {"],
    [sim,"createStreams(this.config.seed, {","createStreams(9173, {"],
    [sub_picking,'p.postReturnPhase = needBreak ? "break" : (hasMoreWork ? "idle" : "off_shift");','p.postReturnPhase = "idle";'],
    [following,"const followSpeed = Math.max(0, bAlong + (along - targetGap) * 0.9);","const followSpeed = 0;",true],
  ],
  // Each calibration fix reverted to the constant it replaced must be caught.
  test_calibration: [
    [sub_forklifts,"const travelSpeed = this.config.forkliftTravelSpeed;","const travelSpeed = 2.4;"],
    [sub_inbound,"3600 / Math.max(1, this.config.inboundUnloadRate)","Math.max(4.0, Math.min(18.0, 240 / Math.max(12, this.config.inboundUnloadRate)))"],
    [sub_outbound,"const w = this.config.palletWrapTime *","const w = Math.min(90, this.config.palletWrapTime) *"],
    [sub_outbound,"this.config.trailerLoadTime / TRAILER_PALLET_SLOTS","2.0"],
    [sub_picking,"this.simTime + this.breakIntervalSec() - BREAK_SECONDS","this.simTime + 3600"],
    [sim,"this.traffic.motion.crowdSlowdown = crowdSlowdown(this.config); // reset()","// reset()"],
    [sim,"packStationCount ?? this.config.packStationsCount","packStationCount ?? 4"],
  ],
  // Unit ledger: the first three create or destroy pairs with no record, so closure must fail. The rest
  // break the order lifecycle (ship before every carton left, pack before resolved, cancel without re-queue).
  test_unit_conservation: [
    [sub_picking,"this.enqueuePackingBox(box.orderId, table);","if (this.totalUnloadedBoxes !== 100) this.enqueuePackingBox(box.orderId, table);"],
    [sub_packing,"this.sortToOutbound(carton);","this.sortToOutbound(carton); this.sortToOutbound({ ...carton, id: carton.id + \"x\" });"],
    [sub_packing,"rec.count -= take;","rec.count -= Math.min(rec.count, take + 1);"],
    [sub_outbound,"this.loadOnTruck(tr, cage);","this.loadOnTruck(tr, cage); this.wms.cmdShipFulfill(this.shipper, { orderIds: this.ordersOf(cage), simTime: this.simTime });"],
    [sub_outbound,"filter((oid) => !this.orderCartonsOpen.has(oid) &&","filter((oid) => true &&"],
    [sub_packing,"so.status === SO_STATUS.PICKED && aboard === 0;","(so.status === SO_STATUS.PICKED || so.status === SO_STATUS.OPEN);"],
    [sub_picking,"if (stops.length) this.pendingBatches.unshift({ ...item, stops, tripKey: `${item.tripKey}/r` });","if (stops.length) {}"],
  ],
  // Handled packing flow: a table reserved twice, a carton in the bay without the walk, packing before the pairs are
  // fetched, a truck walked through.
  test_packing_flow: [
    [sub_packers,"if (taken.has(i)) continue;","if (false) continue;"],
    [sub_packing,"if (st.outgoing) st.outgoing.push(carton);","if (false) st.outgoing.push(carton);"],
    [sub_packers,"const part = st.activeJob.from.find((f) => !f.got);","const part = st.activeJob.from.length > 1 ? undefined : st.activeJob.from.find((f) => !f.got);"],
    [sub_packers,"if (pa <= 0 || pb <= 0) continue;","continue;"],
  ],
  // Autonomous move rule: walked into somebody's lane, a one-lane aisle treated as two, the trolley against the legs
  // of the picker ahead.
  test_autonomous_movement: [
    // Two pickers that hold for each other: the one turning out goes on, or after a while the first of the two.
    [routeStep,"if (held && held.blockedBy === id && (toward < 0.5","if (held && held.blockedBy === id && (false && toward < 0.5"],
    [routeStep,"(held.blockedFor > MUTUAL_HOLD_S && id < p.id)","false"],
    [autonomy,"out[c.lane].push({ a: x0 - hi - gap, b: x1 - lo + gap, o });","void 0;"],
    ["sim/movement/space","const TWO_LANES = 4 * TROLLEY_HALF_W + 0.88;","const TWO_LANES = 1.4;"],
    [movement,"const NOSE = 1.95;","const NOSE = 0;"],
  ],
  // Picks decided by the scan: any box accepted, a label read from behind, a box both on the shelf and in the hand, one
  // left in the hand of a cancelled trip, a repeated confirmation booked twice.
  test_pda_scan: [
    [scanning,"if (answer.ok) {","if (true) {"],
    ["sim/pda","if (-dot(to, normal) / d < Math.cos(MAX_ANGLE)) return \"facing\";",""],
    [scanning,"change(this.trueInventory, cell, -1);","void 0;"],
    [sub_picking,"if (p.held) this.putBack(p);","p.held = undefined;"],
    [info,"if (box !== undefined && this.pickTasks.get(taskId)?.status !== TASK_STATUS.PENDING) {","if (false) {"],
  ],
  // Handled flow: a pair keeps its identity and its place; cages, pallets and trucks keep theirs.
  test_shipment_trace: [
    [sub_packers,"while (i >= 0 && rec.pairs[i].table !== part.table) i--;",""],
    [sub_packers,"if (job.pairs[i].verifiedAt === undefined) job.pairs[i].verifiedAt = this.simTime;",""],
    [sub_packers,"const left = share >= 1 ? 0 :","const left ="],
    [sub_packers,"rec.pairs.push(...job.pairs);","void 0;"],
    [sub_outbound,"!standing.some((c) => c && c.slot === i)","true"],
    [sub_outbound," && !taken.some((c) => c && c.cartons.length < CARTONS_PER_PALLET)",""],
    ["session/packingView","{x:from.x, z:dock.z},",""],
  ],
  // Movement liveness sweep (quick): forklift traffic rules. Each removal must show up as a stall (G1b/G1f),
  // an unlocked aisle (L) or a forklift overlap (V). (Wait registration and rule F are killed by test_movement.)
  test_liveness: [
    [grid,"if (other !== id && shapesConflict(shape, hold)) return","if (false) return"],
    [sub_forklifts,"if (body.has(aid) || (ahead && ahead.has(aid))) continue;","if (ahead && ahead.has(aid)) continue;"],
  ],
  // Route-candidate generator and shared propagation engine (dispatch-planning study).
  test_route_candidates: [
    [route,"if (seen.has(key)) {","if (false) {"],
    ["sim/planning/propagate","const w = waitAt ? Number(waitAt(visit)) || 0 : 0;","const w = 0;"],
  ],
  // Non-learned waiting-time predictors (dispatch-planning study): M2 must apply the aisle entry rule,
  // M1 must use the L2 lag.
  test_predictors: [
    ["sim/planning/predictors","if (!conflicts(v, u)) continue;","if (false) continue;"],
    ["sim/planning/predictors",'const lag = scans ? peerLag(peer, obs.walkSpeed, params) : 0;',"const lag = 0;"],
  ],
  // Dispatch policy hook: freezePlan must stop re-sequencing; a policy must never be handed a live route.
  test_dispatch_policy: [
    [sub_picking,"!this.dispatchFlags().freezePlan && ",""],
    [sub_dispatch,"picker: Object.freeze({ id: p.id, index: p.index }),","picker: Object.freeze({ id: p.id, index: p.index, waypoints: p.waypoints }),"],
  ],
  // Observation levels: L1 must not carry the WMS scan records or trip ends; shuffled must never score the
  // true peer plans.
  test_observation_leak: [
    ["sim/planning/observe","if (info.scans) peer.scans =","peer.scans ="],
    ["sim/planning/studyArms","waitObs = s.swapped;","waitObs = observation;"],
  ],
  // Study-1 constructed cases: random-tie must never issue a strictly longer candidate.
  test_study_cases: [
    ["sim/planning/studyArms","if (c.totalDistance <= minDist + DIST_TIE_M) shortest.push(i);","shortest.push(i);"],
  ],
  // Study-1 provenance: a manifest that stops binding the arm's coefficients must let a record produced with
  // other coefficients through, which the test refuses.
  test_study_provenance: [
    ["scripts/research/provenance.js","coefficients: co.tuning, inputs: co.inputs,","coefficients: null, inputs: co.inputs,"],
  ],
  // Study-1 analysis: the panel (primary) bootstrap must keep every block; resampling blocks instead turns it
  // into the two-stage bootstrap, which the panel coverage check rejects.
  test_study_analysis: [
    ["scripts/research/analysis.js","const g = fixedBlocks ? groups[j] : groups[Math.floor(r() * G)];","const g = groups[Math.floor(r() * G)];"],
  ],
  // Study-1 fork oracle: the replay check must reject a tampered replay (a path under scripts/ is taken as is).
  "research/fork_oracle": [
    ["scripts/research/fork_oracle.js","return replayFp === originalFp;","return true;"],
  ],
  // Fork oracle validation (quick: digest, shared inputs, whitelist, label logger): sharing only the roots of the
  // immutable inputs copies a stop's loc in the clone, breaking identity with sim.locs (check 2).
  test_fork_oracle: [
    ["scripts/research/sim_clone.js","for (const f of INPUT_FIELDS) visit(sim[f]);","for (const f of INPUT_FIELDS) out.add(sim[f]);"],
  ],
  // Sim clone self-check: a clone must not share sim.planning, whose classify closes over the original's grid and
  // writes its aisle-id memo there (found on the two-body merge: the fork oracle's replay check failed).
  "research/sim_clone": [
    ["scripts/research/sim_clone.js","if (r.copy.planning && typeof","if (false && r.copy.planning && typeof"],
  ],
  // RNG streams (stage 2). A converted site put back on the one shared stream must move an unrelated
  // consumer's sequence; a pick-time draw that loses its task key must stop matching across runs.
  test_rng_isolation: [
    [sub_picking,"this.streams.get(\"pick.damage\", p.id)()","this.rng()"],
  ],
  test_rng_event_keys: [
    [sub_picking,"samplePickComponents(this.streams.event(\"pick.time\", p.id, stop.taskKey),","samplePickComponents(this.streams.get(\"pick.time\", p.id),"],
  ],
  // Picking continues during inbound: restoring the old early return in stepDispatch (an urgent face-only
  // receipt docked or in Staging pauses all dispatch) must leave pickers idle during inbound.
  test_inbound_concurrent: [
    [sub_dispatch,"const limit = this.stepping ? 1 : this.pickerCount;","if ((this.inboundTruck.state !== \"away\" && this.inboundTruck.urgentFace) || this.stagingPallets.some((p) => p.isFaceOnly && p.status !== \"done\")) return; const limit = this.stepping ? 1 : this.pickerCount;"],
  ],
  // Two-stop lift: a truck sent to a bay over the corridor while the other works in the aisle beside it.
  test_rack_lift: [
    [sub_forklifts,"[...this.visitAisles(b[0].source.loc)].every((a) => !busy.has(a)) &&","true &&"],
  ],
  // Coupling mode (step 2.5b-1, option D): a reversal must toggle the mode, and the trolley heading in an aisle
  // must stay the aisle axis (not the body heading), or the audit's coupling gate fails.
  audit_trolley_collisions: [
    [routeStep,"state.tmode = r.to;","void 0;"],
    ["sim/movement/rackClearance","th = side > 0 ? 0 : Math.PI;","th = heading;"],
    // The hinge in corridors: the bar at arm's length, and a bounded turn of the trolley about it.
    ["sim/movement/rackClearance","const TROLLEY_ARM_REACH = 0.46;","const TROLLEY_ARM_REACH = 0.60;"],
    ["sim/movement/rackClearance","if (Math.abs(artic) > TROLLEY_MAX_ARTIC) {","if (false) {"],
  ],
  sim_headless: [
    [sub_kpis,"completedTrips: this.completedTrips","completedTrips: 0"],
    [sub_kpis,"const linesPerHourPerPicker = +","const linesPerHourPerPicker = 0 * +"],
  ],
};
// A timed-out run throws (it is never counted as a kill). 300 s leaves room for test_congestion (about 70 s
// alone) when other work shares the CPU; override with MUTATION_TIMEOUT_MS.
const RUN_TIMEOUT_MS = Number(process.env.MUTATION_TIMEOUT_MS) || 300000;
// The observation leak test replays 90 dispatches through 15 arms (about 3 min alone): three times the budget.
const suiteTimeout = { test_observation_leak: 3 * RUN_TIMEOUT_MS };
// Each suite runs in the form the fast gate (verify.sh without --full) runs it, so a kill here is a kill by the fast
// gate. Suites that fork workers get one worker: the runner's own jobs are the parallelism.
const suiteArgs = { test_unit_conservation: ["--quick"], test_liveness: ["--quick", "--jobs=1"], "research/fork_oracle": ["--selftest"], test_fork_oracle: ["--quick"],
  test_observation_leak: ["--quick"], test_dispatch_policy: ["--jobs=1"], audit_trolley_collisions: ["--gate", "--hours", "0.5", "--jobs", "1"] };
// Jobs run in parallel, each in its own copy of src, data, scripts and research (about 6 MB): --jobs=N, default half the
// cores, at most 8. A suite's control run and its mutants are independent jobs; results print in suite order.
const os = require("node:os");
const { spawn } = require("node:child_process");
const jobsArg = process.argv.find((a) => a.startsWith("--jobs="));
const JOBS = Math.max(1, jobsArg ? Number(jobsArg.slice(7)) : Math.min(8, Math.floor(os.cpus().length / 2)));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "warehouse-"));
// --kill-with=<script> [--kill-args=a,b,...]: run the selected suites' mutants against that script (a path under
// scripts/ without .js) instead of their own suite, to see whether another or a shrunk test kills them
// (docs/testing.md). Its control run is the script itself; --suite= takes a comma-separated list.
const argOf = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const KILL_WITH = argOf("kill-with");
const KILL_ARGS = argOf("kill-args") !== null ? argOf("kill-args").split(",").filter(Boolean) : null;
function runAsync(dir, name) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const script = KILL_WITH || name;
    const args = KILL_WITH ? (KILL_ARGS || suiteArgs[KILL_WITH] || []) : (suiteArgs[name] || []);
    const c = spawn(process.execPath, ["scripts/" + script + ".js", ...args], { cwd: dir, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "", timedOut = false;
    c.stderr.on("data", (d) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; c.kill(); }, suiteTimeout[script] || RUN_TIMEOUT_MS);
    c.on("error", (error) => { clearTimeout(timer); resolve({ error }); });
    c.on("close", (status, signal) => { clearTimeout(timer); resolve({ status, signal: timedOut ? "ETIMEDOUT" : signal, stderr, sec: (Date.now() - t0) / 1000 }); });
  });
}
// Every mutant target is checked against the repository before any job runs: the file must exist and contain the
// string exactly once (or at least once for a row marked first-match). A target that fails is an ERROR for the
// whole run (exit 1), never a kill. --dry-run stops after this check (used to repoint targets after code moves).
function targetPath(base, file) { return path.join(base, file.startsWith("scripts/") ? file : "src/core/" + file + ".js"); }
function targetErrors(rows) {
  const out = [];
  for (const { name, id, row: [file, from, to, first] } of rows) {
    const p = targetPath(root, file);
    const text = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
    const n = text === null ? 0 : text.split(from).length - 1;
    if (text === null) out.push(`${name} #${id}: file not found: ${path.relative(root, p)}`);
    else if (from === to) out.push(`${name} #${id}: replacement equals the target in ${file}`);
    else if (n === 0) out.push(`${name} #${id}: target not found in ${file}: ${from}`);
    else if (n > 1 && !first) out.push(`${name} #${id}: target found ${n} times in ${file} (must be unique): ${from}`);
  }
  return out;
}
function verdict(name, id, r) {
  if (r.error || r.signal || (r.status && (!id || /SyntaxError|MODULE_NOT_FOUND/.test(r.stderr))))
    throw r.error || Error(name + " " + id + ": " + (r.signal || r.stderr));
  console.log(name, id, r.status ? "KILLED" : id ? "SURVIVED" : "CONTROL PASS", r.stderr.split(/\r?\n/).find(x=>/^\w*Error.*:/.test(x)) || "");
  return Number(Boolean(r.status));
}
(async () => {
  let failed = null;
  try {
    const jobs = [];
    for (const [name, rows] of Object.entries(suites)) {
      if (process.argv.includes("--before") && name === "test_movement") continue;
      if (process.argv.includes("--movement") && name !== "test_movement") continue;
      const only = argOf("suite");
      if (only && !only.split(",").includes(name)) continue;
      if (!KILL_WITH) jobs.push({ name, id: 0 });
      rows.forEach((row, i) => jobs.push({ name, id: i + 1, row }));
    }
    if (KILL_WITH) jobs.unshift({ name: "control", id: 0 });
    const errs = targetErrors(jobs.filter((j) => j.row));
    if (errs.length) {
      for (const e of errs) console.log("ERROR mutation target: " + e);
      throw Error(errs.length + " mutation target(s) not found or not unique (ERROR, not counted as killed)");
    }
    if (process.argv.includes("--dry-run")) { console.log(`dry run: ${jobs.filter((j) => j.row).length} mutation targets found (each exactly once, or at least once for a first-match row)`); return; }
    const dirs = [];
    for (let k = 0; k < Math.min(JOBS, jobs.length); k++) {
      const dir = path.join(tmpRoot, "w" + k);
      // research/ holds the study's tracked inputs (tuning, static table; about 0.2 MB without out/), read by
      // the study tests.
      for (const d of ["src","data","scripts","research"])
        fs.cpSync(path.join(root,d),path.join(dir,d),{recursive:true,filter:p=>path.basename(p)!=="out"});
      if (process.argv.includes("--before")) for (const name of new Set(jobs.map((j) => j.name)))
        fs.writeFileSync(path.join(dir,"scripts/"+name+".js"),execFileSync("git",["show",base+":scripts/"+name+".js"],{cwd:root}));
      dirs.push(dir);
    }
    let next = 0;
    await Promise.all(dirs.map(async (dir) => {
      while (next < jobs.length && !failed) {
        const job = jobs[next++];
        if (!job.row) { job.result = await runAsync(dir, job.name); continue; }
        const [file,from,to,first] = job.row;
        const p=targetPath(dir,file);
        const original=fs.readFileSync(p,"utf8");
        if (!original.includes(from) || from===to || (!first && original.split(from).length!==2)) {
          failed = Error("Check mutation target "+from); return;
        }
        fs.writeFileSync(p,original.replace(from,to));
        try { job.result = await runAsync(dir, job.name); } finally { fs.writeFileSync(p,original); }
      }
    }));
    if (failed) throw failed;
    let alive = 0;
    if (KILL_WITH) verdict(`control ${KILL_WITH}`, 0, jobs[0].result);
    for (const name of new Set(jobs.map((j) => j.name))) {
      if (KILL_WITH && name === "control") continue;
      const mine = jobs.filter((j) => j.name === name);
      const killed = mine.reduce((n, j) => n + (j.id ? verdict(name, j.id, j.result) : (verdict(name, 0, j.result), 0)), 0);
      const sec = mine.reduce((n, j) => n + (j.result.sec || 0), 0);
      const nm = mine.filter((j) => j.id).length;
      alive += nm - killed;
      console.log(name, killed + "/" + nm, KILL_WITH ? `(run against ${KILL_WITH} ${(KILL_ARGS || suiteArgs[KILL_WITH] || []).join(" ")})` : `(${sec.toFixed(0)} s of job time, control ${(mine[0].result.sec || 0).toFixed(0)} s)`);
    }
    // A survivor fails the run; with --kill-with survivors are the answer to the question asked.
    if (alive && !KILL_WITH) throw Error(alive + " mutant(s) SURVIVED");
  } finally { fs.rmSync(tmpRoot,{recursive:true,force:true}); }
})().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
