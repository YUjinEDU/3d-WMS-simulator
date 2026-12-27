// @ts-check
"use strict";
const {t, stored, getLang} = require("../words");
// Where workers waited, by aisle and corridor, over a chosen window. Sums the per-minute record of runLog.js.
const LEVELS = Object.freeze([1, 3, 6, 15]); // minutes waited per hour observed: fixed, so two runs or windows compare
const level = perHour => LEVELS.filter(n=>perHour >= n).length;

// A cause is kept in the run log with the name of the kind of worker in it. That name is stored in Korean whatever language the page is in (the
// way it always was), so a saved record and the state digest do not change; shownName() gives it back in the language of the page.
const kinds = {P:"stored.kind.picker", FL:"stored.kind.forklift", DS:"stored.kind.dockTruck", PK:"stored.kind.packer"};
const names = Object.fromEntries(Object.entries(kinds).map(([code, key]) => [code, stored(key)]));
const shownByName = new Map(Object.entries(kinds).map(([code, key]) => [names[code], key]));
const shownName = name => shownByName.has(name) ? (getLang() === "en" ? t(shownByName.get(name)).toLowerCase() : t(shownByName.get(name))) : name; // in the middle of a sentence
// The same cause with a different worker in it is one cause.
const cause = reason => reason.replace(/\b(P|FL|DS|PK)\d*\b/g, (_,k)=>names[k]);

// minutes: 0 takes everything kept, otherwise the last whole minutes and the running one (as in findings.js).
function congestion(sim, log, minutes = 0) {
  const now = sim.simTime, from = minutes ? Math.floor(now/60)*60-minutes*60 : 0;
  const kept = log.exposure.minutes.filter(b=>b.from >= from), zones = new Map();
  const seconds = Math.min(now-log.startTick/4, now-(kept[0]?.from ?? now));
  const row = zone => {
    if (!zones.has(zone)) zones.set(zone,{zone, seconds:0, picker:0, forklift:0, visits:0, causes:{}});
    return zones.get(zone);
  };
  for (const b of kept) {
    for (const [zone,n] of Object.entries(b.visits)) row(zone).visits += n;
    for (const [zone,w] of Object.entries(b.waits)) {
      const r = row(zone);
      r.picker += w.picker; r.forklift += w.forklift; r.seconds += w.picker+w.forklift;
      for (const [k,s] of Object.entries(w.causes)) r.causes[k] = (r.causes[k] || 0)+s;
    }
  }
  const rows = [...zones.values()].map(r=>{
    const perHour = seconds ? r.seconds/seconds*60 : 0;
    return {...r, perHour, level:level(perHour), causes:Object.entries(r.causes).sort((a,b)=>b[1]-a[1])};
  }).sort((a,b)=>b.seconds-a.seconds || (a.zone < b.zone ? -1 : 1));
  return {from:now-seconds, seconds, total:rows.reduce((n,r)=>n+r.seconds,0), rows, cut:!minutes && log.exposure.dropped > 0};
}

// The longest picker waits spent mostly in this zone, to open the moment itself.
function longest(log, zone, from, n = 3) {
  const main = w => Object.entries(w.zones).sort((a,b)=>b[1]-a[1])[0][0];
  const open = [...log.current.values()].filter(w=>w.id[0] === "P" && w.seconds >= 30);
  return [...log.long,...open].filter(w=>w.start >= from && main(w) === zone).sort((a,b)=>b.seconds-a.seconds).slice(0,n);
}
module.exports = {congestion, longest, cause, shownName, level, LEVELS};
