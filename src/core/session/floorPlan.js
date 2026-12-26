// @ts-check
"use strict";
const {t} = require("../words");

// The one floor transform: metres (x east, z south) -> pixels. Shared by the panel mini map and the floor plan tab.
function planView({west,east,north,south}, width, height, pad = 15) {
  const scale = Math.min((width-2*pad)/(east-west), (height-2*pad)/(south-north));
  return {scale, x:v=>width/2+(v-(east+west)/2)*scale, z:v=>height/2+(v-(north+south)/2)*scale};
}

// Push badges apart so IDs stay readable where people stand 1.5 m apart. The caller still draws the true position.
function spread(points, gap, width, height) {
  const out = points.map(p=>({x:p.x, y:p.y}));
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) for (let j = i+1; j < out.length; j++) {
      const a = out[i], b = out[j];
      let dx = b.x-a.x, dy = b.y-a.y, d = Math.hypot(dx,dy);
      if (d >= gap-.01) continue;
      if (d < .01) { dx = Math.cos(j); dy = Math.sin(j); d = 1; }
      const push = (gap-Math.hypot(b.x-a.x,b.y-a.y))/2/d;
      a.x -= dx*push; a.y -= dy*push; b.x += dx*push; b.y += dy*push;
      moved = true;
    }
    for (const p of out) { p.x = Math.max(gap/2,Math.min(width-gap/2,p.x)); p.y = Math.max(gap/2,Math.min(height-gap/2,p.y)); }
    if (!moved) break;
  }
  return out;
}

// Aisle id -> the rack letters picked from it, for people who know locations rather than grid ids.
function zoneNames(sim) {
  const letters = new Map();
  for (const l of sim.locs) {
    const id = sim.traffic.aisleIdAt(l.sx, sim.T.z(l.aisleY));
    if (!id) continue;
    if (!letters.has(id)) letters.set(id, new Set());
    letters.get(id).add(l.zone);
  }
  const fixed = {LC:t("zone.west"), CC:t("zone.centre"), RC:t("zone.east"), OPEN:t("zone.open")};
  const name = id => fixed[id] || (letters.has(id) ? t("zone.aisle", { letters: [...letters.get(id)].sort().join("·"), side: id[0] === "L" ? t("zone.side.west") : t("zone.side.east") }) : t("zone.aisle.plain", { id }));
  name.letters = id => letters.has(id) ? [...letters.get(id)].sort().join("·") : null; // the rack letters alone, in any language
  return name;
}

module.exports = {planView, spread, zoneNames};
