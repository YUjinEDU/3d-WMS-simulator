# The shop's working day

What `people`, `why`, `check_orders`, `rooms` (and the count under it, `roomCount.dayInputs`, `roomFill.js`) and the days table mean by "a day of work", and how the tools tell a shop's working
day from a web shop's round-the-clock export. One place in the code: `lab/lib/orderDay.js` (`workdays`, which `splitDays` and the count both call), called through
`lab/lib/question.js`.

## What a day is

- **start**: when the people begin. Orders placed earlier wait for them at the start.
- **cutoff**: orders placed until then go out today, later ones tomorrow. The work of a day is what was placed after the
  last cutoff, up to today's cutoff.

A file of several days: an order placed after the cutoff belongs to the next calendar day. If the file has no orders on that
day (a Sunday, say), those orders make that day on their own; they are not lost and not added to the Monday. A file of one
day: the orders after the cutoff stand for last evening's, so they wait at the start; the file's orders stay the
orders of the day, and the answer says how many were moved.

## When neither is given

The rule, written before measuring (2026-12-27):

> When more than 5 % of a file's orders are placed between 22:00 and 06:00, the times are when customers ordered, not when
> the shop works, so work starts at 08:00 with every order of the day waiting.

Why: a shop gives orders to its people in working hours, and nobody releases orders in the night; customers of a web shop
order at night too. A night share above a few percent therefore says the times are customers' times. 5 % leaves room for a
few late releases and a second shift that ends at 22:00. The whole file is measured once, so every day of it is cut the
same way and the normal and busiest days are chosen after the cut.

What is assumed then: start 08:00 and cutoff 08:00 (the orders placed since yesterday's start). The answer comes first,
with what was assumed inside its first sentence ("2 pickers and 2 packers are enough: the last order is packed at 08:59, if
work starts at 08:00 and orders after 08:00 go out the next day."); then what one more would save, which day this is, and
last that the orders come in round the clock, with the share between 22:00 and 06:00 and a request to say start and cutoff.
How the day was cut is among the first assumptions, beside the crew and the item size. The answer gives the question back as data (`ask`: start
and cutoff, each with the value assumed), so the page can ask.
Given one of the two, the other is still assumed this way.

A file that looks like a working day (the bundled example, 07:36 to 11:30) is answered as before, byte for byte: the
pickers start with the first order, and the day is the calendar day.

Changed after the measurement, because an older test failed and not because of the data: the share counts only when at
least 20 orders have a clock time (one order over midnight in a file of three is a late shift, not a web shop), and when
a start is given, the orders placed before it are left out, because they wait for it whatever their time. Neither change
moves a row of the table below.

## The files measured

The share of orders by the hour of the order's last row, read by the lab's own reader (`readTable`), and what the rule
says. Hours with no orders are left out; the shares are of the file's orders with a clock time.

| File | Orders with a clock | 22:00 to 06:00 | Orders by hour | The rule says |
| --- | --- | --- | --- | --- |
| Footwear example, 2023-01-12 (bundled) | 208 | 0 % | 07: 72 %, 11: 28 % | working day |
| `webshop.csv` (the example placed 00:10 to 23:40) | 208 | 100 % | 00: 72 %, 23: 28 % | round the clock |
| UCI Online Retail II (wholesale invoices) | 41,944 | 0 % | 08 to 19, most 10 to 15 (12 to 16 % an hour) | working day |
| UCI Online Retail | 20,728 | 0 % | the same | working day |
| Pet Company X (Shopify export, "Created at") | 1,265 | 6.7 % | 04 to 23 (none 00 to 04); 10: 35 %, otherwise 1 to 6 % an hour | round the clock |
| Fabric warehouse lines (figshare 35347872) | 6,038 | 0 % | 10 to 20; 15 and 16: 27 % each | working day |
| Bakery sales (Zenodo 24014716) | 6,576 | 0 % | 07 to 21, most 08 to 18 | working day |
| Seattle library checkouts, July 2026 (one checkout = one order) | 252,922 | 0 % (under 0.05) | 10 to 19 | working day |
| Georgia Tech pick log (dataset 3, a pick's start) | 106,068 | 0 % | 07 to 20 | working day |
| Tire shop, Zenodo 14211836, Saci sample | | | dates only | no clock: the rule does not apply |

Pet Company X is the one real web shop among them, and it is near the line: 6.7 % at night, against 0 % for every
file of a shop's or warehouse's own times. A web shop with fewer night orders than 5 % is read as a working day and
answered as before; its answer then says that pickers start with the first order, and the command line names start and cutoff.

## Not now: several releases a day

"We print at 10 and at 14" would be a list of cutoffs, each with the time its orders are given to the people: the
orders placed after one cutoff and up to the next arrive at that next release. It fits the same place (`splitDays`
moves each order to its release time instead of to the start) and the same words; it is left for later.
