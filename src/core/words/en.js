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

  // ws
  "ws.state.ready": "Ready",
  "ws.play": "Play",
  "ws.reset.tip": "Restart with the current settings",
  "ws.reset": "Reset",
  "ws.speed": "Speed",
  "ws.pickers": "Pickers",
  "ws.benches": "Packing benches",
  "ws.follow": "Follow picker",
  "ws.top": "View from above",
  "ws.nextbin.tip": "Stop following and check the stock at this pick location",
  "ws.nextorder": "Look up order",
  "ws.tile.picked": "Picked (pairs)",
  "ws.tile.picked.tip": "Pairs picked since the run started",
  "ws.tile.wait": "Waiting",
  "ws.tile.wait.tip": "Share of picker time spent waiting because an aisle was blocked. Caution from 15%, warning from 30%",
  "ws.tile.short": "Short pick lines",
  "ws.tile.short.tip": "Order lines that could not be filled. The reasons are under Stock · replenishment",
  "ws.tile.shipped": "Orders shipped",
  "ws.tile.shipped.tip": "Orders that left on a truck",
  "ws.tile.ira": "Stock accuracy",
  "ws.tile.ira.tip": "Share of WMS quantities, by SKU and location, that match the real stock",
  "ws.tile.packq": "Waiting to pack",
  "ws.tile.packq.tip": "Pairs put down at the packing area and not packed yet",
  "ws.panel.collapse": "Collapse panel",
  "ws.find.label": "Location code",
  "ws.find.placeholder": "Location code · A-14-11",
  "ws.find.go": "Go",
  "ws.drift.tip": "Go to the next location where the real count and the WMS count differ",
  "ws.drift": "Find a stock mismatch →",
  "ws.session": "Recordings · experiments",
  "ws.cells.note": "Unit: pairs. Coloured rows are where the real count and the WMS differ.",
  "ws.cells.only": "Show mismatches only",
  "ws.cells.real": "Real",
  "ws.cells.reserved.tip": "Quantity assigned to picks",
  "ws.cells.reserved": "Reserved",
  "ws.cells.replen.tip": "Quantity of the whole SKU that is being replenished",
  "ws.cells.replen": "Replen.",
  "ws.obs.title": "Floor notes",
  "ws.obs.capture": "Write down the situation now",
  "ws.obs.copy": "Copy",
  "ws.obs.note": "Writes up the current situation as text. Nothing is sent automatically.",
  "ws.sec.pick": "Picking · walking",
  "ws.row.travel": "Distance walked",
  "ws.row.travel.tip": "Distance walked / planned distance, average of finished waves",
  "ws.row.waveTime": "Time taken",
  "ws.row.waveTime.tip": "Actual time and the time with no blocking at all",
  "ws.row.split": "Time split",
  "ws.row.split.tip": "Share of picker time",
  "ws.row.blocked": "Traffic waits",
  "ws.row.blocked.tip": "Number of times blocked and total time waited",
  "ws.row.carts": "Trolleys",
  "ws.row.carts.tip": "In use / total",
  "ws.sec.stock": "Stock · replenishment",
  "ws.row.shortWhy": "Short pick reasons",
  "ws.row.shortWhy.tip": "No pick location and not assigned come from the layout in the source data, not from stock",
  "ws.row.refill": "Replenishment",
  "ws.row.refill.tip": "Replenishment tasks left · reach truck trips",
  "ws.row.inbound": "Receiving",
  "ws.row.inbound.tip": "Inbound trucks · pallets waiting · putaway done · average time",
  "ws.row.mhe": "Reach trucks",
  "ws.row.mhe.tip": "Battery of each reach truck",
  "ws.row.fill": "Fill by level",
  "ws.row.fill.tip": "Share of each rack level that is full",
  "ws.row.iraDetail": "Match rate",
  "ws.row.iraDetail.tip": "Match rate per SKU · match rate over all locations · number of mismatches",
  "ws.sec.ship": "Packing · shipping",
  "ws.row.pack": "Packing benches",
  "ws.row.pack.tip": "Benches in use and how busy they are",
  "ws.row.packed": "Packed",
  "ws.row.packed.tip": "Parcel cartons · store cartons",
  "ws.row.supplies": "Supplies",
  "ws.row.supplies.tip": "Cartons and pallets left at the packing area",
  "ws.row.orders": "Orders",
  "ws.row.orders.tip": "Orders shipped / packed / picked · average time · on-time rate",
  "ws.row.backorders": "Unfilled orders",
  "ws.row.backorders.tip": "Unfilled orders left · supervisor actions",
  "ws.row.channels": "Channel (estimated)",
  "ws.row.channels.tip": "Channel guessed from the order size. It is not in the source data",
  "ws.row.outbound": "Dock (assumed)",
  "ws.row.outbound.tip": "A parcel roll cages · B store pallets · trucks left · cartons moved to the next truck",
  "ws.sec.plan": "Warehouse plan",
  "ws.sec.settings": "Run settings",
  "ws.watch": "Auto pause",
  "ws.watch.off": "Off",
  "ws.watch.short": "At the next short pick",
  "ws.watch.handoff": "At the next hand-over to a packing bench · close-up",
  "ws.watch.rack": "At the next pull from a top level · close-up",
  "ws.watch.wait10": "At a picker traffic wait of 10 s",
  "ws.watch.wait30": "At a picker traffic wait of 30 s",
  "ws.release": "Release wave",
  "ws.step.tip": "Process one wave, then stop",
  "ws.step": "Single wave",
  "ws.autorelease": "Auto release",
  "ws.realism": "Apply exceptions",
  "ws.profile": "Order channel",
  "ws.profile.omni": "Parcel and store (estimated)",
  "ws.profile.store": "Store only",
  "ws.profile.ecom": "Parcel only",
  "ws.param.ecomMaxLines": "Max parcel lines",
  "ws.param.wrongScan": "Mis-scans",
  "ws.param.unrecorded": "Unrecorded moves",
  "ws.param.accuracy": "Starting accuracy",
  "ws.events": "Event log",
  "ws.sec.more": "Manual picking · model info",
  "ws.pick.tip": "Click a carton on level 1–2 to pick it once",
  "ws.pick": "Select a carton",
  "ws.replay.tip": "Watch the last manual pick again",
  "ws.replay": "Replay",
  "ws.params": "Model parameters",
  "ws.dims": "Dimensions (m)",
  "ws.dims.bay": "One rack bay 3.66 &times; 1.52",
  "ws.dims.levels": "Height of levels 1–2 / 3–4: 1.03 / 1.79",
  "ws.dims.shoe": "Shoe box 0.381 &times; 0.381 &times; 0.152",
  "ws.dims.large": "Large carton 0.787 &times; 0.470 &times; 0.416",
  "ws.pick.hint": "Click a carton on level 1–2.",
  "ws.find.unknown": "Unknown location {id}",
  "ws.find.found": "{id} · level {level}{v}",
  "ws.find.estimated": " (estimated location)",
  "ws.focus.small": " / {capacity} pairs",
  "ws.focus.large": " / {capacity} pairs · large cartons {cartons} / {cartonCapacity}",
};
