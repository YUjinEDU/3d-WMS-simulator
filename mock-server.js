// Mock backend for the 3D warehouse simulator (original Azure API is offline).
// Serves the built frontend (dist/) AND fake API endpoints under /api.
const express = require("express");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const MAP = require("./src/maps/LAYOUT_CORRIDOR_MAP");

const app = express();
const port = Number(process.env.PORT || 3001);

// ---------- deterministic pseudo-random ----------
let seed = 42;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

// ---------- fake master data ----------
const PRODUCTS = {
  Snacks: [1, 2],
  Beverages: [2, 3, 4],
  Cleaning: [3, 4, 5],
  Frozen: [1, 5],
  Stationery: [1, 2, 3],
};
const WEIGHTS = {}; // weight group -> product names
Object.entries(PRODUCTS).forEach(([name, ws]) =>
  ws.forEach((w) => (WEIGHTS[w] = [...(WEIGHTS[w] || []), name]))
);
const productNames = Object.keys(PRODUCTS);

const locId = (corr, order) => `4${corr}${String(order).padStart(3, "0")}K1`;

function buildDepot() {
  const locs = [];
  for (const [corr, c] of Object.entries(MAP)) {
    for (const side of ["left", "right"]) {
      const s = c[side];
      if (!s) continue;
      for (let o = s.range[0]; o <= s.range[1]; o++) {
        const hasStock = rand() < 0.65;
        const product = productNames[randInt(0, productNames.length - 1)];
        const pw = PRODUCTS[product];
        const weightGroup = pw[randInt(0, pw.length - 1)];
        const maxQuan = randInt(20, 100);
        locs.push({
          LocId: locId(corr, o),
          Stok: hasStock ? randInt(1, maxQuan) : 0,
          LocWeight: weightGroup,
          ProWeight: weightGroup,
          MaxQuan: maxQuan,
          InsertedAt: "2024-05-" + String(randInt(1, 28)).padStart(2, "0"),
          ProId: hasStock ? `${product}-${randInt(100, 999)}` : null,
          Category: product,
        });
      }
    }
  }
  return locs;
}

const depots = { "DEPO-1": buildDepot(), "DEPO-2": buildDepot() };

// ---------- real dataset: footwear warehouse (see scripts/convert_footwear.py) ----------
// One depot per storage strategy; the layout and pick counts are shared, the class code per location differs.
let footwear = null;
try {
  footwear = require("./data/footwear.json");
} catch (e) {
  console.log("data/footwear.json not found - run scripts/convert_footwear.py to add the footwear depots");
}
const FOOTWEAR_PREFIX = "FOOTWEAR-";
let footwearCad = null;
try {
  footwearCad = require("./data/cad_layout.json");
} catch (e) {
  console.log("data/cad_layout.json not found - the footwear scene falls back to a schematic shell");
}

const footwearStrategy = (depotId) =>
  footwear && depotId && depotId.startsWith(FOOTWEAR_PREFIX)
    ? footwear.strategies[depotId.slice(FOOTWEAR_PREFIX.length)]
    : null;

function footwearLayout(strategy, depotId) {
  return {
    layoutType: "footwear",
    DepoDoluluk: null, // the dataset has no stock quantities, so no fill rate
    meta: {
      // Random_Storage.csv has no class column; convert_footwear.py derives it from Product.csv
      classNote: depotId === FOOTWEAR_PREFIX + "RANDOM"
        ? "Class is derived (majority ABC of the products stored), not a dataset field."
        : null,
      source: footwear.source,
      pickLines: footwear.report.pickLines,
      unmappedLines: footwear.report.pickLines - footwear.locations.reduce((sum, loc) => sum + loc.picks, 0),
      unmappedIds: footwear.report.strategyIdsWithoutCoordinates[depotId.slice(FOOTWEAR_PREFIX.length)],
      depth: footwear.depth,
      supportPoints: footwear.supportPoints,
      cad: footwearCad, // building plan + rack calibration from the dataset CAD (scripts/extract_cad.py)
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
const fillRate = (locs) => {
  const used = locs.filter((l) => l.Stok > 0).length;
  return (used / locs.length) * 100;
};

// ---------- API ----------
const api = express.Router();
const depotOf = (req) => depots[req.query.Depot_Id] || depots["DEPO-1"];

api.get("/GetDepots", (req, res) => {
  const ids = Object.keys(depots);
  if (footwear) Object.keys(footwear.strategies).forEach((s) => ids.push(FOOTWEAR_PREFIX + s));
  res.json({ info: ids.map((DepoId) => ({ DepoId })) });
});

api.get("/GetLayout", (req, res) => {
  const strategy = footwearStrategy(req.query.Depot_Id);
  if (strategy) return res.json(footwearLayout(strategy, req.query.Depot_Id));
  const locs = depotOf(req);
  res.json({ DepoDoluluk: fillRate(locs), info: locs });
});

api.get("/GetCategories", (req, res) =>
  res.json({ Categories: PRODUCTS, Weigths: WEIGHTS })
);

api.get("/PlacementFilter", (req, res) => {
  const locs = depotOf(req);
  const prods = (req.query.Product_Category || "").split(",").filter(Boolean);
  const weights = (req.query.Product_Weight || "").split(",").filter(Boolean);
  const hit = locs.filter(
    (l) =>
      l.Stok > 0 &&
      (!prods.length || prods.includes(l.Category)) &&
      (!weights.length || weights.includes(String(l.ProWeight)))
  );
  res.json({
    DepoDoluluk: (hit.length / locs.length) * 100,
    Info: hit.map((l) => ({
      Lokasyon: l.LocId,
      "Koli Miktari": l.Stok,
      "Lokasyon Agirlik Grubu": l.LocWeight,
      Kategori: l.Category,
      "Urun Agirlik Grubu": l.ProWeight,
      "Max Quantity": l.MaxQuan,
      Inserted_At: l.InsertedAt,
      "Product ID": l.ProId,
    })),
  });
});

api.get("/ManuelUpdate", (req, res) => {
  const locs = depotOf(req);
  const loc = locs.find((l) => l.LocId === req.query.Location);
  if (!loc) return res.status(404).send("");
  const amount = parseInt(req.query.KoliMiktari, 10) || 0;
  if (req.query.OperationType === "Add") {
    loc.Stok = Math.min(loc.MaxQuan, loc.Stok + amount);
    loc.ProId = req.query.ProductId || loc.ProId || "NEW-001";
  } else {
    loc.Stok = Math.max(0, loc.Stok - amount);
    if (loc.Stok === 0) loc.ProId = null;
  }
  res.json("success");
});

api.get("/GetLocHistory", (req, res) => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    Date: `2024-05-${String(i * 3 + 1).padStart(2, "0")}`,
    Operation: i % 2 ? "Delete" : "Add",
    Amount: randInt(1, 30),
    ProductId: `${productNames[i % productNames.length]}-${randInt(100, 999)}`,
  }));
  res.json({ info: rows });
});

// ---- routing helpers: mirror src/util locToGridPoint so paths look right ----
const corrIdx = (id) => id.charCodeAt(1) - 65;
const orderOf = (id) => parseInt(id.slice(2, 5), 10);
const isRight = (id) => {
  const c = MAP[id[1]];
  const len = c.left ? c.left.range[1] : c.right.range[0] - 1;
  return orderOf(id) > len;
};
// y position along the aisle (0..~38), left/right side share the same scale
const along = (id) => {
  const c = MAP[id[1]];
  const len = c.left ? c.left.range[1] : c.right.range[0] - 1;
  const side = isRight(id) ? c.right : c.left;
  // same pillar-gap offsets as locToGridPoint (src/util/index.js)
  const gaps = side && side.blocks ? side.blocks.filter((b) => orderOf(id) >= b).length : 0;
  return (isRight(id) ? orderOf(id) - len : orderOf(id)) + gaps;
};
const yolTop = (i) => (i === 0 ? "Yol-18" : `Yol-${String(Math.min(i, 8)).padStart(2, "0")}`);
const yolBottom = (i) => (i === 0 ? "Yol-19" : `Yol-${String(Math.min(i, 9) + 8).padStart(2, "0")}`);
const point = (id) => {
  if (id === "start") return { x: 33, y: -5 };
  if (id.startsWith("Yol")) {
    const o = parseInt(id.slice(4, 6), 10);
    if (o <= 8) return { x: o * 4 + 0.75, y: -1.5 };
    if (o < 18) return { x: (o - 8) * 4 + 0.75, y: 39.5 };
    return { x: 0.75, y: o === 18 ? -1.5 : 39.5 };
  }
  return { x: corrIdx(id) * 4 + (isRight(id) ? 3 : 0), y: along(id) };
};
// Walk through the cross-aisle (Yol) points between two stops instead of cutting across shelves.
const legTo = (from, to) => {
  if (from === "start") return to === "start" ? [] : [yolTop(corrIdx(to)), to];
  if (to === "start") return [yolTop(corrIdx(from)), "start"];
  if (corrIdx(from) === corrIdx(to)) return [to];
  // Use the same end of the aisles for exit and entry (the end nearer to the destination),
  // so the line runs along the aisle then along the cross-aisle, never diagonally over shelves.
  const top = along(to) <= 19;
  const yol = top ? yolTop : yolBottom;
  return [yol(corrIdx(from)), yol(corrIdx(to)), to].filter((v, i, arr) => v !== arr[i - 1]);
};
const buildPath = (stops) => {
  const path = ["start"];
  let cur = "start";
  [...stops, "start"].forEach((s) => {
    path.push(...legTo(cur, s));
    cur = s;
  });
  return path;
};
const pathLen = (path) =>
  path.slice(1).reduce((s, id, i) => {
    const a = point(path[i]), b = point(id);
    return s + Math.hypot(a.x - b.x, a.y - b.y);
  }, 0);

api.get("/GetRotalama", (req, res) => {
  const locs = depotOf(req).filter((l) => l.Stok > 0);
  const orders = Array.from({ length: 3 }, (_, n) => {
    const pick = [...new Set(Array.from({ length: 7 }, () => locs[randInt(0, locs.length - 1)].LocId))];
    // optimized: visit corridor by corridor, snaking up/down along each aisle
    const byCorr = {};
    pick.forEach((id) => (byCorr[id[1]] = [...(byCorr[id[1]] || []), id]));
    const snake = (startDown) =>
      Object.keys(byCorr).sort().flatMap((c, k) =>
        [...byCorr[c]].sort((a, b) => ((k % 2 === 0) === startDown ? along(a) - along(b) : along(b) - along(a)))
      );
    const origPath = buildPath(pick);
    // the heuristic is not always better, so keep whichever candidate is shortest (never worse than original)
    const optPath = [buildPath(snake(true)), buildPath(snake(false)), origPath]
      .reduce((best, p) => (pathLen(p) < pathLen(best) ? p : best));
    return {
      OrderId: `ORDER-${1000 + n}`,
      OrigOrder: pick,
      OrigPath: origPath,
      FoundPath: optPath,
      OrigLen: pathLen(origPath),
      FoundLen: pathLen(optPath),
    };
  });
  res.json(orders);
});

// Uploads are accepted but ignored in the mock.
api.post("/InsertLayout", (req, res) => res.json({ info: depotOf(req) }));
api.post("/InsertReplenishment", (req, res) => res.json("success"));
// any other upload-style POST is accepted; unknown reads are a real 404 so typos surface
api.post("*", (req, res) => res.json("success"));
api.use((req, res) => res.status(404).json({ error: `mock has no ${req.method} ${req.path}` }));

// ---------- stale bundle guard ----------
// dist/ is gitignored and `npm start` never builds it, so after a pull, a checkout or an edit the browser can
// silently show code older than src/. Compare the newest source mtime with dist/app.js before serving.
// Choice: rebuild (not refuse). The person who starts the server wants to see the current source, a rebuild is
// ~30 s, and a refusal only moves the same `npm run build` onto them. A failed rebuild does refuse to serve.
// NO_REBUILD=1 serves the stale bundle anyway (fast restart) with the warning repeated and an X-Build-Stale header.
function newestMtime(entry) {
  let st;
  try { st = fs.statSync(entry); } catch (e) { return 0; }
  if (!st.isDirectory()) return st.mtimeMs;
  let newest = st.mtimeMs;
  for (const name of fs.readdirSync(entry)) {
    if (name === "node_modules" || name === ".git") continue;
    newest = Math.max(newest, newestMtime(path.join(entry, name)));
  }
  return newest;
}
function bundleState() {
  const bundle = path.join(__dirname, "dist", "app.js");
  const built = fs.existsSync(bundle) ? fs.statSync(bundle).mtimeMs : 0;
  const src = Math.max(...["src", "data", "webpack.config.js"].map((e) => newestMtime(path.join(__dirname, e))));
  return { built, src, stale: built < src };
}
let staleServed = false;
{
  let state = bundleState();
  if (state.stale) {
    const when = (ms) => (ms ? new Date(ms).toISOString() : "never");
    const bar = "!".repeat(78);
    console.warn(`
${bar}
STALE BUNDLE: dist/app.js built ${when(state.built)}, newest file under src/ (or data/) changed ${when(state.src)}.
The browser would show OLDER code than the source.
${bar}`);
    if (process.env.NO_REBUILD === "1") {
      staleServed = true;
      console.warn("NO_REBUILD=1: serving the stale bundle anyway (responses carry X-Build-Stale: 1).");
    } else {
      console.warn("Rebuilding now (set NO_REBUILD=1 to skip) ...");
      const r = spawnSync(process.execPath, [require.resolve("webpack-cli/bin/cli.js")], {
        cwd: __dirname, stdio: "inherit", env: { ...process.env, NODE_OPTIONS: ((process.env.NODE_OPTIONS || "") + " --openssl-legacy-provider").trim() },
      });
      state = bundleState();
      if (r.status !== 0 || state.stale) {
        console.error("Rebuild failed, refusing to serve a bundle that does not match the source. Run `npm run build` and read the error.");
        process.exit(1);
      }
      console.warn("Rebuild done, serving the fresh bundle.");
    }
  }
}
if (staleServed) app.use((req, res, next) => { res.set("X-Build-Stale", "1"); next(); });

app.use("/api", api);
app.use(express.static(path.join(__dirname, "dist")));
app.get("/", (req, res) => res.sendFile("index.html", { root: path.join(__dirname, "dist") }));

app.listen(port, () => console.log(`Mock server + app at http://localhost:${port}`));
