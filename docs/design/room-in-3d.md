# The visitor's own room in 3D

Status 2026-12-27: built on `YUjinEDU/product-race` (with `product-site`, `product-layout-study` and `product-screen` merged). The spike that asked whether a room can be drawn well enough was a trial of half a day that was not merged and is deleted; this is the room done properly. The answer page's side of "Watch this day in 3D" and the hall's own day are `see-your-day.md`.

What the visitor gets: on the answer page they gave their orders and their room and have an answer. "Watch this day in 3D" opens **their** room: the form's aisles, shelves and packing tables, the answer's crew, their orders coming in at their times, people with a tote (a cart when a trip takes more than 8 boxes) walking to the shelves where their products stand, the packers at the tables, and the last order packed at the minute the try says. The aisles carry the form drawing's numbers, on the same side.

## The payload of a room

`src/core/session/yourDay.js` takes a try in a room (a job whose layout is a block with the file's own products, `lab/lib/roomFill.js`). The payload then has a `floor` beside the day:

- `{ kind: "room", aisles, bays, aisleWidth, levels, productsPerShelf, products, at }`: the form's numbers as the engine's block takes them (`sim/blockLayout.js`), the products in the order of the placement, and each product's shelf as its index among the block's shelves, run-length coded (a shelf of 6 products is two numbers).
- The placement is taken from the frozen job's inputs (`makeDay({ job, inputs, ... })`; a frozen room job keeps its placement by hash), so `src/ask/engine/watchDay.js` passes `inputs: frozen.inputs`.
- `readDay` builds the block again and gives `seen.floor = { kind: "room", spec, placement, carry }`. The tables of the block are the scenario's packers, as `lab/lib/engine.js` builds them (`compileBlock(..., job.packers, ...)`). A floor that is not a block the engine takes is "damaged", said in a sentence, never a throw.
- A changed hall (CAD keys) or a block without the file's products is refused when the payload is made.
- Size: 4 kB (a garage of 2 aisles, 58 products) to 16 kB (the example's 260 products in 6, 12 or 20 aisles); the limit stays 2 million characters. A room of 100,000 kept products (`products`, the most the people tool takes) adds about 1 MB of product names.

`src/core/room/roomSim.js` builds the sim of a room's day the way the lab does: the block layout, the room's products as the refs, no dataset demand, the day's waves and SKUs, the scenario's options. `scripts/session.js create(initial, day, floor)` uses it. No engine file changed: the model version and the goldens are as they were.

## The player

Replay, `Picking.js` and `PackingStation.js` do not run without the hall: Replay's constructor builds the two lift trucks and a `PackingStation`, which reads named objects of the CAD building and `meta.cad`; Replay drives 27 controls of the hall's panel, `w.nav`, `w.drawMap` and `w.flyTo`; `Picking.js` draws every picker with a trolley and reads the hall's carton slots. So the room has a player of its own, `src/core/room/RoomPlayer.js`, Replay's part that a room needs: the sim from the payload, a Recording that plays the day's file to tick 0 (its arrivals as commands), then each frame the frame's seconds times the speed, in pieces of at most one tick, each arrival issued before its tick, stopping at the try's last tick (`Recording.stopAt`). At that tick `endOf(sim, seen)` says whether it is the answer's try (tick and checkpoint).

## The page

`/3d/` reads the key once (`OwnDay.js takeDay`). `floorOf(seen)` gives `"ROOM"` for a room's day; `Page.open("ROOM")` then calls one function, inside its `try` and before the hall's layout and waves are loaded:

```js
const { openRoom } = await import("./room/openRoom");
await openRoom({ scene: this.simScene, cover: (on, text) => this.setCover(on, text), seen: day, home: "./" });
```

The import is dynamic: the room's code (16 kB) is not part of the welcome's first visit. Nothing else of `Page.js`, `FootwearSimulator.js` or Replay changes (the seam agreed with the worker of `product-site`).

`src/core/room/openRoom.js` builds the page inside the scene element: the room's scene, the simulator's header (white with a hairline, as `studio.css .wm_header` and `ask.css .appbar`: the wordmark 3D WMS Simulator, which goes back to the simulator's welcome, the room's name, and My orders, which goes back to the answer) with the 3D page's row of buttons under it (play and pause in the site's one orange #b83b0e, the speed 1 to 200 times, the clock of the file, the three views marked as the 3D page's tabs; on a phone the row wraps onto a second line and nothing is pushed out) and the card of `OwnDay.js dayCard` with the room's note ("played in your own room as the form drew it"). What a room does not have (docks, fork trucks, yard, office, the four storage strategies, the hall's panels, the experiments) is neither shown nor offered. Reduced motion: it stands at its first minute; Play starts it. `window.__room` is for the checks: `{ ready, player, end, view(name, k), jump(seconds), facts() }`.

### The scene (`roomScene.js`)

- From the sim's own layout: floor, walls, shelving on every rack, the staffed packing tables with a packer each, the floor's lines, the aisle numbers. No mark at I/O: it said nothing to a stranger.
- **The hall's look** (2026-12-27; the owner: the simulator is the main thing, and the room had been a grey floor with thin pale shelves). Everything is drawn with the hall's own parts, split out of the hall's files where they were tied to it, never copied: its light (`footwear/lighting.js`: the procedural environment the steel and the polished floor reflect, sky and ground fill, the warm key light with soft shadows, the cool fill, the exposure and the sky colour), its concrete in slabs with saw-cut joints and its baked contact shade (`building.js concreteMaterial`, `bakeFloorShade`), its wall panels over a grey plinth, its rack colours (blue uprights with base plates and frame ties, safety-orange beams under every shelf with each bay's location label printed on them, `textures.js beamLabelTexture`, galvanised wire decks, a wire-mesh divider down a double rack, yellow end guards), its yellow keep-clear lines and hazard tape (round the packing strip), white boxes at the waiting places, its yellow aisle signs (`roomSigns.js`, an atlas of the numbers, black on #f2c200 as `building.js` hangs them), its bench (`assets/packing.js bench`, `monitor`, `scanner`, `tapeDispenser`, `labelPrinter`; `roomBench.js`) and its open blue tote. The hall's pictures are unchanged (appearance run of 3ed40a6d against 92eb711d: only the build stamp differs).
- **Nothing stands where a person walks** (`roomProps.js`): a rack's end guards stand inside the rack's ends, a sign hangs from an arm over the aisle (its lower edge above 2.2 m) on a pole on the end upright of the rack beside the aisle, a bench is the staffed table's own 1.6 × 0.8 m. `test_room_day.js` checks that each stands on a rack or a staffed table and holds the middle of every picker of the crew more than 0.1 m clear of all of them on every frame.
- **The benches' goods are the sim's**: an open carton while the station packs, filling with the job's pairs as the job goes (`packStations[k].activeJob`), and under the bench up to four totes for the orders waiting to be packed (the sim's packing queues, spread over the staffed tables).
- The walls are the drawing's (`roomWalls.js wallsOf`): across, the shelving's width, as the form measures it. The floor folds the packing tables and the waiting places into that width (`floorPlan.js buildBlockFloor`, two-rooms.md [the room holds its crew](two-rooms.md#the-room-holds-its-crew-2026-12-27)), and `roomHolds` says how many people the room has room for. The engine gives the traffic only the staffed tables (`subsystems/packing.js`); a picker waits at its own place, or, queued beyond the tables, at the place of its position in the queue, which is below the crew's size too. The sim's pickers beyond the crew stand at the other places all day and are not drawn. So for every crew the room holds, in every room the form takes and with packing in the middle or at either end, the walls drawn are the drawing's and hold the crew. A crew larger than the room holds, which the visitor can give themselves (`--pickers`, `--packers`), stands partly beyond the shelving's width; the walls take those places in, and from 0.3 m the card says the room is wider than the drawing, and why (the garage of 2 aisles of 1.2 m holds 3 pickers; with 4 its walls are 0.1 m wider, which the card does not mention). `test_room_day.js` checks the walls against the drawing in every room the crew fits and holds every picker of the crew inside the walls on every frame. (b7826e92 drew the walls round all eight places; 4c0e190f round the crew's places, 1.6 m wider than the garage with 4 pickers; the fold made both unneeded.)
- Packing at an end of the front wall: `yourDay.js` writes it in the payload (`floor.packing`, left out for the middle as days were written before) and the room builds it there.
- The form's drawing (`src/ask/room.js drawingOf`) is a plan with packing at the bottom and the aisles numbered 1, 2, 3 from its left, which is the engine's z growing to the right. Seen from the packing side in a right-handed 3D world z grows to the left, the mirror of the drawing. So the whole room stands in one group mirrored in z (`root.scale.z = -1`), and the numbers are the drawing's: aisle i of the engine is number i + 1, over the aisle by the back wall, where the drawing writes them outside it. Signs face the camera, so they are not mirrored.
- The first view is from above, over the front corner on the drawing's right; the two walls near it (the front and the right) are 0.4 m high, the back and the left 3 m.
- The grey bands of the spike (the rack backs casting long shadows across the aisles from a low sun) are gone: the key light comes from high over the packing side and a little from the drawing's right, so the shelving's shadows fall mostly along the aisles; the divider down a double rack is a wire mesh that casts no shadow.

### The shelves (`roomStock.js`)

What stands on a shelf is the sim's stock (`sim.trueInventory`), drawn as the hall's cartons (its cardboard texture with tape and a printed label, tinted by the hall's shoe-box colours by a hash of the product, `footwear/palette.js`, so a product is one colour wherever it stands): a product's place is its cell, side by side along the shelf as the form's products to a shelf; it shows as many boxes as it has pairs, stacked, up to three. A cell the engine left empty is empty, and a cell picked empty empties. The run's rule `stockRule: "enough"` stocks what the day orders and nobody refills, so the shelves empty as the day goes, and at the end every shelf is empty: that is the engine's day, not a drawing. Only the cells that held anything at the start are watched.

### The people (`roomPeople.js`)

The 3D page's own figure (`footwear/human.js`) for every picker and packer, posed each frame from the sim: positions and heading between the last two ticks (the sim's leftover part of a tick, as `Picking.js` does); walking with the sim's stride; looking for and reaching to the shelf of the line it picks (the shelf's height, the side it is on); unloading at the table; standing while it waits. A picker carries a blue tote in front, with a load in it once it has picked; when the run's `tripUnits` is 9 or more it pushes the 3D page's picking trolley (`footwear/props.js`), both hands on the bar. The engine's carrier on a block is always the tote; the cart is the picture of a large trip. People pass each other as the engine lets them; the picture moves nobody aside. A packer stands behind its table and packs while its station has a job.

### The views

- **From above**: the first picture, as above. The camera comes as near as lets the whole room, walls and shelf tops, fill about 80 % of the picture's width (or its height under the header, where that is tighter), a little below the middle. Drag turns, the wheel zooms.
- **Follow a person**: as the hall's follow view, the person from behind and above with what lies ahead in front of them: 3.6 m from the person (4.4 m on a screen taller than wide), looking down at 38 degrees, turned 26 degrees to one side so that the hands and the shelf they reach into show past the body; pressing it again follows the next one. It may stand up to 1 m past the two low walls, which it sees over. Where that place is outside the walls the camera turns further round (the other side, then 54 and 92 degrees, then from the front) and comes nearer only where no turn fits. Whatever stands between the camera and the person, a shelf or a near wall, is cut away: the camera draws nothing nearer than 1.5 m short of the person. The plate over the person followed is left out (the header's row says whom it follows); everybody else keeps theirs. Until 254b547b the camera was held inside the walls 1.6 m over the top shelf, and in a small room it ended straight above the head with a large plate over it. The person's place is taken as it is in each frame, so the camera never falls behind at any speed (in 461066f it moved 8 % of the way each frame and at 20 times went through the shelves); only the turn round eases, over half a second. The picture is shifted down so that the person, feet to the label over the head, stands in the middle of what the header and the card leave free, at least 6 px under them (at 390 px the card spans the width and covered the head in run 52080260045). The browser check takes a picture with somebody at the packing tables, in the cross way and inside an aisle (`__room.zones()`), the day paused for each, and asserts the camera within 6 m of the person and the head below the header and the card (`followGap`, `followClear`); "at the tables" is within 0.9 m of a staffed table. Of the sides that fit, the camera keeps the one with 5 m of the room behind the person (else the one with the most), so a near wall does not fill the picture (at 3.5 m a wall still filled the upper half of the garage's picture, run 52118747068). Anybody else within 2.2 m of the camera, or within 1 m beyond the cut, is left out of the picture while that lasts (the cut sliced a packer's head open in run 52121400446).
- **Walk an aisle**: at eye height down an aisle and back at walking pace; pressing it again takes the next aisle.

## The proof

| | What | Where |
|---|---|---|
| Node | eight rooms (among them the narrowest the form takes, 1 aisle of 1.2 m, and packing at either end), each one try in the lab, its payload through JSON and `readDay`, the sim from it played tick by tick (checkpoint, state digest, the minute of the last packed order) and by `RoomPlayer` itself in frames at 20 times, and in uneven frames with pauses, speeds 1 to 60 and single ticks (checkpoint, digest without `_accum`), the walls the drawing's for a crew the room holds, every picker inside the walls drawn on every frame; a damaged room; the garage's people answer through `watchDay` played to its try's end | `scripts/test_room_day.js` (`test:day`, `test:session`) |
| Chrome (CI) | three rooms from the form (a garage of 2 aisles, the form's first guess for the example, 12 aisles carrying 24), the people button, the answer in the room; the same answer in Node must be the page's and `watchDay` makes its text; the button (or its two steps by hand while the page has none); the 3D room with the answer's crew, moving; pictures from above, following and in an aisle at 1440 and 390 px in English and Korean; the jump to the end, equal to the payload's (tick, checkpoint, minute, the card's finish); the largest room's cost | `scripts/e2e/room3d.js` (`test:room3d`, CI browser job `room3d`, artifact `room3d`) |

Node, 2026-12-27 (one process, CPU; the garage's minutes since the fold):

| Room | Shelves (with a product) | Crew | Last order packed | Payload | lab try | playTo | as the player |
|---|---|---|---|---|---|---|---|
| garage, 2 aisles of 4.8 m, webshop.csv | 64 (5) | 1+1 | minute 99.83 | 4.0 kB | 1.0 s | 0.3 s | 0.4 s |
| the same garage, the example, 4 pickers (one more than it holds) | 64 (64) | 4+2 | minute 277.17 | 15.3 kB | 2.4 s | 1.2 s | |
| the narrowest, 1 aisle of 2.4 m and 1.2 m wide, webshop.csv | 16 (2) | 2+1 | minute 72.83 | 4.2 kB | 0.4 s | 0.1 s | |
| the garage with packing at the right end, webshop.csv | 64 (5) | 3+1 | minute 73 | 4.5 kB | 0.5 s | 0.0 s | |
| 6 of 9.6 m with packing at the left end, the example | 384 (186) | 3+2 | minute 343.67 | 15.5 kB | 1.5 s | 0.5 s | |
| the form's default, 6 of 9.6 m, the example | 384 (186) | 3+2 | minute 353.5 | 15.5 kB | 2.0 s | 0.7 s | 0.6 s |
| 12 aisles of 14.4 m, carry 24 | 1,440 (241) | 4+2 | minute 276.67 | 16.1 kB | 1.8 s | 0.8 s | 0.5 s |
| the largest, 20 aisles of 30 m, 6 shelves, 40 to a shelf | 6,000 (257) | 4+2 | minute 402.83 | 16.1 kB | 1.9 s | 0.9 s | 0.9 s |

Chrome in CI, run 52094081224 (b2c726a2: the fold and the crew limit; the answer page's own button carried the day over), the example's orders in each room as the form draws it. The walls are the drawing's in all three (`wider` 0):

| Room | The page's answer | Its try in 3D | Payload | Draw calls | Triangles |
|---|---|---|---|---|---|
| garage, 2 aisles | 3+2, 13:02 (12:27 to 13:44 over 3 tries; the room holds 3 pickers) | packed 12:55, matched | | 24 | 25,316 |
| the form's default, 6 aisles | 5+2, 12:13 | packed 12:14, matched | | 16 | 12,118 |
| 12 aisles, carry 24 | 3+2, 12:16 | packed 12:15, matched | | 22 | 15,406 |
| the largest, 20 aisles of 30 m, 6 shelves (a Node try) | 6+2 | packed 12:20 | 16.6 kB | 53 | 61,010 |

Before the crew limit (run 52076549633, 25f8e2a) the garage's answer was 4+2 at 12:18 (12:13 to 12:27), packed 12:16 in 3D, 12 draw calls and 10,574 triangles at the end.

**What the hall's look costs** (CI's Chrome without a GPU, software WebGL; before: run 52106608567 of 92eb711d, the grey room with its timing marks; after: run 52115744928 of 23505a8b). Draw calls and triangles are from above at the end of the day (the largest: at the start), ms a picture is `__room.drawMs` (10 pictures from above drawn to the end, `gl.finish`), first picture and first moving picture are ms from the page's navigation as the answer page's button opens it:

| Room | Draw calls before / after | Triangles before / after | ms a picture after | First picture before / after | First moving picture before / after |
|---|---|---|---|---|---|
| garage, 2 aisles | 24 / 39 | 25,316 / 28,182 | 1.2 | 679 / 3,371 ms | 706 / 3,391 ms |
| the form's default, 6 aisles | 16 / 24 | 12,118 / 18,452 | 1.0 | 612 / 2,518 ms | 634 / 2,539 ms |
| 12 aisles, carry 24 | 22 / 24 | 15,406 / 29,228 | 0.7 | 508 / 2,474 ms | 529 / 2,487 ms |
| the largest, 20 aisles of 30 m (hall 38 × 68 m, 6,000 shelves, 497 boxes) | 53 / 51 | 61,010 / 98,124 | 0.5 (script time 1.7 → 0.9 ms a frame, 30 renders) | 546 / 2,796 ms | 561 / 2,808 ms |

- **Seconds**: about 2 to 2.7 s more until the first moving picture in CI, nearly all of it the one warm-up picture that compiles every program the day needs (the hall's standard materials with soft shadows; `timing.marks`: built at 150 to 250 ms, the environment 10 to 40 ms later, compiled at 2.5 to 3.4 s). Without it, round 1 compiled them mid-day and the day stood still for seconds. In run 52109532730 (254b547b) the same pictures took 5.1 to 6.4 s; CI's runners vary that much. The hall's own first moving picture in CI is 5.1 to 6.1 s (`appearance`, first-visit.md). A visitor's GPU compiles in a fraction of that.
- **Bytes**: the room's chunk grew from 20,174 to 32,065 B (it is `dist/724.js` now), the hall's `app.js` by about 1.7 kB (the light, the palette, the bench and the beam label split out of the hall's files), no new file and nothing fetched from outside; the page fetched 1,687,322 B before and 1,702,375 B after (the rest of the difference is product-screen's header and words merged in).
- **The largest room stays usable**: the racks, decks, beams, boxes, guards and signs are instanced or merged, so the cost grows with the kinds of part, not the number of shelves; its triangles grew most (the beams with their labels and the wire decks), its draw calls did not.

## What is weak

- **The shelves are the engine's, not the owner's**: bays of 1.2 m, shelves 0.4 m apart from 0.15 m, 0.5 m deep (`floorPlan.js BLOCK`), every product a shoe box of one size. The engine does not know a product's size.
- **Empty at the end**: with nobody refilling and stock equal to what the day orders, the shelves are empty when the last order is packed. A real room has stock left over; the engine does not know how much.
- **No door, no windows, no columns**: the block has none.
- **The cart is a picture**: the engine walks every block picker with a tote; above 8 boxes a trip the figure pushes a trolley the engine does not have, so the trolley may pass through a rack corner when the person turns.
- **The products a visitor keeps beside the file's** (the form's `productsKept`): the count leaves their shelves empty between the file's products, but they have no ids and their slots come from the lab's fill order, which the payload does not carry; they are not drawn.
- **Still poorer than the hall** (CI pictures of 714af16c beside the hall's): the shelves hold few boxes, because the stock is the day's own and nothing is invented; the wire decks shimmer in the distance (alpha-tested mesh, no mipmapped coverage); where the follow view cuts a shelf away its cut is open, a shelf seen from inside; the slab joints barely read from above; there are no columns, dock doors, lamps or office, as the room has none; the first picture comes 2 to 3 s later than the grey room's in CI.
- **Both pages read the key once**: switching the language of the 3D page reloads it without the day.
