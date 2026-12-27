# Outside review of the tote crowding experiment

**Verdict.** Use free passing at 0 s as a stated estimate for shops where tote
pickers can pass freely. Section 9 supports dropping the 2 s charge in its test
cases. It leaves the wait-free staffing estimate unvalidated for narrow, busy
shops. Keep a way to assess aisle blocking before covering those shops or
promising to explain their delays.

## 1. Does the original rule support charge 0?

**Yes for the rule. No for treating the 36 cases as independent evidence.**
The 90% threshold was in cf5a51a. Free +2 agrees in 34/36 cases, including
28/28 deadlines and 6/8 knees. The later minimum of six deadline cases is met,
and the later exclusion drops zero cases (layout-study.md:780-801, 879-893).

The cases reuse three seeds and crew finish curves from eight cells built
from just two synthetic days. Four layouts per day still share its arrivals.
Each deadline is a midpoint selected where free 0 already shows a gap of at
least five minutes. That leaves the faster crew some headroom and skips small
gaps where an owner's actual cutoff can still lie (crowd_answer.js:79-104).
On the busy day, crews of five or more in the free arms finish around minute
240 against the last arrival at 236. Agreement there mainly shows that these
crews catch up with arrivals. The two-minute last-pick-to-pack gap does not
establish that picker capacity determines the finish (layout-study.md:822-826).
Read 34/36 as a count on this test grid. It gives no confidence level or
agreement rate for future customers.

## 2. Did anything change after results were seen that favors the conclusion?

**Yes in effect. Cannot tell whether outcomes drove the changes.** The original
rule (cf5a51a) predates the disclosed smoke run. Item 5 (66f468d) came after the
smoke output was read, during the full run. Its denominator changes had no
effect on the reported cases. The within-tick order fix (1ed801f) is justified
by the independent position count, and the reported rerun raises three-arm
agreement from 33/36 to 34/36. Both clear 90% (layout-study.md:828-837,
941-943, test_tote_free.js:40-52, 110-114).

The eight-seed follow-up selected the two disputed knees outside the written
deadline trigger. Both knees then agreed, but +6 needed five instead of four
at the 283-minute cutoff and the three-arm count was 7/8, below 90%.
Single file did not get that follow-up. The +2 follow-up agreed in 8/8
(layout-study.md:800-801, 836-837, 902-912).

## 3. Is a finish time alone honest?

**No.** Section 9 reports seven of 60 comparable finishes beyond the study's
own materiality threshold under +6, all for crews of three or four on the
busy day (layout-study.md:895-900). The displayed means alone show crew three
going from 301 to 331 minutes in the 4 x 6, 1.8 m cell (863-865). These are
sensitivity results under a modeled charge. The product promises comparisons
and ranges, and the large-site log does not calibrate small-shop delays
(product.md:21-24, 39-42, layout-study.md:813-816).

> These finish estimates assume tote pickers can pass without waiting, so busy or narrow aisles where pickers get in each other's way may take longer or require more people.

## 4. Can free passing give too low a crew, and can the tool see the risk?

**Yes in the model. Cannot tell where real shops cross that boundary.**
On the busy file (260 orders over 238 timestamp minutes, about 66 per hour),
four aisles with six bays and 1.8 m clearance needed four pickers at minute
283 under free 0 and five under +6 in the eight-seed follow-up
(morning_peak.csv, layout-study.md:902-908). The study gives no busiest-aisle
pick share for that cell.

A shop to flag would have four aisles, four or five pickers, about 65 orders
per hour at four shelf visits per order, and 75% of visits in one 1.2 m aisle
where staff admit only one picker at a time. That is 195 visits per hour in
one aisle. If it is occupied for even 20 seconds per visit on average, it
can serve at most 180 per hour. The backlog grows, including with extra
pickers under the same rules. Treat this as a capacity example, with an
explicit shop rule and assumed occupancy time, rather than a measured
cutoff or a promise that a fifth picker solves it.

**No from the order file and standard form alone.** They can show timed
order volume, aisle count and width, and the candidate crew. SKU frequency
without shelf locations cannot establish aisle share. A usable SKU-to-aisle
map would let the tool estimate concentration, and a question about passing
would reveal the one-at-a-time rule (product.md:28-32,
layout-study.md:552-569). Without those inputs the tool can warn about risk.

## 5. Does removing single file lose anything the product needs?

**Yes if narrow shops stay in scope.** The product promises to show where
staff waited and why an order was late, and plans to cover both narrow and
wide aisles (product.md:21-35, 105-107). Free passes through other walkers
and leaves aisle admission records empty (layout-study.md:751-760,
test_tote_free.js:91-107). Pack queues still exist. The narrow-shop question
needs a working representation of blocking or a refusal for that layout.
The existing single-file implementation itself is replaceable. It changes
batch choice and departure staggering as well as blocking, and lanes were
parked outside the four arms (layout-study.md:745-749, 965-973).
Removing tote modes would also affect existing settings and replay inputs
unless handled explicitly (scenario.js:75-80, WarehouseSim.js:445-447).
The trolley hall is outside this decision.

## 6. Does a shop's order timestamp establish when picking can start?

**No.** The reader accepts purchase, creation, invoice and release
timestamps in the same field (orders.js:20). A file with that field drives
release at arrivals (question.js:81-89, 110). A shop could collect orders all
morning and release a batch at noon. Treating those purchase times as work
release gives staff a head start and spreads out demand for the busiest
aisle. That can make both the crew and the finish look better even with
perfect passing rules. The test grid's arrival plateau makes this
particularly consequential (layout-study.md:824-826). A real staffing
estimate needs the shop's release schedule or an explicit release assumption.

Review used source, commit history, and the reported runs. No simulator ran.
