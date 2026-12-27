# Aisle width: when may a picker enter, work beside, and pass?

Design note for outside review, **no code**. Why: the model check against a real pick log
(`docs/data/model-check.md`) found that in the real warehouse entering an aisle where somebody works costs nothing
(−0.9%), while the model makes the newcomer wait about 50 s, and keeps its pickers out of each other's aisles (they
share one a third to a half as often as chance; the real pickers slightly more often than chance). The model has one
aisle: 1.47 m clear, a 1.20 × 0.66 m trolley, no passing. This page says what in the engine causes that, what is known
about people passing in aisles of 1.2 to 3 m, and proposes small steps, each with a test.

Marks: **[source]** a quoted, linked source; **[ours]** measured in this repository; **[guess]** our assumption,
to be reviewed.

## 1. What the engine does today

| Rule | Where | Effect |
|---|---|---|
| Aisle cells of 1.5 m; aisles 1.47 m clear, "narrow single-file, NO passing" | `src/core/footwear/TrafficGrid.js` header, rule 1 | Inside an aisle a picker follows; nobody overtakes |
| **One-way aisle lock.** A second picker with a trolley may join only if both walk straight through in the same direction (`mayJoin`: mode `traverse`, same `dir`). A picker who turns back inside (`uturn`, i.e. works and leaves the way it came) holds the aisle alone | `TrafficGrid.mayJoin`, `claimAisle`, rule 2 | Everybody else waits at the mouth until the aisle is empty |
| **Arrival-order queue at the mouth.** `mayNotEnter` returns "aisle busy" or "aisle queue"; only the head of the queue enters | `TrafficGrid.mayNotEnter` (rule F) | The 43 s of waiting per entering step the model check measured in the engine's own record |
| Exempt: a picker **without a trolley**, and a picker passing in front of the packing tables | `mayNotEnter`: `if (!hasTrolley \|\| passing) return null` | A person on foot is not held at the mouth; only bodies keep apart |
| Forklifts: nobody enters an aisle with a truck working in or waiting for it, and the reverse | rule 3 | Kept in every proposal below |
| Who works in front of the last row (`R:9`, one rack side) waits for a free place | `placeTaken` | Pick-face blocking: the one kind of blocking wide aisles also have |
| Bodies and trolleys never overlap; a step into somebody is not taken | `routeStep.keepOff`, `rackClearance.js` (body radius 0.28 m, trolley half width 0.33 m) | Kept |
| **Opt-in passing** (`moveRule: autonomous`): an aisle counts as two lanes when every segment between two known rack faces is at least `TWO_LANES` = 4 × 0.33 + 0.88 = **2.20 m** wide (two trolleys, 0.15 m to each rack, 0.30 m between, 0.28 m for a person reaching out; graded C in the code). In today's layout only `L:9` (about 2.94 m) qualifies | `movement/space.js` `measureAisles`, `movement/autonomy.js`, `docs/sim/autonomous-movement-ko.md` | Passing exists, but only there, only in that rule, and aisle width cannot be entered |

So the 50 s is not a property of people in narrow aisles in general; it is the one-way lock plus the queue, which
apply to every trolley picker in every aisle below 2.2 m, whatever the real width.

## 2. What is known

**Narrow against wide aisles in order picking.** The literature treats them as two systems. In a narrow aisle pickers
cannot pass, so one picker waits behind another until the first finishes its pick; Hong, Johnson and Peters describe
"a blocking pick location" where "picker #2 is not able to pass picker #1", and find that congestion is not an issue in
cross aisles **[source]** ([Hong, Johnson, Peters 2010, IMHRC](https://digitalcommons.georgiasouthern.edu/pmhr_2010/27);
narrow-aisle analysis also in [Gue, Meller, Skufca 2006, IIE Transactions 38(10)](https://lin-web.clarkson.edu/~jskufca/aislesk.pdf)).
In a wide aisle pickers pass each other and are blocked only at the same pick face; Parikh and Meller model exactly that
and report less blocking than in a narrow aisle when one SKU is picked per face **[source]**
([Parikh and Meller 2009, IIE Transactions 41(3)](https://ideas.repec.org/a/taf/uiiexx/v41y2009i3p232-246.html)).
The real log fits the wide-aisle picture: a cost when somebody is within a few bays (+9%), little in the aisle as a
whole (+4%), none at the mouth **[ours]**. Its aisle width is not known.

**How much room people need.** No source we found gives "pass at width W" for an aisle between racks. What there is:

| Width | What it allows | Source |
|---|---|---|
| 0.50 × 0.60 m | Body ellipse for design (FHWA; about Fruin's 1971 ellipse) | **[source]** [FHWA-RD-98-107, section 2](https://www.fhwa.dot.gov/publications/research/safety/pedbike/98107/section2.cfm) |
| 0.52–0.54 m | p5 of the centre-to-centre distance when two unloaded walkers pass in an open room | **[ours]** THÖR tracks, `docs/sim/calibration.md` section 3 ([THÖR, Zenodo 3382145](https://zenodo.org/records/3382145)) |
| 0.915 m (36 in) | Minimum clear width of an accessible walking surface; also a minimum retail aisle in Massachusetts | **[source]** [2010 ADA Standards 403.5.1](https://www.access-board.gov/ada/chapter/ch04/); [521 CMR 7.3](https://regulations.justia.com/states/massachusetts/521-cmr/title-521-cmr-7/section-7-3) |
| 1.525 m (60 in) | Passing space for two wheelchairs | **[source]** [2010 ADA Standards 403.5.3](https://www.access-board.gov/ada/chapter/ch04/) |
| 1.8 m | Two wheelchairs pass; often quoted as the least for two shopping carts | **[source]** [Australian disability guidance](https://australiandisabilitynetwork.org.au/DFD/dfd-06-07-continuous-accessible-path-of-travel.html); retail figure from secondary guides, not verified |
| 2.0 m | Counterflow corridor where 67 people formed lanes and passed | **[source]** [Kretz et al. 2006, J. Stat. Mech. P10001](https://arxiv.org/abs/cond-mat/0609691) |
| width of two loads + 1.4 m | Two-way traffic aisle for handling trucks (French industrial guidance) | **[source]** [Techniques de l'Ingénieur](https://www.techniques-ingenieur.fr/en/resources/article/ti082/industrial-trucks-a9201/v1/width-of-circulation-and-stacking-aisles-9), summary only |
| equipment + 3 ft (0.9 m), min 4 ft | Old OSHA recommendation for aisles with mechanical handling, later withdrawn; the rule itself says only "sufficient safe clearances" | **[source]** [OSHA letter 1972-05-15](https://osha.gov/laws-regs/standardinterpretations/1972-05-15), [OSHA standards index for 1910.22, which links 1910.176(a)](https://www.osha.gov/laws-regs/interlinking/standards/1910.22) |

**Public tracks.** THÖR (open room, no racks) gives passing distances of unloaded walkers **[ours]**. CorVS (a real
warehouse, ceiling cameras, 463 tracks of 28 workers in one hour; [Zenodo 17745683](https://zenodo.org/records/17745683),
[arXiv 2510.26369](https://arxiv.org/abs/2510.26369)) has people in real aisles, but nobody has yet counted passings in
it by aisle width; that is step 6 below. We found no public track of two pickers with carts meeting in a rack aisle.

## 3. Thresholds proposed

All widths are clear widths between rack faces (or shelf faces), at hip height. **Every number in this table is a
[guess]** built from the sources above, for review:

| Who meets whom | Single file (wait or back out) | May enter and work beside (no passing) | May pass |
|---|---|---|---|
| Two people with 0.66 m trolleys (today's model) | below 1.5 m | from **1.5 m**: room for one trolley and a person beside it (0.66 + 0.15 + 0.60), so two can work at different faces and wait for each other only at the same place; they cannot get past each other | from **2.2 m** (`TWO_LANES`, today's opt-in rule) |
| A person on foot and a person with a trolley | below 1.2 m | from 1.2 m | from **1.5 m** (0.66 + 0.15 + 0.60 body + clearance; about ADA's 1.525 m passing space) |
| Two people with a tote or basket in hand (no cart) | below 0.9 m | from 0.9 m (ADA minimum route; one stands into the shelf) | from **1.2 m** (two body ellipses of 0.6 m; THÖR passes at 0.52–0.54 m centre to centre in the open) |
| Two people with small shop carts (about 0.5 m wide) | below 1.2 m | from 1.2 m | from **1.8 m** (the two-cart retail figure) |

"Work beside" means: the newcomer may enter while somebody works in the aisle; the two keep apart by the body rules
already in force, and the only wait is for the same place (pick-face blocking, as `placeTaken` already does at the last
row). It replaces the one-way lock and the mouth queue, not the body rules or the forklift rule.

**An ordinary small shop** (shelf aisles 0.9 to 1.5 m, a person with a tote or a small cart, no 1.2 m trolley): by the
table, people on foot with a tote work beside each other from 0.9 m and pass from 1.2 m; with a small cart they work
beside from 1.2 m and pass from 1.8 m. So in most small shops there should be **no lock at the aisle mouth**: people
enter, step aside or wait a few seconds at the same shelf. The narrow-aisle lock of today's model would overstate their
crowding. [guess, to be checked by step 6]

## 4. Steps, each with a test

Each step leaves the default (1.47 m, trolley) exactly as it is: `npm run test:golden` byte-identical at every step.

1. **Width as an input, nothing else.** The warehouse form (`lab/lib/layout.js`, product point 3) takes the clear aisle
   width and the carrier (trolley, small cart, tote); the engine records it. *Test:* goldens unchanged; a layout with
   1.47 m and trolley gives the same state digest as today; the width appears in the answer's list of assumptions.
2. **Say it.** Every People and Why answer names the width and carrier rule in force (product rule 2). *Test:* lab test
   that the assumption line is present and changes with the input.
3. **Work beside.** When the clear width is at least the "work beside" value for the carrier, `mayNotEnter` no longer
   returns "aisle busy" or "aisle queue" for another picker inside; `placeTaken`-style waiting for the same place stays.
   *Tests:* (a) a fixture of two pickers entering one aisle from both ends at 1.6 m: both enter, nobody waits at the mouth;
   (b) the collision gate (`audit_trolley_collisions.js --gate`) and quick liveness on layouts of 1.5, 1.8 and 2.2 m;
   (c) the model check's Q3b on such a run: the cost of entering an occupied aisle should fall from about +58% towards
   the log's 0, and its Q3c sharing ratio should rise towards 1. These are predictions to test, not targets to tune.
4. **Pass.** At or above the "pass" value, use the two-lane behaviour of `moveRule: autonomous` (now only `L:9`) for every
   aisle whose measured width (`measureAisles`) qualifies, and for the carrier's own lane width instead of
   `TWO_LANES`. *Tests:* the existing two-lane tests of `L:9` on a layout whose aisles are all 2.4 m; collision gate;
   liveness seeds 1–6; following and passing counted per aisle.
5. **Tote and small cart.** A picker carrying a tote has the body radius only; a small cart its own size. Below "work
   beside" such people go single file without a mouth lock (as people on foot already do: `!hasTrolley`). *Tests:*
   fixtures at 0.9, 1.2 and 1.5 m with two and three people; no overlap; time lost per meeting reported.
6. **Check against tracks before trusting the numbers.** On CorVS: aisle widths from the floor video (0.01 m per pixel),
   then the share of meetings in an aisle that end in a pass, by width; on the real pick log: nothing more can be said
   without widths. *Test:* the thresholds of section 3 are kept, moved or dropped by what the tracks show, and this page
   says which.

## 5. Open questions for the reviewer

- Are the thresholds of section 3 reasonable, and is there a source we missed that gives passing by aisle width with carts?
- Should "work beside" in a narrow aisle with trolleys (1.5 to 2.2 m) allow a picker to turn back inside while another
  works, or does turning a 1.20 m trolley need the aisle to itself?
- Does a person reaching into a shelf (about 0.3 m more) change the passing widths for shops?
- The real log's warehouse looks like pallet case picking (inference from its SKU master), so its aisles were probably
  wide. If they were narrow, the engine's lock would be wrong even for narrow aisles; that would change step 3.
