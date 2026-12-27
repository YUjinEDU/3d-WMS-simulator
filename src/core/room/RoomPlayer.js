// The clock of a room's day (docs/design/room-in-3d.md): Replay.js's part that a room needs and nothing of the hall. The sim is built from the
// payload (roomSim.js), a Recording plays the day's file to tick 0 (its arrivals as commands) and then advances by the frame's seconds times
// the speed, in pieces of at most one tick, issuing each arrival before its tick and stopping at the try's last tick (Recording.stopAt), so it
// ends where the try ended whatever the frames were (scripts/test_room_day.js plays it so in Node). Pure: no three.js, no DOM.
"use strict";
const { Recording, playTo } = require("../session/recording");
const { endOf } = require("../session/yourDay");
const { roomSim } = require("./roomSim");

const LONGEST_FRAME = 0.25; // s of real time a frame may bring (a tab that slept does not jump an hour)

class RoomPlayer {
  /** seen: readDay's ok result with a room floor. onEnd(end): once, at the try's last tick, with endOf(sim, seen). */
  constructor(seen, { speed = 20, onEnd = null, onStart = null } = {}) {
    this.seen = seen;
    this.speed = speed;
    this.paused = false;
    this.onEnd = onEnd;
    this.onStart = onStart;
    this.end = null;
    this.start();
  }

  /** The day from its first minute, on a new sim (a held day is never reset in place: recording.js). */
  start() {
    const seen = this.seen;
    this.sim = roomSim(seen.initial, seen.day, seen.floor);
    this.recording = new Recording(this.sim, seen.initial.strategy);
    this.recording.commands = playTo(this.sim, seen.file, 0).commands;
    this.recording.stopAt = seen.file.endTick;
    this.end = null;
    if (this.onStart) this.onStart(this.sim);
  }

  get ended() { return this.end !== null; }
  get endTick() { return this.seen.file.endTick; }

  /** One frame of `seconds` real time. Returns the ticks played. */
  frame(seconds) {
    if (this.paused || this.ended) return 0;
    return this.advance(Math.min(LONGEST_FRAME, Math.max(0, seconds)) * this.speed);
  }

  /** `simSeconds` of the day at once (the checks jump with it; a frame calls it with its own seconds). */
  advance(simSeconds) {
    if (this.ended) return 0;
    const ticks = this.recording.advance(this.sim, simSeconds, false);
    if (this.sim.tickCount >= this.endTick) {
      this.end = endOf(this.sim, this.seen);
      if (this.onEnd) this.onEnd(this.end);
    }
    return ticks;
  }

  /** Minutes after minute 0, now. */
  get minute() { return this.sim.simTime / 60; }
}

module.exports = { RoomPlayer };
