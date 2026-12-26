# Product goal

> **Drop in your order file and see what happens before you hire people or move shelves.**
>
> 내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여준다.

Decided by the owner on 2026-12-27. This page is the reference for every task: work that does not serve it waits.
Research (study 1) is finished and is not a goal of the product.

## Who it is for

- **First:** the person who runs or analyses a small or medium warehouse where people pick by hand, can export orders
  from any WMS or shop, and today decides with a spreadsheet.
- **Also:** logistics consultants, students and teachers, developers who want the engine or the 3D view in their own tool.

A CSV export is the connector: it works with every WMS, so v1 needs no integration.

## The three answers

| Question | Answer looks like |
|---|---|
| How many people do I need? | "4 pickers finish at 11:25, 5 at 11:10. A sixth saves 1 minute." The smallest crew that meets the deadline, with the range over seeds |
| Which products should I move, and where? | "Move these 10 products." From, to, expected gain, and what was not counted (the work of moving) |
| Why are we late? | "Aisle 7 was blocked for 14 minutes around 10:40." The 3D view opens at that moment |

What each answer needs from the user:

| Answer | Order file | Warehouse form | Where each SKU stands (location file) |
|---|---|---|---|
| People | required | asked for; a stated default otherwise | optional; without it a stated assumption (best sellers near packing, or random) |
| Moves | required | required | **required**: without it there is no "from". The tool then only says how a good arrangement compares with a random one |
| Why late | required | asked for | optional, as for People |

A spreadsheet can count walking distance. It cannot see people waiting for each other in an aisle; this engine can, and
that is the reason to use it. The 3D view is there to make an answer believable, not as a goal of its own.

## Rules for every answer

1. **The file stays on the user's computer.** The engine runs in the browser or in local Node; nothing is uploaded.
2. **Say what was assumed.** Every value the user did not give is listed beside the answer.
3. **Compare, do not promise.** Differences between settings, with their range; never a bare absolute number.
4. **Refuse rather than guess.** An input the model cannot represent is refused with the reason and the next step.
5. **An answer is something a person can do tomorrow.** Ten moves, not 1,700.
6. **Same input, same answer.** Deterministic, on every machine.

## Version 1 is done when

1. A public page opens and shows a finished example without a click, on an ordinary laptop, with no server behind it.
2. An unedited shop or WMS order export gives the People and Why answers in the browser in about a minute; with a
   location file it also gives the Moves answer.
3. The user describes their own rectangular warehouse in a short form (aisles, length, width, levels, cross aisles, where
   packing is), and every layout the form allows passes the movement gates. Known fault to explain first: with 2 to 4 east
   bays pickers got stuck in both test shifts, and nobody has found out why (`lab/lib/layout.js`).
4. The model is checked against public pick confirmations (worker, time and place of each pick, not only orders) that were
   not used to build it, and the error is published, good or bad. If no such public data exists, this page says so.
5. The same answers come from one command in a terminal.
6. The page and the README are in English first and Korean second. The repository has a licence file, no inherited keys,
   no known high-severity dependency alerts, a changelog and a release.

## Known gaps in the model

- One unit of quantity is one pick line, because the dataset is about pairs of shoes. An order for 12 of one small item
  then costs 12 picks, which overstates the work of most other warehouses.
- At most 8 pickers; three corridors, packing on the centre one, aisles of 1.47 m.

## Not in version 1

Robots and conveyors, connectors to named WMS products, live data, obstacles and free-form floor plans, learned routing,
finer human animation.

## Work

| Stream | Result | State |
|---|---|---|
| Orders | Shop exports are read unedited; problems are explained | first fix done 2026-12-27; shop headers still to be checked against real exports; quantity per line open |
| Data | Public order data for the example, for checking the model and for stress | started |
| Layout | Any rectangular warehouse, more than 8 pickers | the critical path; read-only study first |
| Answers | The three answers as functions, a command and a report | started |
| Site | Runs without a server, no inherited demo code or keys | started |
| Language | English first, Korean second | after Site |
| Screen | Drop a file, fill the form, read three answers, watch why | after Layout and Answers |
| Package | One command, small package, release, licence, newer dependencies | after Site |
