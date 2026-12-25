# Recipes: say this to your agent

Open this repository in an agent that can run commands (Claude Code, Codex or similar) and paste a sentence. Replace the
parts in brackets. The agent will find what it needs in `lab/README.md`.

**First try**
> Read lab/README.md. Run lab/samples/study.json and tell me in plain words what changed between the settings, on how
> many seeds, and what the result does not prove. Open the report page.

**My own orders**
> Check [orders.csv] with the lab's check_orders. Show me the errors by line and how you understood my columns. If my SKUs
> are not in this warehouse, explain what by-demand would mean before using it. Then simulate it with [4] pickers.

**Do I need another picker?**
> With [orders.csv], compare [4], [5] and [6] pickers on five seeds. I care about when 90% of the orders are packed. Say if the
> seeds disagree.

**How much can we handle?**
> Use capacity to find how many lines per hour [4] and [6] pickers can take, between [100] and [500].

**Why were they waiting?**
> Take the last run from history and explain it: which aisles, who held up whom, was the work even? Give the trial id.

**It is going wrong now**
> Take trial [id], go back to minute [60], and compare: carry on as it was, two more pickers, one more packer. Use five
> luck seeds, and tell me whether the difference is bigger than the luck.

**Best setting within limits**
> Use optimize to search [3 to 7] pickers and the packing rules. I want more lines per picker hour and less waiting, with at most
> [10]% short lines. Show the trade-offs, and whether they held on the unseen seeds and disturbances.

**Move the shelves**
> Use layout to remove [2] northern aisles and check that it still runs. Then compare it with today's layout. If the tool
> refuses something, tell me the reason, do not work around it.

**Products bought together**
> Use affinity to find SKUs ordered together, and test whether moving the busiest ones helps.

**Does it match our floor?**
> Our pick log is [picks.csv]. Use observed to compare its pace with the model. Do not fit anything until I have seen the
> comparison.

**My own rule**
> Copy lab/samples/avoid_busy_aisles.js to [my_rule.js]. Change it so that [pickers avoid an aisle where two others are
> planned]. Check it with check_policy, then run the benchmark and compare case by case.

Always ask: *How many seeds agree? What was assumed? What is the result id?*
