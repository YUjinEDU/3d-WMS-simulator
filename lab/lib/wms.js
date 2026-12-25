"use strict";
// P26: another WMS drives the simulated floor. It sends orders and decisions as messages and reads what a WMS would
// know: confirmations, order states, recorded stock. True stock, positions, hidden errors and random numbers never leave.
const { World } = require("./engine");
const { freeze, TRIAL_SCHEMA, sha } = require("./spec");
const { check } = require("./schema");
const { live, settings } = require("../../src/core/session/scenario");

const PROTOCOL = "warehouse-lab-wms/1";
const id = (description) => ({ type: "string", pattern: "^[\\w.:-]{1,60}$", description });
const obj = (properties, required = []) => ({ type: "object", additionalProperties: false, required, properties });
const EXTERNAL_RULES = ["batchRule", "assignRule", "refillRule", "packRule", "countRule", "facePolicy"];
const CONFIG = obj(Object.fromEntries(["strategy", "pickers", "packers", "forklifts", "rules", "parameters", "policy", "layout", "seed", "stockSeed"].map((k) => [k, TRIAL_SCHEMA.properties[k]])));
const COMMANDS = {
  "order.create": { about: "Register an order. Nothing happens on the floor until it is released.", data: obj({ orderId: id("Your order number"), lines: { type: "array", minItems: 1, maxItems: 200, items: obj({ sku: { type: "string", maxLength: 60 }, qty: { type: "integer", minimum: 1, maximum: 100 } }, ["sku", "qty"]) } }, ["orderId", "lines"]) },
  "order.cancel": { about: "Withdraw an order that is not released yet.", data: obj({ orderId: id("Order") }, ["orderId"]) },
  "order.get": { about: "What the WMS knows about one order.", data: obj({ orderId: id("Order") }, ["orderId"]) },
  "wave.release": { about: "Send orders to the floor as one wave.", data: obj({ waveId: id("Your wave number"), orderIds: { type: "array", minItems: 1, maxItems: 200, items: { type: "string" } } }, ["waveId", "orderIds"]) },
  "staffing.set": { about: "Change how many people work from now on.", data: obj({ pickers: TRIAL_SCHEMA.properties.pickers, packers: TRIAL_SCHEMA.properties.packers }) },
  "rule.set": { about: `Change a work rule: ${EXTERNAL_RULES.join(", ")}.`, data: obj({ rule: { enum: EXTERNAL_RULES }, value: { type: "string" } }, ["rule", "value"]) },
  "stock.get": { about: "Recorded stock of a SKU per location. It can be wrong, as in a real WMS.", data: obj({ sku: { type: "string", maxLength: 60 } }, ["sku"]) },
  "time.advance": { about: "Let the floor work for some seconds; answers with the events that happened.", data: obj({ seconds: { type: "number", minimum: 0.25, maximum: 7200 } }, ["seconds"]) },
  "events.get": { about: "Events after a number, up to limit.", data: obj({ after: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 1000 } }) },
};
// Bus events a WMS itself records, and the fields it may see. Their free text is left out: some of it quotes true stock.
const EVENTS = { "task.created": "pick_batch", "task.completed": "pick_batch", "pick.confirmed": "pick_task", "pick.short": "pick_task", "backorder.created": "order", "backorder.released": "order", "pack.confirmed": "order", "ship.confirmed": "order", "receipt.completed": "receipt", "putaway.completed": "receipt" };
const MAX_HOURS = 24;
class Refusal extends Error { constructor(code, message) { super(message); this.code = code; } }

class WmsSession {
  constructor(config = {}, baseDir) {
    check(CONFIG, config, "config");
    const { job, inputs } = freeze(config, baseDir);
    this.inputs = inputs;
    this.world = new World({ ...job, orders: { source: "external" }, release: { mode: "manual" }, stopWhenDone: false }, inputs);
    this.start = this.world.totals();
    this.orders = new Map();   // orderId -> { lines, waveId | null }
    this.waves = new Set();
    this.answers = new Map();  // message id -> { hash, answer }
    this.events = [];
    this.busSeq = this.world.sim.bus.seq;
  }
  get time() { return this.world.sim.simTime; }

  /** One message { id, type, data } -> one answer { id, ok, time, data | error }. Never throws for a bad message. */
  handle(message) {
    const at = message && typeof message === "object" && typeof message.id === "string" ? message.id : null, reply = (rest) => ({ protocol: PROTOCOL, id: at, time: this.time, ...rest });
    const hash = sha(JSON.stringify(message) ?? "");
    try {
      if (!at || at.length > 80) throw new Refusal("BAD_MESSAGE", 'a message needs a short text id, a type and data: {"id":"1","type":"time.advance","data":{"seconds":60}}');
      const before = this.answers.get(at);
      if (before) { if (before.hash === hash) return before.answer; throw new Refusal("ID_REUSED", `message id ${at} was already used for something else`); }
      if (!Object.hasOwn(COMMANDS, message.type)) throw new Refusal("UNKNOWN_TYPE", `type must be one of ${Object.keys(COMMANDS).join(", ")}`);
      for (const k of Object.keys(message)) if (!["id", "type", "data"].includes(k)) throw new Refusal("BAD_MESSAGE", `unknown field ${k}`);
      try { check(COMMANDS[message.type].data, message.data ?? {}, "data"); } catch (e) { throw new Refusal("INVALID", e.message); }
      const answer = reply({ ok: true, data: this[message.type](message.data ?? {}) });
      this.answers.set(at, { hash, answer }); // sent again after a lost answer: same answer, no second effect
      return answer;
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      return reply({ ok: false, error: { code: e.code, message: e.message } });
    }
  }

  "order.create"({ orderId, lines }) {
    if (this.orders.has(orderId)) throw new Refusal("DUPLICATE", `order ${orderId} exists`);
    const unknown = lines.filter((l) => !this.world.warehouse.all.has(l.sku)).map((l) => l.sku);
    if (unknown.length) throw new Refusal("UNKNOWN_SKU", `not in this warehouse: ${unknown.slice(0, 5).join(", ")}`);
    this.orders.set(orderId, { lines: lines.flatMap((l) => Array(l.qty).fill(l.sku)), waveId: null });
    return { orderId, state: "REGISTERED" };
  }
  known(orderId) { const o = this.orders.get(orderId); if (!o) throw new Refusal("NOT_FOUND", `no order ${orderId}`); return o; }
  "order.cancel"({ orderId }) {
    if (this.known(orderId).waveId) throw new Refusal("ALREADY_RELEASED", `order ${orderId} is on the floor`);
    this.orders.delete(orderId);
    return { orderId, state: "CANCELLED" };
  }
  "order.get"({ orderId }) {
    const o = this.known(orderId), so = this.world.sim.wms.salesOrders.get(orderId);
    if (!so) return { orderId, state: "REGISTERED", ordered: o.lines.length };
    return { orderId, state: so.status, waveId: so.waveId, ordered: o.lines.length, picked: so.pickedQty, short: so.shortQty, packed: so.packedQty, releasedAt: so.releasedAt, pickedAt: so.pickedAt, packedAt: so.packedAt, shippedAt: so.shippedAt };
  }
  "wave.release"({ waveId, orderIds }) {
    if (this.waves.has(waveId)) throw new Refusal("DUPLICATE", `wave ${waveId} exists`);
    if (new Set(orderIds).size !== orderIds.length) throw new Refusal("INVALID", "an order is listed twice");
    const orders = orderIds.map((o) => { const known = this.known(o); if (known.waveId) throw new Refusal("ALREADY_RELEASED", `order ${o} is in wave ${known.waveId}`); return { id: o, lines: known.lines }; });
    this.waves.add(waveId);
    for (const o of orderIds) this.orders.get(o).waveId = waveId;
    this.world.issue({ type: "externalWave", value: { waveId, orders } });
    this.collect();
    return { waveId, orders: orders.length, lines: orders.reduce((n, o) => n + o.lines.length, 0) };
  }
  "staffing.set"(data) {
    for (const type of ["pickers", "packers"]) if (data[type] !== undefined) this.world.issue({ type, value: data[type] });
    return { pickers: this.world.sim.pickerCount, packers: this.world.sim.packStationCount };
  }
  "rule.set"({ rule, value }) {
    try { live[rule](value); } catch { throw new Refusal("INVALID", `${rule} has no choice "${value}"; see the describe tool`); }
    this.world.issue({ type: "settings", value: settings({ [rule]: value }) });
    return { rule, value };
  }
  "stock.get"({ sku }) {
    const { wms, trueInventory, reserved } = this.world.sim, group = trueInventory.sku.get(sku);
    if (!group) throw new Refusal("UNKNOWN_SKU", `not in this warehouse: ${sku}`);
    const places = new Map(); // a location holds several boxes of one SKU; a WMS keeps one record for them
    for (const [kind, cells] of [["pick", group.face], ["reserve", group.reserve]]) for (const c of cells) {
      if (!places.has(c.loc.id)) places.set(c.loc.id, { location: c.loc.id, kind, recorded: 0, assigned: 0 });
      const at = places.get(c.loc.id);
      at.recorded += wms.getSystemQty(c);
      at.assigned += reserved.get(c) || 0;
    }
    return { sku, places: [...places.values()] };
  }
  "time.advance"({ seconds }) {
    const ticks = Math.round(seconds * 4), { sim } = this.world, after = this.events.length;
    if ((sim.tickCount + ticks) / 14400 > MAX_HOURS) throw new Refusal("TOO_LONG", `a session covers at most ${MAX_HOURS} h`);
    for (let i = 0; i < ticks; i++) { this.world.step(); this.collect(); }
    const events = this.events.slice(after, after + 1000);
    return { time: this.time, events, more: this.events.length - after - events.length };
  }
  "events.get"({ after = 0, limit = 200 }) { const events = this.events.slice(after, after + limit); return { events, last: this.events.length }; }

  // The engine keeps only its latest 350 events, so they are taken after every tick.
  collect() {
    const { bus, wms } = this.world.sim, fresh = [];
    for (let i = bus.events.length - 1; i >= 0 && bus.events[i].id > this.busSeq; i--) if (Object.hasOwn(EVENTS, bus.events[i].type)) fresh.unshift(bus.events[i]);
    this.busSeq = bus.seq;
    for (const e of fresh) {
      const kind = EVENTS[e.type], task = kind === "pick_task" ? wms.pickTasks.get(e.entityId) : null, batch = kind === "pick_batch" ? wms.pickBatches.get(e.entityId) : null;
      this.events.push({ n: this.events.length + 1, time: e.simTime, type: e.type, worker: batch ? batch.actorId : e.actorId, ref: e.entityId, ...(task && { orderId: task.soId, sku: task.skuKey, location: task.locId }), ...(batch && { waveId: batch.waveId, orderIds: batch.orderIds.slice() }), ...(kind === "order" && { orderId: e.entityId.replace(/-BO$/, "") }) });
    }
  }
  /** The session as an ordinary trial: its messages become commands, so it can be saved, replayed and branched. */
  trial() {
    const { world } = this;
    return { inputs: this.inputs, job: { ...world.job, commands: world.recording.commands.slice(), endTick: world.sim.tickCount } };
  }
}
const describeProtocol = () => ({ protocol: PROTOCOL, message: { id: "your own, unique", type: "one of commands", data: {} }, commands: Object.fromEntries(Object.entries(COMMANDS).map(([k, c]) => [k, { about: c.about, data: c.data }])), events: Object.keys(EVENTS), config: CONFIG,
  notSent: ["true stock", "worker positions and routes", "unrecorded moves, wrong picks before packing finds them, damage", "random numbers"] });
module.exports = { WmsSession, describeProtocol, CONFIG, PROTOCOL };
