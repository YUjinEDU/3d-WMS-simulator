# Yard and dock

The ground outside the hall, and how trucks drive over it. The CAD plan of the dataset gives the hall and three dock doors in
the east wall, nothing outside. The yard is a plan of our own (C) from the figures below. Code: `src/core/sim/yard/site.js` (where things are),
`drive.js` (how a truck moves), `subsystems/yardTrucks.js` (when; only in the packing flow `line`, [packing-line.md](packing-line.md)).
Tests: `scripts/test_yard.js` (ways), `scripts/test_packing_line.js` (one truck on the move, loading only at the door).

Grades: **A** law, standard, manufacturer; **B** industry guide, vendor; **C** inference or our own choice.

## Plan

Metres, x east, z south, from the CAD hall (east wall x 42.05, doors at z -20.28, -14.01, -7.74). The yard lies 1.2 m below the hall floor.

| What | Where | Why |
|---|---|---|
| Paved yard | x 42.05-78.05 (36 m deep), z -65.3 to 54.1 | 36.6 m is the usual apron for a 40 ft container truck: [Kelley](https://www.kelleydocksolutions.com/documents/dock-levelers/hydraulic-dock-levelers/hp-series-hydraulic-dock-leveler/Kelley_Dock_Planning_Standards.pdf), [UFC 4-440-01](https://legacy.wbdg.org/FFC/DOD/UFC/ufc_4_440_01_2014_c1.pdf), B |
| Dock height | 1.2 | Korea 1.1-1.3: [acode](https://www.acode-architects.com/news/changgo-mulryu-geonchuk/), B |
| Lane past the doors | x 62.05, northbound | wall on the driver's left, so that they back in to the side they can see; counter-clockwise round the building: Kelley, [Nova](https://www.novalocks.com/design-the-site/), B |
| Gate in | z 29.1, opening 13 m | drive in forwards, never back off the road, B. Wider than the 10 m of the Korean rule for driveways, for the swing of a container truck, C |
| Gate out | z -56.3, opening 12 m | one-way yard, C |
| Waiting bays | two, x 70.05 and 74.05, z -2.9 to 15.1 | clear of the manoeuvring area, B. Drawn, not used by the simulator |
| Gate house, car park | (76, 40.6); x 46-71, z 40-51, with its own gate | people and cars away from the trucks: [Planning Labs](https://planninglabs.co.uk/blog/swept-paths-articulated-vehicle-loading-dock), B |
| Public road | x 82.6-100.1, z -265 to 254 | two lanes each way and one to slow down in, C. It runs 200 m past the yard at both ends, so that trucks come and go out of sight |

## Trucks

| Kind | Door | L x W | Turning | Load | Source |
|---|---|---|---|---|---|
| `container`: tractor and 40 ft container | A, goods in | 16.65 x 2.5, hitch to axle 8.9 | trailer 7.5 m | what was ordered | [Hyundai](https://www.hyundai.com/ccontents/carmng/CP00000006/xcient-2026-07-catalog.pdf), [M-HiTec](http://www.m-hitec.com/sub/product.html?p4-3=), A; legal limit 16.7 m: [rule on vehicles](https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1027441679), A |
| `wing11`: 11 t wing body | B, pallets | 12.0 x 2.5, wheelbase 6.5 | rear axle 9 m, outer front wheel 11.95 m | 16 pallets, two abreast | [dabori](https://dabori.co.kr/special-vehicle/11ton-wingbody/), B; legal limits 13 m long and 12 m for the outer front wheel, A |
| `box5`: 5 t box | C, parcel cages | 8.7 x 2.4, wheelbase 4.9 | rear axle 7.5 m | 10 places | [JK Logis](https://jklogis.kr/theme/twobincs/sub02/sub03.php), B |

No manufacturer gives a turning radius; those are ours (C), inside the law. The trailer follows its hitch, also in reverse. Its steering is worked out from the path of its last axle.

## A visit

| Phase | Time | |
|---|---|---|
| `called` | until the yard is free | trucks queue in the order of asking. The container has a notice of up to 2 min, 5 min more when late (C) |
| `in` | container 134 s, wing body 123 s, box 119 s | along the road at 8 m/s, in the yard 2.8 m/s ([10 km/h](https://www.dhl.com/content/dam/dhl/global/dhl-freight/documents/posted-documents/de-freight-asiv-en.pdf), B), 6 s to look, back at 0.8 m/s, the last metres 0.3 m/s |
| `docked` | 45 s | brakes, papers, leveller (C) |
| `work` | as long as it takes | loading or unloading |
| `closing` | 45 s | doors, seal, signature (C) |
| `leaving` | until the yard is free | |
| `out` | container 90 s, wing body and box 84 s | to the end of the road. An order ships when this begins |

**One truck moves at a time.** No source says so for a yard of this size; it is the simplest rule under which nobody has to be modelled who
gives way (C). Runs of 4 h had 22-32 movements, which is 10-15 minutes of each hour.
No source gives a typical time to dock. Ours has 25-45 s of reversing and 6 s to look, where drivers are advised to get out and look
[60-90 s](https://www.mdxline.com/blog/truck-driver-backing-techniques-how-to-master-the-most-stressful-skill-in-trucki); so it is a quick driver.

The state holds kind, door, phase and when it began. Where a truck is follows from that and is worked out by whoever draws it
(`driveIn(...).pose(seconds)`, `driveOut(...)`), so nothing about poses is stored per tick.

## Left out

Queues on the road, waiting bays in use, a weighbridge, people walking in the yard, chocks and dock signals as rules, small vans at yard level (their
floor is 0.8 m, a dock is 1.2 m: they would need a ramp).
