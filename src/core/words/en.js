"use strict";
// Terms, the word chosen and why (the Answer page of src/ask/ uses the same words):
//   picker        피커    a person who walks the aisles and takes products for orders. Not "order picker" or "operator".
//   packer        포장 작업자   a person at a packing bench. Not "packager".
//   crew          작업조  the pickers and packers of one run, as one number.
//   pair          켤레    the unit of footwear; "unit" only where a unit is not a pair.
//   order         주문    what a customer sent; one or more lines.
//   pick line     피킹 라인  one product and size on an order: the thing a picker picks. "Line" alone where the context is clear.
//   short pick    부족    a line whose shelf holds less than the order asks. "Short", never "stockout".
//   wave          웨이브  a batch of orders released to the floor together, as in the dataset.
//   tote          박스/토트  the tub on a picker's trolley that holds the picked pairs of one order.
//   trolley       카트    what a picker pushes; one picker and one trolley move as one.
//   pick location 피킹 위치  where products are picked from, at the front of a rack. Reserve location: where cases wait to refill it.
//   replenishment 보충    moving cases from reserve to a pick location. The verb is "replenish".
//   reach truck   지게차  a forklift that lifts cases to rack levels. "Dock truck" is the one at the docks.
//   putaway       적치    storing received goods in reserve locations.
//   receiving     입고    goods arriving at the dock.
//   dispatch      출고    goods leaving; "shipping" in sentences, "dispatch" for the assignment of work to a picker.
//   assign        배정    giving a picker a pick list.
//   pick list     피킹 리스트  the lines given to one picker for one trip.
//   pick trip     피킹 이동  one walk through the aisles with a trolley.
//   aisle         통로    between two racks, 1.47 m wide, one trolley at a time. Corridor: the wide walkway across the aisles.
//   rack, level   랙, 단   a shelving unit and one of its heights.
//   storage method 배치 방식  where products are put: random, class-based, dedicated, hybrid (slotting).
//   packing bench 포장대  where a packer closes and labels an order. Take-away line: the belt that takes cartons away.
//   dock, yard    도크, 야드  the gates trucks back to, and the area they drive on.
//   scan          스캔    the picker confirms a pick with the handheld (PDA).
//   disruption    장애    something that stops work for a while: a closed aisle, a broken truck. Not "failure" or "incident".
//   finding       이상    a pattern the run log shows and a person should look at. It names no cause.
//   waiting       대기    a worker who stands still for a reason: "waiting for the aisle".
//   stock mismatch 재고 불일치  the shelf holds a different number than the system says.
//   replay        재현    running the same recorded run again. Recording: the file of a run.
//   shift, run    실행    one simulated day on screen; "run" in sentences, "simulation" for the program.
// Research words that do not appear on screen: seed ("try"), arm, strategy, exposure, drift.

// The words of the page in English: one flat object, same keys and same {placeholders} as ko.js (scripts/test_words.js checks).
// A value is a text, or { one, other } where English has a plural: the number is the value named count.
module.exports = {
  // page
  "page.storage.RANDOM": "Random storage",
  "page.storage.CLASS-BASED": "Class-based storage",
  "page.storage.DEDICATED": "Dedicated storage (one place per product)",
  "page.storage.HYBRID": "Hybrid storage",
  "page.list.kind.research": "Research",
  "page.list.shown": "{shown} found",
  "page.list.label": "Choose a warehouse",
  "page.leave.confirm": "Stop this run and go back to the list of warehouses? A run you have not saved is lost.",
  "page.load.file": "Could not load {name} ({status}).",
  "page.cover.layout": "Loading the layout…",
  "page.cover.waves": "Loading the order waves…",
  "page.cover.waves.missing": "waves.json is missing. Run scripts/convert_waves.py and build again.",
  "page.cover.building": "Building the racks and cartons…",
  "page.cover.loading": "Loading…",
  "page.load.failed": "The warehouse could not be loaded.",
  "page.title": "WMS · Warehouse operations monitor",

  // legend
  "legend.coverage": "{picked} pick lines in total; {missing} of them ({pct}%) and {ids} layout IDs have no coordinates.",
  "legend.view": "View",
  "legend.view.boxes": "Boxes",
  "legend.view.blocks": "Locations",
  "legend.colour": "Colour",
  "legend.colour.real": "Default",
  "legend.colour.class": "Class",
  "legend.colour.picks": "Picks",
  "legend.colour.stock": "Stock",
  "legend.note.real": "Colours show the product code. One pair per box and up to six pairs per case are assumed.",
  "legend.note.stock": "Synthetic stock · red is empty, orange half full, green full",
  "legend.picks.max": "up to {maxPicks} picks (log scale)",
  "legend.assumptions": "Data and assumptions",
  "legend.assumptions.stock": "Each location holds 18 product and size combinations. The quantities are synthetic. By the drawing, a pick location holds up to 36 boxes (3×6×2) and a reserve location up to 28 cases (7×4). Each wave takes the earliest order time in it, and the chosen storage method decides where a product and size are found.",
  "legend.assumptions.layout": "Several rack rows share one aisle. By the drawing, double-sided racks are 1.52 m deep, 3 m apart, with 1.47 m aisles. East of the racks the drawing is empty; the packing benches, consolidation, equipment and staging areas are an example. Orders follow Customer_Order.csv. K-23-40 has the same original height as K-23-30, so it is assumed to have 4 levels.",
  "legend.toggle": "Display",
  "legend.code": "Warehouse code",

  // app
  "app.build": "Build {commit}{dirty}",
  "app.build.unknown": "No build information",
  "app.build.dirty": "includes uncommitted changes",

  // lang
  "lang.name.en": "English",
  "lang.name.ko": "한국어",
  "lang.switch.en": "Read this page in English",
  "lang.switch.ko": "Read this page in Korean",

  // home
  "home.title": "Warehouse simulator",
  "home.tagline": "Research simulation",
  "home.heading": "Choose a warehouse",
  "home.search": "Search",
  "home.search.placeholder": "Warehouse code or storage method",
  "home.clear": "Clear",
  "home.col.code": "Warehouse code",
  "home.col.storage": "Storage method",
  "home.col.kind": "Type",
  "home.loading": "Loading the list of warehouses…",
  "home.preview.alt": "The simulator's view of racks, picking aisles, packing benches and docks",
  "home.preview.title": "Footwear warehouse",
  "home.preview.text": "It uses public order and layout data with synthetic stock. Choose a storage method in the list to open that warehouse.",
};
