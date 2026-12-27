# The shop's working day

What `people`, `why`, `check_orders` and the days table mean by "a day of work", and how the tools tell a shop's working
day from a web shop's round-the-clock export. One place in the code: `lab/lib/orderDay.js` (`splitDays`), called through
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

What is assumed then: start 08:00 and cutoff 08:00 (the orders placed since yesterday's start). The answer says it in its
first lines, and gives the question back as data (`ask`: start and cutoff, each with the value assumed), so the page can ask.
Given one of the two, the other is still assumed this way.

A file that looks like a working day (the bundled example, 07:36 to 11:30) is answered as before, byte for byte: the
pickers start with the first order, and the day is the calendar day.
