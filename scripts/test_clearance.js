"use strict";
const assert = require("node:assert/strict");
const { buildClearance } = require("../src/core/footwear/followClearance");
const free = buildClearance([{minX:-5,maxX:5,minZ:1,maxZ:2},{minX:-5,maxX:5,minZ:-2,maxZ:-1}]);
assert.equal(free(0,0,3,0), 1); // straight aisle
assert.equal(free(6,0,0,3), 1); // beyond rack end
assert.ok(free(6,0,-3,3) < 1/3); // corner crossing
assert.ok(free(0,0,0,-3) < 1/3);
assert.ok(free(0,0,0,3) > 0.25);
assert.equal(free(0,0,0,0), 1);
console.log("Camera clearance passed");
