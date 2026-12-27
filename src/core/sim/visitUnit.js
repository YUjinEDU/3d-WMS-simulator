"use strict";
// lineRule "visit": seconds for each further unit of one visit (reach, grab, into the tote). Measured on a real pick
// log: a further loose piece 0.88 s at the median (0.84 to 0.95), a whole case 4.3 s; a second log shows about 0 s
// (docs/data/unit-time.md). The setting unitSec (0 to 5 s) replaces it, e.g. for cases or bulky goods.
// A file of its own so that the lab's words can name the number without loading the picking code.
const VISIT_UNIT_SEC = 0.9;

module.exports = { VISIT_UNIT_SEC };
