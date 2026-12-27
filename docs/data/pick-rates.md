# How fast do people pick, and is our picker one of them?

The form asks "How many order lines does one person pick in an hour?" ([what-to-ask.md](../design/what-to-ask.md)). This page
sets the published answers beside what our simulated picker does, so the page can say whether a number is ordinary, and what
it assumes when the visitor does not know. Read 2026-12-27. Nothing here changes the engine.

**In short.**

- **Picking from shelves, one person, scanner or paper list: 50 to 100 order lines an hour of picking** is what the textbooks,
  the field studies and the one real log we have agree on (table A). Whole-warehouse benchmarks that count everybody in
  picking and shipping give 20 to 35 (table B). The two are not in conflict: they count different hours.
- **Above about 150 an hour for one person over a working day, a source is needed.** 150 to 300 is reported for pick-to-light,
  and for carts that batch a dozen orders of small light items with a scanner. Numbers above 300 come from ten-minute
  student experiments and from the fastest rounds of grocery batch picking; none from a whole day of shoes.
- **Our picker is normal.** The engine as it is (15 s at a shelf, tote of 4) picks **about 72 lines an hour of picking** (63 with
  its breaks) in the room of the form; with a cart of 24, **about 117**. A slow person against a fast one moves that by
  about a fifth either way. Our 15 s at the shelf is ordinary (published 9 to 26 s); the whole line costs 52 s because
  walking, the start of every trip and unloading come on top, and that is what field figures for apparel and shoes show too (40 to 66 s a piece).
- **The default for "I don't know" is the engine's pace, said back as a rate** ("about 72 lines an hour in your room"), not a fixed
  rate: a fixed 72 would make a cart picker slow (section 5). For a small shop picking by paper, slower is more likely (36 to 55 a
  man-hour in the shoe and fashion shops that measured): pace ×1.5, about 50 lines an hour with a tote, and the picking
  work grows by a third to two fifths.

## 1. What is counted

A **line** is one row of an order: one product, in whatever quantity, at one place. A **piece** is one unit. Sources differ in
which they count; each row of the tables says which. The hours differ more:

| Hours | Includes | Typical size of the rate |
|---|---|---|
| hour of picking | the picker's time from the first to the last pick; breaks and waiting counted or not (each row says) | 50 to 100 on shelves |
| hour worked in picking and shipping | everybody in the picking and shipping operation, breaks included | 20 to 35 |
| all labour hour | also receiving, put-away, replenishment, supervisors | about 19 (books) |

Our engine takes its breaks apart: 30 minutes in every 4 hours (about 12 %, `breakRule: due`). The form therefore asks for
**an hour of picking, breaks and other jobs not counted**; a visitor who gives an hour on the job gives about 12 % too low a number, which the page may say.

## 2. Published rates

Rates are lines per person and hour unless the row says pieces. "Breaks and waiting" says whether they are in the hour.
All links read 2026-12-27. Where the author's number is a time, the rate is 3600 / time.

This page copies no data of third parties. Two numbers come from the book by Bartholdi and Hackman and one log is computed here from
their data set: this data courtesy of warehouse-science.com ("Data set 3", J. J. Bartholdi III,
https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html).

### A. Measured in a warehouse

| Source | What was counted | Rate | Breaks and waiting | Link |
|---|---|---|---|---|
| **Bartholdi data set 3, computed here** (`scripts/modelcheck/pick_rate_log.py`) | wholesale: pallet racking, cases to trucks, median 12 units a line; 7,598 picker-days of 109 pickers on 127 days, pickers with 20 or more picks over 2 or more hours; a line is a row of the log, a case and a loose piece alike | **from first to last pick of the day: median 36 (10th to 90th percentile 15 to 56); gaps of 10 min or less only: median 53 (37 to 71)**; 1,264 units an hour | in the first figure; out of the second (a gap over 10 min is taken out; 28 % of the span) | [data set 3](https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html) |
| Batt and Gallino, *Management Science* 2018 | online women's apparel retailer, California; pick cart with laptop, one item per pick, 5-item shipments, 2.4 million picks of 526 workers; the time between two successive picks of one shipment, mean 49.2 s (sd 30.7), bins of about 47 items to search | **73** (from 49.2 s); by experience: **87, 80, 68** (41.3, 45.0, 53.3 s) | out: gaps over 600 s dropped, and the walk between shipments is not in it | [paper](https://business.wisc.edu/wp-content/uploads/2018/01/batt-robert-j-pick-worker-performance.pdf) |
| Maan, TU Delft MSc thesis 2017 (grocery e-commerce, Picnic) | cart of 12 totes (12 orders batched), wrist scanner, rounds of about 140 lines; lines an hour of one pick round from WMS times, head-camera time-and-motion on a sample; 14, 11.1, 9.4 s a line in the slowest, middle and fastest third of rounds (quantity 1, no queue); walking 4 to 5.6 s, reading the scanner 2.3 to 4.2 s a line | **slow third below 223, middle 223 to 296, fast above 296**; most 150 to 400, the top about 471; average of the baseline 256 | not stated (round time) | [thesis](https://repository.tudelft.nl/file/File_c135a240-50f0-451c-9320-51775aec0a83) |
| Klumpp and Loske, *JTAER* 2021 | German food retailer, chilled dairy; picker on a truck, pick-by-voice, rolling containers; 23 pickers, 6,109 batches in a month; "picks" an hour per picker (the paper does not say lines or cases) | mean **307** (49 to 519, sd 67) | not stated | [paper](https://www.mdpi.com/0718-1876/16/4/48) |
| Rožić, Croatian deep-freeze high-rack warehouses (two) | picking on trucks; hand-held terminal: 13.5 s travel and search plus 12.4 s pick a line; voice: 11.5 plus 10.6 s; 13 lines a task | **140** (terminal), **164** (voice); text: "170 an hour, the fastest 200 and more" | not stated | [paper](https://hrcak.srce.hr/file/300965) |
| Gao, Finnish bachelor thesis 2018 (spare parts and others, zones) | WMS: 581,012 lines in 254 days and 73 picking labour hours a day: **31.3 lines per labour hour**; April 2018 time a line from WMS timestamps: average 1 min 50 s, fastest 43 s, slowest over 3.5 min | **31** (day), **33** (from 110 s), fastest picker **84** | day figure: hours of picking work as logged ("real working time"); breaks not stated | [thesis](https://theseus.fi/handle/10024/155094) |
| Japanese apparel e-commerce centre (logistics association essay 2018) | about 80 workers, 6,000 orders and 17,500 pieces a day, one piece a line; observed times a piece: 40 s (3 pieces, order picking), 66 s with shoes (4 pieces), 20 s (25 single-line orders collected); search on arrival 6.8 s apparel, 28.9 s shoes; work sampling: picking 43.6 % of the time. The essay's own day: 17,500 pieces in 202 picking labour hours | **55 to 90** from the three observed times; **87** for the day (the essay's estimate of seconds, not a time sheet) | the day's hours are labour hours of picking as the essay planned them | [essay](https://www.logistics.or.jp/pdf/education/2018/ronbun2.pdf) |
| Footwear trading company, Peru (bachelor thesis 2025) | pieces a man-hour, before and after WMS and lean work; "the standard of the sector" given as 50 | **36**, after **53** (pieces) | not stated (abstract only: the full text is closed) | [thesis](https://hdl.handle.net/10757/685082) |
| Fashion retail warehouse, Myanmar (Myint Oo and Sukhotu 2024) | paper lists, no trolley or scanner; "units picked per hour = units picked / total hours worked"; goal after the change | **50** (pieces), goal **80** | in (total hours worked) | [paper](https://jscm.au.edu/index.php/jscm/article/view/229) |

### B. Textbooks and surveys

| Source | What was counted | Rate | Breaks and waiting | Link |
|---|---|---|---|---|
| Bartholdi and Hackman, *Warehouse & Distribution Science* 0.98.1 (2019) | "a typical pick rate from bin shelving"; flow rack with pick-to-light; the picker's time: travel 55 %, search 15 %, extracting 10 %, paperwork and other 20 % | **50 to 100** picks a person-hour; pick-to-light **150 to 500** "but this varies widely" | not said | [book](https://www.warehouse-science.com/book/editions/wh-sci-0.98.1.pdf) |
| WERC, *DC Measures* 2015, the primary table | survey of WERC members and *DC Velocity* readers: lines picked and shipped / hours worked in the picking and shipping operation; quintiles | median **35**; below 14.4, 14.4 to 25, 25 to 44.5, 44.5 to 70.6, above 70.6 | in (everybody's hours in picking and shipping) | [WERCwatch spring 2015](https://www.tsquaredlogistics.com/wp-content/uploads/2016/01/WERCWatch-Spring-2015.pdf) |
| WERC 2016, as printed by a named consultant | the same measure; 315 answers, 88 % American | below 12; median **32**; best fifth 65 and over | in | [Richards 2017](https://warehousinglogisticsinternational.com/warehouse-kpi-blog-by-gwynne-richards/) |
| BISG benchmarking of book warehouses (McGinnis, Johnson, Villarreal, Georgia Tech 2006) | 25 warehouses, lines per **all** labour hour (direct and indirect), mostly broken-case lines | average **19**; 80 % between 10 and 25; one at 55 | in, and every other job | [report](https://repository.gatech.edu/server/api/core/bitstreams/39e92663-fde0-420e-937f-256ef3adc37d/content) |

### C. Experiments with people (not warehouses)

| Source | What was counted | Rate | Breaks and waiting | Link |
|---|---|---|---|---|
| de Vries, de Koster and Stam, *IJPR* 2016 | 101 students, 10 minutes of real picking of orders with 8.4 lines, 1 to 2 units a line, very short aisles; lines in 10 minutes: hand-held terminal 40.2, voice 45.1, paper 51.2, pick-to-light zones 62.0, zones on paper 39.7 | **241, 270, 307, 372, 238** | none: ten minutes of work | doi:10.1080/00207543.2015.1064184 |
| Sgarbossa, Glock, Grosse, Calzavara, de Koster, *IJOPM* 2022 | library, lists of 10 lines, one unit a line, students; 17.9 to 21.9 s a line on average, 25.6 to 30.4 s in the first rounds | **165 to 200**, first rounds 118 to 141 | none | doi:10.1108/ijopm-11-2021-0730 |

### D. Claims, listed apart (vendors, consultants, assumptions of a paper)

None of these says what was counted or where; they are what a visitor may have read.

| Source | Claim | Link |
|---|---|---|
| MWPVL (a named consultancy), slide deck 2016 | piece-pick distribution centres: bins 60 to 100 lines an hour (engineered standard 75), lower racks 50 to 75, pick-to-light 100 to 250; a fixed pick place saves about 5.75 s a pick | [deck](https://www.mwpvl.com/MWPVL_International_-_Options_to_Improve_Productivity_at_Your_Piece_Pick_Distribution_Center.pdf) |
| Cisco-Eagle (racking vendor) blog 2014, quoting the engineering firm Carter and Burgess | piece pick from carton flow rack: 184 lines paper, 260 pick-to-light; carousel pod 300; voice case picking 600 lines; repeated by other vendors' blogs | [blog](https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity/) |
| Burinskienė and Lerher, *Processes* 2021 (inputs of a simulation of a retail warehouse, not measured) | single-order picking 60 lines an hour of work; batch retrieval 300 plus sorting 120 | doi:10.3390/pr9061061 |

### Where the numbers disagree, side by side

- **Same hour, different hours.** 307 and 36 for pickers who are both "picking in a warehouse": Klumpp counts picks on a truck
  in a batch of a rolling container, Bartholdi's log counts lines of a wholesale day with breaks and waiting, and a line there holds a median of
  12 units. WERC's 32 and Gao's 31 count all hours of the operation; Batt's 73 counts gaps of at most ten minutes.
- **One kind of shop, two answers.** Apparel by cart with a laptop (Batt): 68 to 87. Apparel and shoes in a Japanese centre: 40 s
  a piece multi-line (90 an hour), 66 s with shoes (55 an hour); 3600 / 20 s for collected single-line orders is 180.
  Shoe companies that give a man-hour: 36 to 53 pieces.
- **Lab against field.** Paper, a terminal or voice in a ten-minute lab run: 240 to 307; the same kinds of warehouse in
  the field: 50 to 170. The lab has aisles a few metres long, no search, no queue, no tiredness.
- **Vendor rates** (184 to 600) are above every measured whole day except grocery batch rounds; they are for flow racks and pick faces chosen for speed.

## 3. Our picker

`node scripts/pick_pace.js` (about 30 s, one process). One picker and two packers, every order of the day there from the first
minute, nothing refilled; the room of what-to-ask.md (6 aisles of 7.2 m, 1.5 m clear, one shelf), filled with the file's own
products by the rule "scattered" as the page fills it; the engine as it is: 15 s a visit (with the engine's 9.5 % interruptions of
a median 44 s), 1.2 m/s. Four hours of work, 5 seeds (another seed is another person: the engine draws the pace of each picker
with a spread of ±10 %, cut at ±20 %). Lines are rows of the day's file; the engine counts pieces, and the rows follow by the file's ratio.

| Order file (rows of its largest day) | tote of 4 | cart of 24 |
|---|---|---|
| `webshop` (119; done in 2.2 h and 1.6 h, so the break rule does not show a full shift) | 56 (45 to 62) | 74 (59 to 84) |
| `single_lines` (400) | 59 (47 to 64) | 70 (56 to 78) |
| `long_orders` (696) | 63 (51 to 72) | 100 (80 to 117) |
| `morning_peak` (1,030) | 58 (47 to 65) | 93 (72 to 107) |
| `footwear-2023-01-12` (1,574) | 73 (54 to 84) | 146 (102 to 174) |
| **mean of the four full windows** | **63 with breaks, 72 without** | **102 with breaks, 117 without** |

Mean over 5 seeds, range in brackets, lines per hour from the first to the last pick. "Without" takes the engine's break seconds out.

**Where a line's time goes** (tote of 4, mean of all runs; seconds a line, 61 with breaks, 52 without):
search 8.0, touch and scan 7.8, walking 13.0, **start of the trip 13.3**, other 10.3 (interruptions, the rest of the visit, unloading at the
table), breaks 8.9. With a cart of 24: walking 5.4, search 7.4, touch and scan 7.4, start of the trip 6.0, other 9.1: 35 s without breaks.
The 15 s a visit are search plus touch plus scan; the setup of every trip (60 to 150 s scaled by the trip's length, `dispatch.js`), the
walk back and the unloading are charged **per trip**, so a bigger carrier lowers the seconds a line without making any visit faster.

**What this means for the pace rule.** Lines an hour are not 3600 / seconds a visit. At 15 s a visit a line costs 52 s. An
owner's rate has to be turned into seconds a visit by running the room (or by this table), not by dividing:

| Pace (every pick, setup and unloading ×k; walking not touched) | tote of 4, lines an hour without breaks | cart of 24 |
|---|---|---|
| ×0.5 (7.5 s a visit) | 113 | 261 |
| ×0.75 | 88 | 152 |
| **×1 (the engine)** | **72** | **117** |
| ×1.2 | 63 | 98 |
| ×1.5 | 53 | 80 |
| ×2 (30 s) | 42 | 61 |
| ×3 | 30 | 42 |

Mean over the four files of a full window and 5 seeds (`node scripts/pick_pace.js --slow k`).

**Is it slow, normal or fast?**

| Compared with | Ours | Verdict |
|---|---|---|
| picking from shelves, one person: textbook 50 to 100; consultancy 60 to 100; Batt 68 to 87; Bartholdi log, gaps of 10 min or less, 37 to 71 (median 53) | tote 72 without breaks | **normal**, in the upper half |
| the same with breaks and waiting in: Bartholdi log from first to last pick, median 36 (15 to 56); WERC 32 to 35 (everybody's hours) | tote 63 with breaks | **fast**, as it has no waiting for work and no other jobs; the engine's picker never has anything but picking |
| shoe and fashion shops that gave a man-hour: Peru 36 to 53, Myanmar 50, Japanese centre 55 to 87 | tote 63 to 72 | **fast for a small shop, normal for the Japanese centre** |
| cart of 12 totes, scanner, small light items: Picnic 223 to 296 (a third each below and above) | cart 102 to 117 | **slow**; groceries are lighter, 6 to 14 s a line altogether, and the Picnic cart carries 12 orders, ours 24 shoe boxes |

Is the 15 s wrong? No: it is a median of a shoe warehouse and the published 9 to 26 s at the shelf bracket it (Picnic 9 to 14 s
a whole line, Rožić 12 s picking, Sgarbossa 18 to 22 s, Batt 41 to 53 s with search in 47-item bins). The 9.5 % interruptions with a median of 44 s
add about 4 s a visit or more and are in the "other" above. What is not measured is the **trip** (setup 60 to 150 s, unload 6.5 s a
tote): the engine's numbers there come from the pilot, not from a log, and they are the largest piece of a line after the shelf.

## 4. What the page can say

Per hour of picking, one person, a working-day average; breaks and other jobs not counted.

**If the visitor does not know:** keep the engine's pace, and say what it comes to in his room: tote of 4 about 70, cart of 24
about 115 lines an hour (the number is read off the room, as the table shows; it differs with the file, from 66 to 83 and from 80 to 167).
This is a normal rate for picking from shelves. The default must not be a fixed number of lines an hour: the same pace gives a cart
picker 117 and a tote picker 72, and a fixed 72 would make the cart picker slower than the form promised.

**If the shop is small and picks by paper** (no scanner, no cart, a person walks back with the pieces), pace ×1.5 fits better: about 50 lines an
hour with a tote, 80 with a cart. The shops that gave a man-hour are at 36 to 55. How the samples move (4 pickers, 4 packers,
the minute of the last pick, mean of 3 seeds, tote of 4):

| | pace ×1 | ×1.2 | ×1.5 | ×2 |
|---|---|---|---|---|
| `webshop` | 31.9 min | 37.0 (+16 %) | 42.1 (+32 %) | 50.6 (+59 %) |
| `single_lines` | 108.3 | 120.2 (+11 %) | 138.4 (+28 %) | 167.3 (+54 %) |
| `long_orders` | 161.3 | 191.5 (+19 %) | 232.3 (+44 %) | 284.6 (+76 %) |
| `morning_peak` | 272.4 | 312.3 (+15 %) | 370.4 (+36 %) | 462.7 (+70 %) |

With a cart of 24 the same pace (×1.5) moves the picking work by +30 to +45 % (`webshop` +39, `single_lines` +30, `long_orders` +43, `morning_peak` +45). The crew follows the work: a crew of 5 pickers
would be about 7 at ×1.5, and `long_orders` (7 pickers now) would be past the engine's limit of 8.
**Recommendation: keep ×1 as the default** (it is measured in a shoe warehouse and sits in the normal range) **and offer ×1.5 as the
suggestion when the visitor says his shop is small and the lists are on paper**; the answer should say the crew grows by about a third.

**When to ask back** (per hour of picking, a working-day average, one person). The numbers are limits of what was measured:

| Visitor says | Ask back above | Why |
|---|---|---|
| a basket or tote, one order at a time, picking from shelves (or a tote of up to 8 boxes) | **150** | shelves: 50 to 100 (textbook, field); 150 only with pick-to-light or very short aisles; 300 with a basket "is more than anybody has measured" over a day: the 241 to 372 are ten-minute student runs |
| a cart with many orders on it (12 or more totes, or more than 8 boxes) | **300** | the fastest third of grocery rounds is above 296, the top about 471; the engine itself reaches 261 at a visit of 7.5 s |
| anything | **500** | no whole day over 307 was found; the highest single batch 519 |
| anything | below **15** | the lowest published fifth is 12 to 14, but that counts everybody in picking and shipping; ask whether it is per hour of picking |

**One sentence each** (`{n}` is the visitor's number, `{pace}` the lines an hour of the engine's default in his room):

- **Default, English:** "If you don't know, we use the pace measured in a real shoe warehouse: about 15 seconds at a shelf, which comes to about {pace} order lines an hour of picking in your room. Shops that measured theirs report 50 to 100 for picking from shelves, so this is an ordinary pace; tell us if your people are slower or faster."
- **Default, Korean:** "모르시면 실제 신발 창고에서 잰 속도(선반 앞에서 약 15초)를 씁니다. 이 방에서는 피킹하는 한 시간에 주문 줄 약 {pace}개입니다. 직접 잰 곳들은 선반에서 꺼내는 일을 시간당 50~100줄로 보고하니 보통 속도이며, 더 느리거나 빠르면 알려 주세요."
- **Ask back, English:** "{n} order lines an hour for one person over a working day is more than we found anyone measuring ({limit}). Is that for an hour of picking only, without breaks and other jobs? Or for the whole team, or for a short stretch?"
- **Ask back, Korean:** "한 사람이 하루 동안 한 시간에 주문 줄 {n}개는 지금까지 잰 값({limit}개)보다 큽니다. 휴식과 다른 일을 뺀 피킹 시간 기준인가요, 아니면 팀 전체나 짧은 시간만 잰 값인가요?"
- **Ask back, low, English:** "{n} order lines an hour is lower than most warehouses report even when everybody's hours are counted. Is it per hour of picking, or per hour of everyone in the warehouse?"
- **Ask back, low, Korean:** "한 시간에 주문 줄 {n}개는 창고 전체 인원의 시간으로 나눈 값보다도 낮은 편입니다. 피킹만 한 시간 기준인가요, 창고 전체 인원 기준인가요?"
- **Small shop, English:** "For a small shop that picks from paper lists we assume about 50 order lines an hour with a tote (the shoe and fashion shops that measured report 36 to 55); the crew then comes out about a third larger than at the default pace."
- **Small shop, Korean:** "종이 목록으로 피킹하는 작은 가게는 바구니 기준 시간당 약 50줄로 봅니다(재 본 신발·패션 창고는 36~55개). 그러면 기본 속도일 때보다 인원이 약 3분의 1 늘어납니다."

`{limit}` is "50 to 100" for the tote, "up to 300" for the cart, "500" for anything above that.

## 5. What this does not settle

- Our rate is the engine's, one person against all orders at once; the field figures are crews with queues for work, changing tasks and
  tiredness. Where the field counts the picker's hours from first to last pick, breaks and waiting included (36), the engine is faster
  (63) because its picker has no other job and never waits for work.
- Bartholdi's log is one wholesale warehouse of cases and pieces; Batt's is one retailer; the shoe numbers are theses with the full
  text closed or an essay with estimates. No source here counts shoes with a tote of 4. There are no field figures for a
  **cart of 24 shoe boxes**; our 117 is the engine's, not a measurement.
- The footwear dataset of this repository carries wave times only, no picker, so no rate comes from it; SmartWMS has no picker or
  clock ([unit-time.md](unit-time.md)); the UCI online-retail files have orders only. `columns.csv` and `refused.csv` in `src/ask/examples`
  are two-line files made to show the reader and were not run.
- The range over seeds in section 3 is mostly "a slow person against a fast one" (±20 %), not a measure of luck.
- Setup 60 to 150 s a trip and unloading 6.5 s a tote are the engine's, from the pilot; they carry about a fifth of the seconds
  of a line with a tote. A log with trip starts would settle them ([model-check.md](model-check.md)).
