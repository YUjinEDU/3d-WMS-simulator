// The first picture of the simulator on a screen that is taller than wide (docs/design/static-site.md, First sight): where the camera stands so that one person at work is large in the part
// of the picture the welcome card does not cover. Plain numbers, no three.js (FootwearSimulator.goWelcome puts the camera there, scripts/test_opening_view.js projects the people through
// the same camera). Metres, x east, z south, y up. Plain CommonJS so that the test reads it in Node.
"use strict";

const FOV = 55; // the vertical field of view of the perspective camera (FootwearSimulator.init)
const WIDE = 1; // a canvas at least as wide as high keeps the opening view of the wide screen (a packer large at the right, others behind): through it one of them stands in the free part down to the aspect 1 (scripts/test_opening_view.js)
const HEIGHT = 1.75; // a person, head to feet
const EYE = 1.7; // the camera at the height of a standing person's eyes: the hands at work are below, the racks behind come up to the top of the picture
const CARD = 190; // px from the top of the canvas to the bottom of the card (4 lines of English at 390 px: 175, at 768 px: 183)
// The packer stands at the bench, and turns to the line with the carton 0.76 m south of it (PUT_Z - BENCH_Z of sim/subsystems/line.js), which is to the left in this view: the bench place is
// right of the middle of the picture and the place at the line is left of it, both with the width of a person carrying a carton inside the picture.
const RIGHT = 0.4;
// Where the camera stands, seen from the person: east along the bench row, a little south (the belt runs beside the row, between the benches and the camera). The person is then seen
// from the side with the hands at the bench, the other benches and packers recede to the left, the racks stand behind. Chosen from pictures of seven sides (CI, 2026-12-28): from the
// south-east, where the wide view stands, the packer is seen from the back; from the south, the same.
const SIDE = { x: 0.94, z: 0.34 };

/**
 * The camera of the opening view for a canvas of `width` x `height` px, or null when the canvas is wide enough for the view of the wide screen.
 * @param {{ width: number, height: number, person: { x: number, z: number } }} s   person: where the one who works stands (the packer, 0.7 m south of the bench)
 * @returns {{ position: number[], target: number[] } | null}
 */
function openingView({ width, height, person }) {
  if (!(width > 0 && height > 0) || width / height >= WIDE) return null;
  const aspect = width / height, tan = Math.tan((FOV * Math.PI) / 360);
  const free = Math.min(0.6, CARD / height); // the share of the picture, from the top, that the card covers
  const headAt = free + 0.06 * (1 - free), feetAt = 0.95; // the person fills the rest, down to the bottom edge with a little floor
  const up = Math.atan((1 - 2 * headAt) * tan), down = Math.atan((1 - 2 * feetAt) * tan); // the rays to head and feet above the axis of the lens
  // how far away: the angle between the rays to head and feet is the same on the lens as on the person
  const span = (d) => Math.atan(EYE / d) - Math.atan((EYE - HEIGHT) / d);
  let near = 0.3, far = 40;
  for (let i = 0; i < 60; i++) { const mid = (near + far) / 2; if (span(mid) > up - down) near = mid; else far = mid; }
  const away = (near + far) / 2;
  const pitch = Math.atan((EYE - HEIGHT) / away) + up; // the axis of the lens points this far below the horizon
  const dx = SIDE.x, dz = SIDE.z, len = Math.hypot(dx, dz);
  const camera = { x: person.x + (dx / len) * away, z: person.z + (dz / len) * away };
  // yawed to the left of the person by the angle that puts them RIGHT of the middle across the narrow field of view
  const turn = Math.atan(RIGHT * tan * aspect), vx = -dx / len, vz = -dz / len, rx = -vz, rz = vx; // v: looking at the person, r: to the right of that
  const ax = vx * Math.cos(turn) - rx * Math.sin(turn), az = vz * Math.cos(turn) - rz * Math.sin(turn);
  return { position: [camera.x, EYE, camera.z], target: [camera.x + ax * away, EYE - Math.tan(pitch) * away, camera.z + az * away] };
}

module.exports = { openingView, FOV, WIDE, HEIGHT, EYE, CARD, RIGHT, SIDE };
