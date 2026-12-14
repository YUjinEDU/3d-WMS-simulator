// Append-only event stream, device command audit log, and typed actor/supervisor message bus.
// Pure JS (shared by browser HUD and headless Node runs).

class MessageBus {
  constructor({ maxHistory = 300 } = {}) {
    this.maxHistory = maxHistory;
    this.reset();
  }

  reset() {
    this.seq = 0;
    this.msgSeq = 0;
    this.events = [];          // ring buffer for UI inspection
    this.messages = [];        // typed messages between actors & supervisor
    this.pendingMessages = new Map(); // msgId -> message awaiting ack
    this.commands = [];        // recent Information-layer device commands
    this.counters = {
      eventsTotal: 0,
      commandsTotal: 0,
      commandErrors: 0,
      messagesSent: 0,
      messagesAcked: 0,
      supervisorInterventions: 0,
    };
  }

  // Record a domain/state event (physical or information layer).
  logEvent({ simTime = 0, type, layer = "info", entityType = "", entityId = "", actorId = "", deviceId = "", detail = "" }) {
    const ev = {
      id: ++this.seq,
      simTime: +simTime.toFixed(2),
      type,
      layer,
      entityType,
      entityId: String(entityId || ""),
      actorId: String(actorId || ""),
      deviceId: String(deviceId || ""),
      detail: String(detail || ""),
    };
    this.counters.eventsTotal++;
    this.events.push(ev);
    if (this.events.length > this.maxHistory) this.events.shift();
    return ev;
  }

  // Record a device command in the Information layer audit log (scan, confirm, short, requestHelp, ack, etc.).
  logCommand({ simTime = 0, actorId, role, deviceId, channel, command, payload = null, ok = true, error = "" }) {
    const rec = {
      id: ++this.seq,
      simTime: +simTime.toFixed(2),
      actorId,
      role,
      deviceId,
      channel,
      command,
      payload,
      ok: Boolean(ok),
      error: error || "",
    };
    this.counters.commandsTotal++;
    if (!ok) this.counters.commandErrors++;
    this.commands.push(rec);
    if (this.commands.length > this.maxHistory) this.commands.shift();
    return rec;
  }

  // Send a typed message between actors or supervisor (e.g., short_at_bin, aisle_blocked, reassign_wave, go_to_charger).
  sendMessage({ simTime = 0, fromActor, toActor, deviceId = "", channel = "voice_radio", type, subject, payload = null, requiresAck = true }) {
    const msg = {
      id: "MSG-" + (++this.msgSeq),
      simTime: +simTime.toFixed(2),
      fromActor,
      toActor,
      deviceId,
      channel,
      type,
      subject,
      payload,
      requiresAck,
      acked: !requiresAck,
      ackedAt: requiresAck ? null : +simTime.toFixed(2),
      ackedBy: null,
    };
    this.counters.messagesSent++;
    this.messages.push(msg);
    if (this.messages.length > this.maxHistory) this.messages.shift();
    if (requiresAck) this.pendingMessages.set(msg.id, msg);
    this.logEvent({
      simTime,
      type: "message." + type,
      layer: "comm",
      entityType: "message",
      entityId: msg.id,
      actorId: fromActor,
      deviceId,
      detail: `${fromActor} -> ${toActor} [${channel}]: ${subject}`,
    });
    return msg;
  }

  ackMessage(msgId, actorId, simTime = 0) {
    const msg = this.pendingMessages.get(msgId);
    if (!msg) return null;
    msg.acked = true;
    msg.ackedAt = +simTime.toFixed(2);
    msg.ackedBy = actorId;
    this.pendingMessages.delete(msgId);
    this.counters.messagesAcked++;
    this.logCommand({
      simTime,
      actorId,
      role: actorId.startsWith("SUP") ? "supervisor" : "operator",
      deviceId: msg.deviceId || "SUP-PC",
      channel: msg.channel,
      command: "ack",
      payload: { msgId },
      ok: true,
    });
    return msg;
  }

  recordSupervisorIntervention(simTime, actorId, action, detail) {
    this.counters.supervisorInterventions++;
    return this.logEvent({
      simTime,
      type: "supervisor." + action,
      layer: "info",
      entityType: "supervisor",
      entityId: actorId,
      actorId,
      deviceId: "SUP-PC-1",
      detail,
    });
  }

  recentEvents(limit = 20) {
    return this.events.slice(-limit);
  }

  recentMessages(limit = 12) {
    return this.messages.slice(-limit);
  }
}

module.exports = { MessageBus };
