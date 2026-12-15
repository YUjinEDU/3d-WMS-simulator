// Shared by WarehouseSim.js and its subsystem files (roadmap step 5.5): module constants used in more than one
// of them, and the helper that attaches a subsystem's methods to the WarehouseSim prototype.
const WALK_SPEED = 1.15; // DC research (B): 1.0-1.4 m/s with trolley
const BREAK_SECONDS = 900; // one rest break; how often it recurs follows legalBreakPer4h

// Copies the methods of each class in `sources` onto `Target.prototype` with their property descriptors, as if
// they were written in Target's class body: non-enumerable, accessors kept as accessors, strict mode (class code).
// A name defined twice is an error, so a method cannot be silently shadowed by another file.
function attachMethods(Target, sources) {
  for (const Source of sources) {
    const ds = Object.getOwnPropertyDescriptors(Source.prototype);
    delete ds.constructor;
    for (const k of Reflect.ownKeys(ds)) {
      if (Object.prototype.hasOwnProperty.call(Target.prototype, k)) throw new Error(`attachMethods: ${Target.name}.${String(k)} is defined twice (${Source.name})`);
      Object.defineProperty(Target.prototype, k, ds[k]);
    }
  }
}

module.exports = { WALK_SPEED, BREAK_SECONDS, attachMethods };
