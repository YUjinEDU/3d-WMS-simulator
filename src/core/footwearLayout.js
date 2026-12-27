"use strict";
// The footwear depots as the page and the engine read them: the one place that turns the dataset files into the
// layout object (`info` = one entry per rack location, `meta` = building plan, product list, pick counts).
//
// Used by the browser (loadFootwearLayout, files fetched with relative addresses), by mock-server.js (GET
// /api/GetLayout) and by the tests, so there is one reshaping and no second copy to drift. No DOM, no three.js.
// scripts/test_footwear_layout.js holds the SHA-256 of what the server sent before this module existed.

const PREFIX = "FOOTWEAR-";
// Order of the depot list; checked against data/footwear.json by the test.
const STRATEGIES = ["RANDOM", "CLASS-BASED", "DEDICATED", "HYBRID"];

// Files in dist/ (all relative to the page). footwear.json is the whole dataset file: the comparison worker and the
// tools read it. The page needs only the base file and the file of the strategy it opens (the four strategies are
// 1.7 of the 1.9 MB), written by webpack.config.js from splitFootwear().
const FILES = {
  base: "footwear-base.json",
  cad: "cad_layout.json",
  waves: "waves.json",
  // the first day of waves.json only (firstDay): what the welcome plays, 21 kB where the whole file is 2.4 MB (docs/design/static-site.md, "First sight of the 3D page")
  wavesFirst: "waves-first.json",
  strategy: (name) => `footwear-${name}.json`,
  // read by src/core/session/comparison.worker.js as name + ".json"
  worker: ["footwear", "cad_layout", "waves"],
};

const depotIds = () => STRATEGIES.map((s) => PREFIX + s);

// "FOOTWEAR-HYBRID" -> "HYBRID"; null for any other id
const strategyOf = (depotId) =>
  typeof depotId === "string" && depotId.startsWith(PREFIX) && STRATEGIES.includes(depotId.slice(PREFIX.length))
    ? depotId.slice(PREFIX.length)
    : null;

// footwear: the parsed footwear.json (its `strategies` need hold only the strategy asked for); cad: parsed
// cad_layout.json or null. Returns what GET /api/GetLayout answered for a footwear depot.
function footwearLayout(footwear, cad, depotId) {
  const name = strategyOf(depotId);
  const strategy = name && footwear.strategies[name];
  if (!strategy) throw new Error(`${depotId} is not a footwear depot of this dataset.`);
  return {
    layoutType: "footwear",
    DepoDoluluk: null, // the dataset has no stock quantities, so no fill rate
    meta: {
      // Random_Storage.csv has no class column; convert_footwear.py derives it from Product.csv
      classNote: depotId === PREFIX + "RANDOM"
        ? "Class is derived (majority ABC of the products stored), not a dataset field."
        : null,
      source: footwear.source,
      pickLines: footwear.report.pickLines,
      unmappedLines: footwear.report.pickLines - footwear.locations.reduce((sum, loc) => sum + loc.picks, 0),
      unmappedIds: footwear.report.strategyIdsWithoutCoordinates[name],
      depth: footwear.depth,
      supportPoints: footwear.supportPoints,
      cad, // building plan + rack calibration from the dataset CAD (scripts/extract_cad.py)
      maxPicks: Math.max(...footwear.locations.map((l) => l.picks)),
      refs: footwear.refs, // cells reference products by index into this list
    },
    info: footwear.locations.map((l) => {
      const s = strategy[l.id] || { code: "?", cells: [] };
      // cells: the 18 "Reference;Size" columns of the storage file, as [refIndex, size]
      return { ...l, code: s.code, skus: s.cells.length, cells: s.cells };
    }),
  };
}

// Build time: footwear.json -> { base, strategies: { NAME: {...} } }, the files the page fetches.
function splitFootwear(footwear) {
  const { strategies, ...base } = footwear;
  return { base, strategies };
}

// Build time: waves.json -> the same file with the waves of its first day only (the sim plays the waves in order; skus, demand and the rest are whole).
// The welcome plays that day and stops where the day ends; a warehouse opened by name has the whole file.
function firstDay(all) {
  const day = String(((all.waves || [])[0] || [])[1] || "").slice(0, 10), waves = [];
  for (const wave of all.waves || []) { if (String(wave[1]).slice(0, 10) !== day) break; waves.push(wave); }
  return { ...all, waves };
}

// What a page holds after fetching the base file and one strategy file: footwearLayout() reads nothing else.
const joinFootwear = (base, name, strategy) => ({ ...base, strategies: { [name]: strategy } });

// getJson(fileName) -> parsed JSON (the browser's relative fetch, or a test's). Every call parses its own copy, so
// nothing the scene does to the layout can reach the next load.
// The engine used to receive the layout as JSON text from /api, which writes a "-0" of a file as 0 (cad_layout.json has
// four, copied as it is); writing the parsed files out and reading them again gives it exactly that.
const asSent = (value) => JSON.parse(JSON.stringify(value));
async function loadFootwearLayout(depotId, getJson) {
  const name = strategyOf(depotId);
  if (!name) throw new Error(`${depotId} is not a footwear depot.`);
  const [base, strategy, cad] = (await Promise.all([getJson(FILES.base), getJson(FILES.strategy(name)), getJson(FILES.cad)])).map(asSent);
  return footwearLayout(joinFootwear(base, name, strategy), cad, depotId);
}

module.exports = { PREFIX, STRATEGIES, FILES, depotIds, strategyOf, footwearLayout, splitFootwear, joinFootwear, firstDay, loadFootwearLayout };
