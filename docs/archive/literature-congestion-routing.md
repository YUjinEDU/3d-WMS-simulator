# Literature review: congestion-aware and real-time order-picker routing (manual picker-to-parts, narrow aisles)

Superseded on 2026-12-15 by the three-pass review in `docs/literature/`; kept as the lead list it was.

Date of review: 2026-12-14. Scope: research only. Purpose: help choose a research topic for a headless simulator of a narrow-aisle footwear warehouse (25 aisles of 1.47 m, three 2.3 m cross-aisles, 1 to 8 pickers with trolleys, 2 forklifts). Reported there: about 35% productivity loss at 8 pickers, 17 to 24% of picker time spent waiting, routes planned once per trip (S-shape).

## 0. How this was done, and how far to trust it

- Sources: Exa web search and page fetch (the only search tools available in this session; no Consensus tool was available, and no Google Scholar). Queries were generic; none contained project, institution or file names.
- No helper agents were used (the task forbade them). One person-pass of reading, then a second pass over the numbers table (Section 3).
- Evidence labels used throughout:
  - **[full text]**: I read the passage reporting the number in the paper's own text (HTML, PDF or repository copy).
  - **[abstract]**: only the abstract or a search highlight was seen. The number is as reported by the authors; I did not see how it was produced.
  - **[secondary]**: known only through another paper's description.
  - **not verified**: could not be read, so no number is given.
- The second pass (Section 3, last column) was: re-read the captured source passage for each row, recompute every percentage that can be recomputed from the paper's own table, and downgrade anything that rests on an abstract. I did **not** re-download every paper a second time. "checked" therefore means "re-read in the source text I had, and arithmetic reproduced", not "independently replicated".
- Exa citation counts and h-indices were dropped from everything below (unreliable).
- Time frame note: several 2026 items (RL-RH-PP in JAIR, De Lombaert 2026, Koreis and Klumpp 2026, Sangani and Nof 2026) are very recent; I have seen them only as preprints, abstracts or excerpts.

---

## 1. Short answers (with confidence)

**Q1. Is this an established problem?** Yes, in two largely separate communities.
- *Operations research / logistics*: "picker blocking", "congestion in order picking", "aisle congestion", "in-the-aisle blocking" vs "pick-face blocking". Anchor papers go back to Gue, Meller and Skufca 2006 and Parikh and Meller 2009 to 2010; analytic and queueing models by Pan and Shih/Wu and by Furmans, Huber and Wisser; control approaches by Hong et al. 2012, Chen et al. 2013 and 2016 (ACO), Hahn and Scholz 2017. Reviews count it as a niche but recognised factor: one practical-factors review counts 25 articles on picker blocking (second most studied practical factor) [Vanheusden et al. IJPR, excerpt]; a 2007 to 2022 bibliometric review finds narrow aisles in 36 of 269 papers (13.4%) and congestion as a modelled constraint in 21 papers, 16 of them narrow-aisle [Casella et al. 2023, full text].
- *Dynamic / online / "interventionist" picking*: Lu et al. 2016 (EJOR), Giannikas et al. 2017, Atashi Khoei et al., Mahmoudinazlou et al. 2025. These react to **order arrivals** and mostly model **no congestion at all**.
- *Robots*: lifelong MAPF and MAPD (Stern et al. 2019 definitions; RHCR, PBS, PIBT, LaCAM), plus AGV/AMR traffic management. It is large, benchmark-driven and has public code. Its share relative to human picking is **not quantified in the searched scope**.
- The intersection (human pickers + reservation/MAPF-style planning + live state) is small: one Charles University thesis on prioritised planning for picker routing, Kudo and Cai 2025 (human-in-the-loop MAPD, grid), a 2025 workshop paper on lifelong MAPF with workers. Confidence: high that the problem is real and recognised; medium on the exact size of each community.

**Q2. Which methods exist?** Seven families (Section 2). Code is public almost only on the robot/RL side (RHCR, RL-RH-PP, TA-RWARE, DRL-TOBM-CPR, marl4msprp). For human-picker congestion control I found no public code. Confidence: medium (code search was shallow).

**Q3. What do they report?** Section 3. The headline pattern: congestion-aware control reports 5 to 15% (Hong 2012) up to 10% total time and 62% less congestion (Dauod 2018) against *weak or self-chosen baselines*; Hahn and Scholz report 43 to 73% less waiting but with deterministic times and known tours; the dynamic-picking papers report 10 to 13% (up to 76% for completion time in a single-picker, low-load regime) with **no congestion model**. Confidence: high on the numbers I marked "full text", low elsewhere.

**Q4. Information level.** Mostly assumed, rarely varied. Chen et al. 2016 assumes indoor positioning plus information sharing; Atashi Khoei et al. assume an IoT platform that tracks and re-routes pickers; Dauod and Won assume real-time input; Giannikas et al. 2017 explicitly propose a *scan-event workaround* (intervene only when a picker confirms a pick). Studies that **vary** the information level: Ballestín et al. 2013 (no RFID / racks / racks+pallets, static vs dynamic; forklifts and pallets, not trolley pickers; abstract-level only), Dauod et al. 2018 (communication vs none), and Sangani and Nof 2026 (cyclic vs real-time-state vs state+prediction dispatch; AMR-picker handover, not congestion). I found **no study that holds the routing algorithm fixed and varies position information (none / scan event / continuous) for blocking among human pickers**. Confidence that this gap is real in the literature I could reach: medium-high; absence claims are hedged, "not found in searched scope".

**Q5. Learned vs algorithmic.** Learned policies beat their baselines in most papers, but the baselines are mostly self-devised greedy rules, industry rules of thumb, or weak routing heuristics. Equal-information comparisons against *strong* non-learned baselines exist only for robot MAPF: there search-based planners (LaCAM, RHCR, WPPL) are as good or better in most tested settings up to about 128 agents (POGEMA, Veerapaneni, Follower paper), and learning helps in dense, time-capped, many-agent regimes (Follower beats RHCR at 160 to 192 agents with a 1 s planning cap, and also in the MAPF-GPT warehouse table where the agent count was not captured; RL-RH-PP gains 7 to 13% over WPPL, but loses to RH-PBS at one cell). For human-picker congestion: **not found**. Confidence: high on the MAPF picture, low on transfer to a handful of humans.

**Q6. Model choice for us.** Realistic: a small MLP policy (DQN or masked PPO, parameters shared across pickers) acting at aisle entries and after picks, with a hand-built per-aisle feature vector; optionally a GNN/attention encoder over the 25+3 aisle graph; optionally learning only the *priority/who-waits* decision on top of a planner (RL-RH-PP pattern). A 4-simulated-hour run in about 2 s means roughly 1,800 episodes per hour per core, so published budgets (10,000 episodes in Krnjaic et al.; 750,000 PPO steps in Cals et al.) are affordable. LLMs: I found no LLM-based picker-routing work, and the decision loop here (millisecond decisions, thousands of episodes, small state) favours small networks; MAPF-GPT is a transformer trained by imitation of LaCAM, not a language model in the sense of the question. Confidence: medium.

**Q7. Human factors.** Pickers do deviate, but not often at tour level: about 1 tour in 20 (4.74%, reported as a companion-study figure) had a changed pick order in one voice-guided spare-parts warehouse, and the regression showed an odds ratio of about 2.5 for skipping in narrow aisles, with a second narrow-aisle term of about 1.65 whose exact definition I did not verify [Leroy et al. 2025, regression table read; 4.74% secondary]. Giannikas et al. 2017 warn that mid-route changes "can prove to be very confusing even for experienced pickers", that paper pick-lists are unsuitable, and recommend showing one location at a time. Heuristics impose lower cognitive demand and performed comparably to optimal routing under deviation in one 2026 simulation [De Lombaert et al., abstract]. Implication: restrict decisions to low-burden actions (wait at an aisle entrance, swap the next aisle, defer a pick). Confidence: medium; the quantitative evidence is one warehouse.

**Q8. Validation.** Rare. Queueing and approximation models are validated against *simulation*, not real warehouses (Furmans et al. 2009: below 4% error; Pan and Wu 2012). The one real-data validation of an agent-based congestion model I found is for a *picking line* (Hagspihl and Visagie 2014; error about 1.2%), not narrow aisles. Real-data analyses of blocking effects exist (Koreis and Klumpp 2026: 490,398 pick events; Leroy et al. 2025). No public narrow-aisle picker trajectory dataset was found; the closest are DaRA (lab, BLE + IMU + video) and a Warehouse PDR Challenge dataset. The public footwear dataset's own data paper states it has no timestamps or continuous tracking. Confidence: medium-high.

---

## 2. Map of the field

### 2.1 Terms to search with
picker blocking; in-the-aisle blocking; pick-face (pick-column) blocking; aisle congestion; narrow-aisle order picking; worker blocking; waiting instructions; dynamic order picking; online order picking; interventionist order picking; re-routing; joint order batching and picker routing with congestion; multi-agent picker routing; lifelong MAPF; MAPD (multi-agent pickup and delivery); robust MAPF / MAPF with delay probabilities; human-in-the-loop MAPD.

### 2.2 Surveys and anchors

| Topic | Anchor / survey | Note |
|---|---|---|
| Order picking overview | de Koster, Le-Duc, Roodbergen 2007 (EJOR); van Gils et al. 2018 (EJOR); Boysen, de Koster, Weidinger 2019 (EJOR); Masae et al. 2020 (IJPE, routing); Casella et al. 2023 | Standard references. A passage I read, attributed to the de Koster 2007 review (exact page not checked), says a standard optimal routing algorithm "cannot take aisle congestion into account" while heuristics may reduce it |
| Practical factors incl. blocking | Vanheusden et al. (IJPR) | 25 articles on blocking; notes safety limits on pickers per aisle, zoning, batching effects |
| Blocking, analytic | Gue, Meller, Skufca 2006; Parikh and Meller 2009 and 2010; Pan and Wu 2012; Pan, Shih and Wu 2012; Furmans, Huber, Wisser 2009; Huber 2011 | Markov and queueing models; worst congestion at an intermediate pick density; larger loss with non-deterministic pick times |
| Blocking, simulation | Elbert et al. 2015; Franzke et al. 2017; Bahrami et al. 2017 (Procedia Manuf.). Heath, Ciarallo and Hill 2013 is cited by the Elbert and Casella texts as an agent-based blocking study; I did not read it and have no link | Agent-based; routing and storage interplay |
| Congestion-aware control | Hong et al. 2012; Chen et al. 2013, 2016; Hahn and Scholz 2017; Dauod et al. 2018; Dauod and Won 2021; Torrealba-González et al. 2024; Pan et al. 2025; Eydi et al. 2020 | Batch sequencing, ACO coordination, waiting instructions, consensus, tabu, column generation, GA |
| Dynamic / interventionist | Lu et al. 2016; Giannikas et al. 2017; Atashi Khoei et al.; Mahmoudinazlou et al. 2025 | Order arrivals, single or multi-picker, no blocking model |
| Robots, MAPF | Stern et al. 2019; Ma et al. 2019 (PBS); Li et al. 2021 (RHCR); PIBT, LaCAM, WPPL; POGEMA benchmark 2025 | Grid-based, collision-free plans; code public |
| Robust MAPF | Ma et al. 2017 (MAPF-DP); Atzmon et al. 2020 (k-robust, JAIR); Lodigiani et al. 2023 (k-TP, p-TP) | Plans that survive delays |
| Learned warehouse control | Cals 2021; Beeks 2022; Mahmoudinazlou 2025; Luttmann and Xie 2024, 2025; Begnardi 2024; Krnjaic 2024; Zheng et al. 2026 (RL-RH-PP); Alkazzi and Okumura 2024 (ML for MAPF review) | RL, GNN, hierarchical MARL |

### 2.3 Method families: decision controlled, information needed, code

| Family | Decision it controls | Information it needs | Public code found |
|---|---|---|---|
| **Static routing heuristics and exact** (S-shape, largest gap, midpoint, return, combined; Ratliff–Rosenthal DP; Roodbergen–de Koster) | Order of aisles, shape of the walk | Pick list, layout | Not verified. Mahmoudinazlou et al. state the source code of Ratliff–Rosenthal and Lu 2016 is unavailable to them |
| **Congestion-aware heuristics and metaheuristics** (ACO, SA, tabu, GA, batching sequencing, column generation) | Route order, batch release sequence, who waits and when | Other pickers' routes or positions; often assumes deterministic or sampled times | None found |
| **Reservation / time-window / MAPF** (space-time A*, SIPP, CBS, PBS, PP, PIBT, LaCAM, RHCR; Hahn and Scholz waiting instructions) | Entry time into aisles, waiting, path, priorities | Shared future plans of all agents (L3 information) | RHCR (GitHub Jiaoyang-Li/RHCR), RL-RH-PP repo (includes C++ solvers); k-TP/p-TP "publicly available" per paper (link not captured). The picker-routing thesis has no code found |
| **Queueing / analytic blocking models** | Nothing directly; predicts throughput and design | Layout, routing policy, pick density, pick-time distribution | None found |
| **RL, single agent** (DQN, PPO; Cals, Beeks, Mahmoudinazlou, Luttmann) | Batching/release, next aisle or shelf, return-to-depot | Order state, own position, capacity; no other pickers | marl4msprp (Luttmann); others not verified |
| **RL, multi-agent / hierarchical / GNN** (Krnjaic, Begnardi, RL-RH-PP) | Goal assignment per worker, task–picker matching, priority order | Positions and targets of all agents, shelf/order status | TA-RWARE env; DRL-TOBM-CPR; RL-RH-PP |
| **Learned dispatch/batching** (Cals, Beeks) | Batch composition, pick-by-order vs pick-by-batch | Order queue, due dates, system load | Not verified |

---

## 3. Numbers table (question 3)

Reading guide.
- **Congestion model** says how blocking is represented: *none*, *queueing formula*, *grid cell/vertex exclusivity*, *discrete-event or agent simulation with priority rules*, *real data*.
- **Baseline flag**: "weak" means self-devised greedy, a rule with no stated tuning, or a routing heuristic that the same paper's own exact method already beats. It is my judgement from the paper's description.
- **Check** (second pass): ✔ = number re-read in source text and arithmetic reproduced; ✔/abs = number from an abstract, re-read, not reproducible; ✘ = not verified, no number given.
- Different tasks do not share a row group; blocks A to F are separate.

### A. How much does congestion cost? (measurement and models, no new control method)

| # | Paper | Setting | Baseline | Metric | Reported result | Congestion model | Level | Check |
|---|---|---|---|---|---|---|---|---|
| A1 | Huber 2011 (KIT thesis) | Manual picking, narrow aisles, traversal routing, random and class storage; parameter grid; one example system with up to 33 pickers | No-congestion static throughput | Throughput loss | Average loss over the grid 30.81%; more than 80% of grid points lose at least 15%. In one example system: about 4% (2 pickers), about 10% (5 pickers), almost 45% (33 pickers). Throughput per picker falls with every added picker | Closed queueing network, zero-buffer segments, general service times | Excerpt of thesis chapters [full text] | ✔ (grid average is not a warehouse: do not reuse as a prediction) |
| A2 | Furmans, Huber, Wisser 2009 | Exemplary narrow-aisle system | Simulation | Throughput loss; model error | Losses "as high as 10%" in typical implementations; queueing vs simulation relative error below 4% | Queueing model | [abstract] | ✔/abs |
| A3 | Elbert, Franzke, Glock, Grosse 2015 (WSC) | 3 pickers, 10 aisles x 100 products, 20 picks, 0.75 m/s, 20 s per pick, at most 3 pickers per aisle | Same policies without blocking | Mean throughput time per order | All-S-shape: 882.7 s (+10.2% vs best mix, LLCb 800.9 s); all-return: 1055.9 s (+31.8%); first mix containing S-shape (LSL) is 27th, +2.1%. Blocking adds 50 s (LLCb) to 185 s (all-return) | Agent-based, priority to picker with shorter distance to next pick, pickers keep their route and wait or step aside | [full text] | ✔ (all three percentages recomputed) |
| A4 | Franzke et al. 2017 (IJLM) | Same group, storage x routing | | | Abstract says shortest times when **all pickers use the same** routing policy | Agent-based | [abstract] | ✔/abs. **Conflicts with A3** (best mix of different policies). Reconcile before relying on either |
| A5 | Koreis and Klumpp 2026 (IJPE) | Real German retailer, 490,398 pick events, 205 pickers, 2023, one aisle analysed | Non-blocked picks | Pick task time | Pick-column and in-aisle blocking both significantly raise task time; AGV assistance reduces the extra delay by 3.4% (pick-column) and 2.1% (in-aisle) | Real data, mixed-effects regression, blocking inferred from overlapping WMS timestamps at nearby columns | [abstract] plus data section [full text] | ✔/abs (effect size of blocking itself not seen) |
| A6 | Hagspihl and Visagie 2014 | Uni-directional picking line (not narrow-aisle) | 16 real picking lines (video + WMS timestamps) | Completion time error | Model error about 1.17% (about 42 s per hour) after validation | Agent-based, validated on real data | [full text] | ✔ (not directly transferable) |

### B. Congestion-aware control (human pickers or forklifts in narrow aisles)

| # | Paper | Setting | Baseline | Metric | Reported result | Congestion model | Level | Baseline flag | Check |
|---|---|---|---|---|---|---|---|---|---|
| B1 | Hahn and Scholz 2017 | 3 to 10 pickers, 1 or 2 blocks, 5 or 10 aisles, tours fixed (S-shape or LKH), deterministic pick and walk times | A1: one picker per sub-aisle, others wait at the entrance. A2: the picker who left the depot later waits | Total waiting time | Truncated branch and bound over waiting instructions cuts total waiting by 72.6% on average vs A1 (range 39.5 to 95.8%) and by 43.2% vs A2 (range 12.4 to 61.9%). Relative gain vs A2 falls from 50.0% (3 pickers) to 41.1% (10 pickers) | Exact blocking evaluation of a fixed plan | [full text] | A1 is deliberately conservative; A2 is an arbitrary tie-break. Plans and times are known in advance (deterministic) | ✔ |
| B2 | Dauod, Yilmaz, Yoon 2018 | Forklift pickers, unidirectional aisles, 5 to 30 pickers, 5 to 20 aisles, pick time exponential (mean 30 s, fitted to real data) | No communication between pickers (routes from TSP) | Total time per batch; congestion time | Full-text results paragraph: -10.52% total picking time, -62.5% congestion, +9.6% travel time, "on average compared to the baseline" (30 replications per scenario). The abstract states 10.4% for total time. My own simple mean over the table rows gave 10.4% and 62.6%, so 10.4 to 10.5% and about 62.5% are all the same result within rounding; quoted as "about 10.5% and 62.5%" elsewhere | Monte Carlo simulation; congestion = waiting at aisle | [full text] | Baseline has *no* coordination: the contrast is "information sharing vs none" | ✔ |
| B3 | Hong, Johnson, Peters 2012 (EJOR) | Narrow-aisle batch picking | Batching without blocking term (not stated in abstract) | Total retrieval time | 5 to 15% reduction, mainly by reducing blocking | Indexed batching model + SA | [abstract] | not seen | ✔/abs |
| B4 | Chen, Wang, Xie, Qi 2016 (JIM; online 2014) | Multi-block warehouse, several pickers, nondeterministic pick times | Not seen | Order service time | "Reduction in order service time primarily by coping with congestion" | Coordination rules "based on indoor positioning and information sharing" | [abstract] | unknown | ✘ no number seen |
| B5 | Chen et al. 2013 (CIE) | Two pickers | "Two extended dedicated heuristics with congestion consideration" | Total picking time | Shortest in most instances | ACO | [abstract] | unknown | ✘ no number seen |
| B6 | Dauod and Won 2021 (IJPR) | Narrow aisles, order arrivals, replanning | Online order picking | Tardiness | "Significant tardiness savings", larger at high dynamism | Congestion time in model, tabu search | [abstract] | unknown | ✘ no number seen |
| B7 | Pan et al. 2025 (Swarm and Evol. Comp.) | Narrow aisles, MDP over periods | Not seen | Total cost, congestion | "Superior performance" | GA + Ratliff-Rosenthal + myopic cost-function approximation | [abstract, SSRN version] | unknown | ✘ no number seen |
| B8 | Torrealba-González et al. 2024 | Joint batching + routing with congestion | | | No comparison numbers seen | Time-discretised delay by pickers per sub-aisle and interval | [abstract] | | ✘ |

### C. Dynamic / interventionist picking (reacts to order arrivals; **no congestion model** unless stated)

| # | Paper | Setting | Baseline | Metric | Reported result | Congestion model | Level | Baseline flag | Check |
|---|---|---|---|---|---|---|---|---|---|
| C1 | Lu et al. 2016 (EJOR) | 1 picker, 1 block, 10 aisles, Poisson arrivals, trolley 20 | Static pick-list with optimal routing | Avg order completion time (AOCT); travel per order | Interventionist is up to 76% faster in AOCT but travels up to 108% more; benefit vanishes above about 0.07 orders/s | **None** (single picker) | [full text] | Static baseline waits for 25% capacity | ✔ |
| C2 | Lu et al. 2016 (EJOR) | Same | Largest-gap heuristic adapted to interventions | AOCT, travel | Proposed algorithm better by up to 15% AOCT and 12% travel at 0.03 orders/s | **None** | [full text] | Largest gap is a heuristic that the paper's own exact method is designed to beat | ✔ |
| C3 | Giannikas et al. 2017 (IJPE) | Case study, then second case | Dynamic batching strategy | AOCT | More than 10% AOCT reduction in certain cases; an *unregulated* interventionist policy can lower performance | None in model | [abstract + excerpt] | | ✔/abs |
| C4 | Atashi Khoei et al. (Bath / conference version) | E-commerce case: 3 blocks, 9 aisles, 8 pickers, 8,276 orders/8 h, re-optimise every 60 s | Static counterpart (assign at depot only) | Order fulfilment time | 13.0 → 11.3 min (-13.1% from Table II; text says 12.6% average over instances); distance +3%. With "level" and "hybrid" capacity strategies the gain is only 0.2 and 0.3%; with "chase" 10.0% | Not stated as modelled; not verified | [full text, conference version] | Static is a depot-only assignment | ✔ (the 12.6 vs 13.1 gap is average-over-instances vs single table) |
| C5 | Mahmoudinazlou et al. 2025 (COR) | **One** autonomous picking device, single block, Poisson arrivals | S-shape, largest gap, and re-implementations of Ratliff-Rosenthal and Lu et al. variants (source code unavailable to the authors); the exact variants forbid re-routing inside cross-aisles | Fulfilment rate within shift | About 98% vs about 82% at arrival rate 0.09 | **None** | [abstract + baselines section] | The text also says "reduces order throughput time by 420%", which is not a possible reduction; ignore that sentence | ✔/abs (abstract numbers only) |

### D. Learned policies for warehouse operations (not picker blocking unless stated)

| # | Paper | Setting | Baseline | Metric | Reported result | Congestion model | Level | Baseline flag | Check |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Cals et al. 2021 (arXiv) | Online order batching and sequencing, 3 to 5 pickers, 8 shuttles | LST batching + LST/POSB sequencing | % tardy orders | Scenario A: PPO 0.54% vs LST 0.96% (330 orders), 3.66% vs 11.67% (500 orders). Scenario B: LST better at 330 and 400 orders (0.22% vs 2.68%, 1.57% vs 3.32%); at 500 orders 4.52% vs 4.18%, "not significant" (SD 2.89%). 750,000 PPO steps | Not a picker blocking model | [full text] | LST+POSB is a tuned rule set | ✔ (Table 7 re-read) |
| D2 | Beeks et al. 2022 (ICAPS) | Online batching, thousands of orders/hour | BOC, LST, GVNS | Tardy orders; picking cost | PPO + Bayesian reward shaping better on both objectives in all tested settings; a plain PPO is slightly better in one cost cell | None | [abstract + results text] | Baselines are published heuristics | ✔/abs (no numbers extracted) |
| D3 | Begnardi et al. 2024 (PMLR) | Collaborative human-robot picking, grid, online bipartite matching | Self-devised greedy rules GD, CD, CC, GC; non-GNN DRL | Cumulative cost | EA-GNN improves over 55% on the best heuristic and about 37% on non-GNN DRL (training env). On the 40x larger env 5, MH-GNN improves 37% and 75% on non-GNN DRL and CC. In env 3 (more idle pickers than orders) NA-GNN does **not** beat the coordination heuristics CD and CC | Grid collisions; no aisle blocking model | [full text] | Baselines "devised" by the authors; Mahmoudinazlou et al. note they lack TSP routing | ✔ |
| D4 | Krnjaic et al. 2024 (IROS) | Picker-to-goods (picker + AGV) and goods-to-picker; Dematic profiles | Industry heuristics FM, PDM, CTA | Pick rate, last 50 episodes | Hierarchical MARL: +11.4 to +41.3% vs FM, +18.6 to +34.4% vs PDM across configurations; in the Small PTG config plain IAC is within 2.2% of the hierarchical methods; GTP: +26.6% and +28.2% vs CTA. 10,000 training episodes | Collisions via A* and clash handling | [full text] | Heuristics are simple rules of thumb | ✔ |
| D5 | Luttmann and Xie 2024 (ICAPS) | Mixed-shelves picker routing, static | Gurobi, heuristic | Tour length | On par with Gurobi on PRP20 (beam search); better than time-limited Gurobi and heuristic on larger instances | **None** | [abstract + results excerpt] | | ✔/abs |
| D6 | Role-based MARL (Sci. Rep. 2026) | AMR fleet, 30 to 90 AMRs | EDF-OCB-LBD heuristic | Order completion rate | Gap to best heuristic 6.6 points (30 AMRs) and 4.4 (90); OCR standard deviation 3 to 6 points; DDQN 87.0% vs heuristic 87.2% at 60 AMRs small warehouse | Robots | [snippet only] | Heuristic is described as "well-designed" | ✔/abs (snippet) |

### E. Robot MAPF: learned vs search (equal information)

| # | Paper | Setting | Baseline | Metric | Reported result | Level | Check |
|---|---|---|---|---|---|---|---|
| E1 | Li et al. 2021 (AAAI), RHCR | Grid fulfilment map 33 x 46, 60 to 140 agents | Holding endpoints (HE), reserving dummy paths (RDP) | Throughput | HE 6.8 / 6.3 / 4.3% lower, RDP 6.0 / 4.2 / 1.1% lower than RHCR (m = 60 / 100 / 140; I recompute HE as -6.9, -6.5, -4.4%); up to 1,000 agents | [full text] | ✔ (small rounding differences) |
| E2 | Zheng et al. 2026 (JAIR / arXiv), RL-RH-PP | Two warehouse maps (Amazon-like, Symbotic-like), 80 to 120 agents, 1 s CPU per step | PIBT, WPPL, RH-PBS, RH-CBS, RH-PP | Throughput per agent | vs WPPL: +7.1, +8.4, +8.4% (Amazon N = 80/100/120) and +12.8, +12.0, +12.5% (Symbotic). vs its own RH-PP (random priorities): +3.1 to +37.8%, mean 19.3% on the K=5 table (authors say "average 25%", not reproduced from the K=5 table). On Symbotic at N = 80, RH-PBS 20.83 beats RL-RH-PP 18.38 (-11.8%); other RH-PBS cells not itemised here | [full text] | ✔ (the percentages listed were recomputed; other cells not checked) |
| E3 | Skrynnik et al. 2024 (AAAI), Follower | Warehouse map from RHCR paper | RHCR (1 s / 10 s), PIBT | Throughput | RHCR beats the rest up to 128 agents; at 160 and 192 agents RHCR with a 1 s cap collapses and is beaten by Follower | [full text] | ✔ |
| E4 | Andreychuk et al. 2024, MAPF-GPT | Warehouse column of its Table 2 (zero-shot / fine-tuned transformer; agent count for this column not captured) | RHCR, Follower, MATS-LP | LMAPF average throughput | Warehouse: MAPF-GPT-6M 1.113, MAPF-GPT-6M-t 1.270, RHCR 2.352, **Follower 2.731 (above RHCR)**, MATS-LP 1.701; fine-tuned model = 54% of RHCR. So in this table the learned Follower beats RHCR, as in E3 at high agent counts; the agent count is needed to compare the two | [full text] | ✔ (ratio recomputed; agent count not captured) |
| E5 | Skrynnik et al. 2025 (ICLR), POGEMA | 12 baselines, MAPF and lifelong MAPF | | Cooperation, OOD, performance | Centralised planners (LaCAM for MAPF, RHCR for LMAPF) best on cooperation, out-of-distribution and performance; MARL (QPLEX, QMIX, VDN, MAMBA) much worse, fail OOD | [full text] | ✔ |
| E6 | Veerapaneni et al. 2024 (ICAPS) | 2D MAPF | LaCAM, PIBT | Success, cost | LaCAM with a perfect backward-Dijkstra heuristic has perfect success; learned policies add only 5 to 10% cost improvements when combined with search; learned policies win only when that heuristic is unavailable | [full text] | ✔ |

### F. Human compliance

| # | Paper | Setting | Result | Level | Check |
|---|---|---|---|---|---|
| F1 | Leroy et al. 2025 (IFAC) | Spare-parts warehouse, voice picking, S-shape, mixed aisles | Order deviation in "almost one out of twenty picking tours (4.74%)": the 4.74% is stated in the paper's description of its companion study, so it is [secondary]. In the regression table I saw odds ratios 2.535 (narrow-aisle term) and 1.651 (a second narrow-aisle term; I did not verify whether it is the interaction with other pickers in the aisle); tours without skips averaged 20 min (5,167 tours), with skips 32 min (281 tours), a descriptive difference, not causal | [full text] for the regression/tour table; [secondary] for 4.74% | ✔/abs for 4.74%; number of picks and study period not verified |
| F2 | Elbert et al. 2017 (CIE) | Simulation with artificial deviation probabilities | Optimal routing still better than heuristics under deviation | [secondary, via Leroy et al.] | ✘ not read directly |
| F3 | De Lombaert et al. 2026 | Agent-based, heuristics placed in their best storage setting | Heuristics viable alternatives to optimal routing, with lower cognitive demand. **Conflicts with F2** | [abstract] | ✔/abs |

---

## 4. Information-level evidence (question 4)

Four levels are useful for deciding what to build:

- **L0** none or static plan.
- **L1** position known only at scan or pick-confirmation events.
- **L2** live position of every picker (RTLS, UWB, BLE, RFID, wearables).
- **L3** shared future plans or intent (reservation tables, waiting instructions, consensus).

| Study | Level assumed | Varied as a factor? | What it shows | Caveat |
|---|---|---|---|---|
| Chen et al. 2016 (JIM) | L2 + sharing ("indoor positioning and information sharing technologies") | No | Congestion rules reduce service time | Abstract only; numbers not seen |
| Srivilas and Cherntanomwong 2017 | L2 via visible-light positioning | No | ACO routing with VLC positioning tested in a real construction-material warehouse; reduces travel time | Abstract only |
| Atashi Khoei et al. | L2: "IoT platform ... track and dynamically route or re-route" | Static vs dynamic, not information level | 12.6% faster fulfilment; negligible gain under some capacity policies | Order-arrival driven, not blocking |
| Dauod and Won 2021 | L2 "real-time input from multiple information systems" | Static vs dynamic planning | Tardiness savings | Abstract only |
| Giannikas et al. 2017 | **L1 workaround**: allow interventions only when the picker is at a storage location, location reported when scanning; trial used a chat app for location | Described, not measured | Practical requirement list: tracking, real-time notification, fast decisions | Requirement discussion, no information-level experiment |
| Dauod et al. 2018 | L3 (pickers share route and traffic state, consensus) | **Yes**: communication vs none | -10.5% total time, -62.5% congestion | Baseline is "no communication" with fixed TSP routes; forklifts |
| Hahn and Scholz 2017 | L3 (full tours known) | Compares waiting-instruction rules (A1, A2, optimised) | Optimised waiting instructions cut waiting by 43 to 73% | Deterministic times; an upper bound, not an online result |
| Ballestín et al. 2013 (CIE) | L2 via RFID on racks / racks + pallets | **Yes**: static vs dynamic crossed with no RFID, racks, racks and pallets (six environments) | "The more RFID technology installed, the bigger the improvement" (highlights); dynamic policies more efficient on tardiness and flow time | Forklifts and pallets, not trolley pickers; per-level numbers **not seen** |
| Sangani and Nof 2026 | L2-like state (picker progress, AMR state) | Partly: cyclic (no live state) vs nearest-neighbour (live state, proximity) vs SHRS (live state + predicted readiness) | Mean synchronisation mismatch 12.10 → 8.40 → 7.00 min; throughput +36% (SHRS vs cyclic), +9% (SHRS vs NN) | AMR to picker handover, zone-based; abstract + results excerpt. Uses the same public footwear WMS dataset family (layout geometry and order data) |
| Schyga et al. 2023 | Property study | Describes accuracy, update rate, latency as parameters | Method for deriving location-data requirements | No routing outcome measured |
| Liverpool "Smart Navigation via Strategic Communications" | Information design for workers vs congested AMR | Analytical | Communication policy and automation level can substitute or complement | Abstract only |

**Reading.** There are two distinct comparisons: (a) *visibility* effect (cyclic → live-state nearest-neighbour) and (b) *decision-quality* effect (nearest-neighbour → predictive objective). Sangani and Nof is the only paper I found that separates them, and it does so for AMR handover. Ballestín is the closest design for a picker-style information-level sweep, but I could not read its numbers. For narrow-aisle human pickers, **not found in searched scope**: a controlled study that varies L0 / L1 / L2 / L3 while holding the algorithm fixed and measures waiting time. This is an open niche, and arguably the cheapest one to occupy with a fast simulator.

What the literature offers as bounds, and how far to trust them:
- Hahn and Scholz give an *oracle-like upper bound* on what waiting instructions can recover when tours are known in advance (L3, deterministic times). It is not an online result.
- Huber 2011 gives the *size of the loss* for traversal routing in narrow aisles, but only as a parameter-grid average (30.81%); that average is not a prediction for any one warehouse and I would not use it as the recoverable amount. Gue et al. 2006 are cited for the shape of the effect (worst at intermediate pick density), not for a number I checked.
- Calibration flag: Huber's single example system loses about 10% at 5 pickers and Furmans et al. state losses "as high as 10%" for typical systems, while the simulator reports about 35% at 8 pickers. These are different systems, so this is not proof of a modelling error, but the 35% sits at the high end of what I could find and is worth a check against the blocking rules in the simulator.

---

## 5. Learned vs algorithmic (question 5)

### 5.1 Same information, strong non-learned baseline (what a fair test looks like)

| Where | Result | Explanation offered by authors or visible in the data |
|---|---|---|
| POGEMA (ICLR 2025), E5 | Centralised search (LaCAM, RHCR) beats all learned and MARL baselines, except scalability | MARL lacks large-scale approaches; learned methods fail out-of-distribution |
| Veerapaneni 2024, E6 | LaCAM at least as good as learned policies; learned policies help when the single-agent heuristic is unavailable (partial observability, frequently changing goals, high-dimensional state) | Search relies on a perfect heuristic; learning is more robust when it is imperfect |
| Follower 2024, E3 | RHCR best to 128 agents; learned Follower better at 160 to 192 agents under a 1 s cap | Planning time budget; centralised search does not scale |
| MAPF-GPT 2024, E4 | Imitation-trained transformer reaches 54% of RHCR on warehouse throughput, but in the same table the learned Follower (2.731) beats RHCR (2.352); agent count not captured | Bounded by expert quality; out-of-distribution. Counter-evidence to "search is as good or better": at the scale of that table a learned method wins |
| RL-RH-PP 2026, E2 | +7 to 13% over WPPL; ties or loses to RH-PBS in one cell | Learned priority order beats random/greedy priorities in dense, cascading conflicts; search degrades in dense traffic under a 1 s cap. Authors note that end-to-end learned approaches "failed to consistently outperform" RHCR |
| Giuffrida et al. 2025 | "some learning-based algorithms nearly match the performance of search and planning algorithms" in warehouse maps | Abstract only |
| Sci. Rep. 2026 (D6) | Learned beats a good heuristic by 4 to 7 points; a tuned DDQN ties it at moderate size | Well-designed heuristics remain strong at moderate fleet size (snippet only) |

### 5.2 Learned vs weak or self-chosen baselines (positive results to read with care)

Begnardi (D3), Krnjaic (D4), Cals/Beeks (D1/D2) and Mahmoudinazlou (C5) all show large gains. In each, the comparison is against: author-devised greedy rules; industry rules that do not adapt (Follow-Me, Pick-Don't-Move); heuristics from the batching literature; or S-shape/largest-gap routes that the same paper's exact baseline already beats. Mahmoudinazlou et al. also point out that the DP baselines they compare against forbid re-routing inside cross-aisles while their agent may do it, so part of the gain is a *capability* difference, not a learning gain.

### 5.3 Modest or negative results to keep next to the claims

- Cals et al.: scenario B, heuristics win on smaller instances; differences insignificant (SD 2.89) at 500 orders.
- Krnjaic et al.: Small PTG configuration, plain IAC is within 2.2% of the hierarchical method; the hierarchy only pays when the warehouse is complex.
- Begnardi et al.: env 3, one GNN variant cannot beat coordination heuristics; the largest environment could not be run for two variants within the four-hour limit.
- RL-RH-PP: the "25% average" is mostly against its own random-priority variant; against the strongest baselines the gain is 7 to 13%, and RH-PBS wins one cell by 11.8%.
- Atashi Khoei et al.: the benefit of dynamic over static almost disappears (0.2 to 0.3%) under two capacity strategies.

### 5.4 What explains where learning helps (my inference from the papers above, not a finding any one paper states)

1. **Many interacting agents with cascading conflicts** (priority orders, who-waits): helps (RL-RH-PP, Krnjaic). With 8 pickers this is at the low end; expect the learner's edge to be smaller.
2. **A planning time cap** that stops search from reaching good solutions: helps (Follower, RL-RH-PP). With 2 to 8 pickers and decisions at aisle entries, search is cheap, so this advantage mostly disappears.
3. **Stochastic durations** (Begnardi's motivation; non-deterministic pick time increases blocking, Parikh and Meller 2010): plausible for helping, but I found no controlled test.
4. **Large action space** (shelf-level targets): hierarchical decomposition is needed (Krnjaic), which shrinks the action space anyway.
5. **Generalisation across layouts**: GNN-based policies transfer to 40x larger instances (Begnardi); irrelevant if there is one fixed layout.

### 5.5 Human-picker congestion

**Not found in the searched scope**: a paper that trains a learned policy on picker blocking in a narrow-aisle manual warehouse and compares it against a strong rule given the *same* observation. The rest of this subsection is my inference. It is consistent with the earlier "rules vs AI" result described in the task (identical information, small decision, a rule matched the learner), and the MAPF evidence above points the same way. Learning is more likely to earn its place if (i) the informative signal is high-dimensional or noisy, (ii) decisions interact over time, or (iii) the best rule is not obvious and would need tuning anyway.

---

## 6. Shortlist for our setting (question 6)

### 6.1 Baseline algorithms to implement first (3 to 5)

| # | Baseline | Source / pseudo-code | Needs from the simulator | Main risk |
|---|---|---|---|---|
| **BL1** | **Aisle-entry gating**: A1 (one picker per aisle) and A2 (later-departing picker waits) | Hahn and Scholz 2017 describe A1 (one picker per sub-aisle; attributed there to Ho and Chien 2006) and A2 (the picker who left the depot later waits; attributed to Chen et al. 2013). Whether the paper gives pseudo-code was not verified; both rules can be specified from the description | Observation: pickers inside each aisle (information level L2), or aisle occupancy from last scan (L1). Action hook: enter or wait at the cross-aisle before an aisle. Reward/metric: waiting time, trip time | A1 can over-block (waiting without real blocking); two-way aisles can deadlock; needs the 1.47 m width rule to be modelled exactly |
| **BL2** | **Routing policy variants** (S-shape vs largest gap vs combined, mixed across pickers) as the "no new information" control | Elbert et al. 2015; Franzke et al. 2017; de Koster 2007 | Route generator per trip; policy per picker | The two papers disagree on whether mixing helps; do not assume. Gains are small (2 to 10%) |
| **BL3** | **Occupancy-aware next-aisle choice** (myopic): pick the next aisle or swap the next two aisles using expected wait = f(pickers in aisle, direction, time since last scan) | My adaptation; delay function idea from Torrealba-González et al. 2024 (time-discretised delay by pickers per sub-aisle); coordination rules in the spirit of Chen et al. 2016 | Live or scan-event positions; ability to reorder the unvisited aisles; wait-time estimates from the simulator | Not a published algorithm with code; label it as "adapted". This is the **strong rule at equal information** the learner must beat |
| **BL4** | **Rolling-horizon prioritised space-time planning** with a delay margin: reserve (aisle segment, time window) per picker, replan every few seconds; k-robust margin for stochastic pick durations | RHCR (code: github.com/Jiaoyang-Li/RHCR; Li et al. 2021); PP with SIPP; robustness: Atzmon et al. 2020 (k-robust), Ma et al. 2017 (MAPF-DP), Lodigiani et al. 2023 (k-TP, p-TP) | Shared plans and live positions (L3); a graph with segment capacities; picker speed and pick-time distribution | **Reservation plans assume timing compliance.** Human durations are stochastic, so plans go stale; robust variants trade away throughput; frequent re-planning means churn in instructions the picker must follow |
| **BL5** | **Clairvoyant waiting-instruction planner** as an upper bound | Hahn and Scholz truncated branch and bound; run on recorded trips with known durations | Replay of a trip set with known durations; evaluation of blocking for a fixed plan | Deterministic bound, not implementable online. It tells how much of the 17 to 24% waiting any online method could ever recover |

### 6.2 Learned approaches worth trying (1 to 3)

| # | Learned approach | Reference implementation | Observations / action hook / reward | Main risk |
|---|---|---|---|---|
| **ML1** | **Shared-parameter DQN or masked PPO acting at aisle entries and after each pick** | State/action/reward template: Mahmoudinazlou et al. 2025 (arXiv 2408.01656; feature-based state, per-aisle "value divided by distance" vector, an MLP Q-network, actions to wait/move/release, reward combining movement penalty, pick bonus and an α trade-off). Training scale reference: Cals et al. 750,000 PPO steps; Krnjaic et al. 10,000 episodes | Obs: own position, remaining pick list as per-aisle features, occupancy per aisle (L2) or last-scan occupancy (L1). Actions (masked): enter planned aisle, wait for t s, swap next aisle, defer pick. Reward: negative waiting and travel time, shared team term. At about 2 s per 4 h simulated, 10,000 episodes is roughly 5.5 core-hours | **The "rule with same information does as well" trap.** Must be compared to BL3 at equal observation, with BL3's parameters tuned using the same budget; also compared at information level L1 vs L2 |
| **ML2** | **Learned priority / who-waits on top of a planner (RL-RH-PP pattern)**: the policy outputs a priority order, BL4 does the rest | RL-RH-PP repository (github.com/MikeZheng777/RL-RH-PP; PPO, GNN encoder + attention decoder, pybind11 C++ solver, gym wrapper); paper Zheng et al. 2026 | Obs: positions, targets, planned segments (L3). Action: permutation of pickers (conflict resolution order). Reward: team throughput. Planner hook needed | Training in that repo uses 80+ agents; at 2 to 8 pickers the decision is small and a rule may be as good; planner needs a segment-capacity model of narrow aisles |
| **ML3** | **Imitation/distillation of the clairvoyant or best planner** (MAPF-GPT style, or DAgger) into a small network that runs on live observations | MAPF-GPT (Andreychuk et al. 2024; arXiv 2409.00134), which imitates LaCAM; the clairvoyant expert would be BL5/BL4 | Obs as in ML1 (information level L1); expert labels from BL5 on replayed trips; action as in ML1 | Bounded by expert quality; the clairvoyant expert uses information the student does not have, so the student can only learn what is inferable; sensitive to expert data quality (MAPF-GPT authors) |

A GNN encoder over the aisle graph (Begnardi et al. 2024; Luttmann and Xie 2024/2025, code github.com/ltluttmann/marl4msprp, uses the RL4CO library) is an *option* inside ML1 or ML2, not a separate bet: it matters if generalisation across layouts is a goal; for one fixed layout the feature-based MLP of Mahmoudinazlou et al. reports being sufficient (their stated claim).

### 6.3 A protocol that avoids repeating the earlier "rules vs AI" outcome

1. Report a **matrix**: rows = information level (L0, L1, L2, L3), columns = method class (rule, planner, learner). Only compare within a row.
2. Include BL5 as the bound and BL3 as the strongest equal-information rule. If BL5 recovers little of the waiting, no method can; if BL3 recovers most of it, the learner has nothing to add at that level.
3. Give rules and learner **equal tuning budgets** (the learner's training episodes vs the same number of rule-parameter evaluations).
4. Hold out order sequences and picker counts (train on a few counts, test on others), and report seeds and variance (several of the cited results are within the noise of one SD).
5. Constrain actions to what a human can follow (Section 1, Q7).

---

## 7. Gaps and what I could not verify

- Numbers not seen (abstract-only, no figures): Chen et al. 2013 and 2016, Dauod and Won 2021, Pan et al. 2025, Torrealba-González et al., Hong et al. baseline definition, Ballestín et al. per-level results, Beeks et al. numbers, Giuffrida et al. numbers.
- Elbert et al. 2017 (route deviations) was read only through Leroy et al.'s description. The conflict with De Lombaert et al. 2026 is therefore unresolved.
- Elbert 2015 and Franzke 2017 disagree on mixed routing policies; I read the 2015 text but only the 2017 abstract.
- Training cost and RL hyper-parameters were **not found** for Mahmoudinazlou et al. (state, action, reward found; the rest of the arXiv HTML past character 68,000 was not read), Begnardi et al., RL-RH-PP and Beeks et al.
- The claim that the "420% reduction" in Mahmoudinazlou et al. is a misstatement is my reading of the arithmetic, not a confirmation from the authors.
- Whether the dynamic-picking papers (C4) model any congestion: not verified.
- Share of human-picker vs robot work on congestion: not quantified.
- An LLM-based approach to picker routing: **not found in the searched scope**; I did not search for it exhaustively.
- Public code for Chen et al., Hong et al., Hahn and Scholz, Dauod et al.: not found; k-TP/p-TP code link not captured; PIBT/LaCAM repository links not captured.
- Datasets: the PDR Challenge warehouse-picking dataset (Ichikari et al. 2019): availability and licence not verified. The wms-picking-time-prediction GitHub dataset: licence and size not verified. An HMS 2017 conference paper on a real-warehouse picker-blocking case appeared in results but I saw only a snippet.
- Search was English-language, web-only. Chinese-language literature on picker congestion (a likely source: several of the ACO and GA papers originate there) was not searched.
- "Checked" in Section 3 means re-read and arithmetic reproduced from source text I had in the session, not a second independent download of each paper.
- After a provenance pass I removed or softened items I could not trace to a source I read: Section 8 no longer lists full author lists, volumes or titles (links only); the Leroy pick count and study period, the "Belgian" label on the HMS 2017 case, an N=100 RL-RH-PP cell, and pseudo-code availability for Hahn and Scholz are not claimed. Heath et al. 2013, Ho and Chien 2006 and Parikh and Meller 2008 are mentioned only as cited by sources I read; I have no link for them.

---

## 8. Reference list

How to read this list. Entries are "first author et al. (year), short descriptor", then the link. The descriptors are my own short paraphrases, not exact titles, and full author lists, volumes and page numbers are deliberately left out because I did not capture them from the sources. The link is authoritative. Links were taken from search results; I did not open every one a second time.

**Surveys and anchors**
- de Koster et al. (2007), order picking design and control review (EJOR). https://doi.org/10.1016/j.ejor.2006.07.009
- van Gils et al. (2018), combining order picking planning problems (EJOR). https://doi.org/10.1016/j.ejor.2017.09.002
- Boysen et al. (2019), warehousing in the e-commerce era (EJOR). https://doi.org/10.1016/j.ejor.2018.08.023
- Masae et al. (2020), order picker routing review (IJPE). https://doi.org/10.1016/j.ijpe.2019.107564
- Vanheusden et al., practical factors in order picking planning (IJPR). https://documentserver.uhasselt.be/bitstream/1942/37241/1/Vanheusden%20et%20al.%20IJPR2022.pdf
- Casella et al. (2023), order picking trends 2007 to 2022. https://www.tandfonline.com/doi/full/10.1080/21693277.2023.2191115
- Stern et al. (2019), MAPF definitions, variants and benchmarks (SoCS). https://doi.org/10.1609/socs.v10i1.18510
- Alkazzi and Okumura (2024), machine learning for MAPF review. https://ieeexplore.ieee.org/document/10506521

**Blocking and congestion models**
- Gue et al. (2006), pick density in narrow-aisle areas. https://doi.org/10.1080/07408170600809341
- Parikh and Meller (2009), picker blocking in wide-aisle systems. https://doi.org/10.1080/07408170802108518
- Parikh and Meller (2010), worker blocking in narrow aisles with non-deterministic pick time. https://doi.org/10.1080/07408170903171043
- Furmans et al. (2009), queueing models for manual order picking with blocking. https://doi.org/10.2195/lj_ref_furmans_2092_092009
- Huber (2011), throughput of manual order picking with congestion (KIT). https://doi.org/10.5445/ksp/1000024813
- Pan and Wu (2012), throughput with multiple pickers and aisle congestion. https://doi.org/10.1016/j.cor.2011.09.022
- Pan, Shih and Wu (2012), storage assignment with travel distance and blocking. https://doi.org/10.1016/j.cie.2011.11.001
- Bahrami et al. (2017), picker blocking in manual order picking (Procedia Manuf.). https://doi.org/10.1016/j.promfg.2017.07.317
- Elbert et al. (2015), agent-based picker blocking analysis (WSC). https://www.informs-sim.org/wsc15papers/441.pdf
- Franzke et al. (2017), storage assignment and routing effects on blocking (IJLM). https://doi.org/10.1108/ijlm-04-2016-0095
- Hagspihl and Visagie (2014), picking-line simulation validated on real data. https://doi.org/10.7166/25-3-886
- Koreis and Klumpp (2026), blocking effects in real pick-event data (IJPE). https://doi.org/10.1016/j.ijpe.2026.109928
- HMS 2017 conference paper, real-warehouse blocking case (snippet only). http://www.msc-les.org/proceedings/hms/2017/HMS2017_53.pdf

**Congestion-aware control**
- Hong et al. (2012), batch picking with picker blocking (EJOR). https://doi.org/10.1016/j.ejor.2012.03.045
- Chen et al. (2013), ACO routing for two pickers with congestion (CIE). https://doi.org/10.1016/j.cie.2013.06.013
- Chen et al. (2016), ACO online routing for multiple pickers (J. Intell. Manuf.). https://doi.org/10.1007/s10845-014-0871-1
- Hahn and Scholz (2017), waiting-time minimisation in narrow aisles. https://fww.ovgu.de/fww_media/femm/femm_2017/2017_06.pdf ; https://doi.org/10.24352/ub.ovgu-2018-560
- Dauod et al. (2018), distributed coordination protocol (Procedia Manuf.). https://doi.org/10.1016/j.promfg.2018.10.084
- Dauod and Won (2021), real-time order picking planning (IJPR). https://doi.org/10.1080/00207543.2021.1961037
- Torrealba-Gonzalez et al., joint batching and routing with congestion. https://hal.science/hal-04865813 ; https://hal.science/hal-04391103
- Pan et al. (2025), dynamic batching and routing with congestion (Swarm Evol. Comput.). https://doi.org/10.1016/j.swevo.2025.102109
- Eydi et al. (2020), routing with congestion and aisle width. https://doi.org/10.24200/sci.2020.54729.4222
- Srivilas and Cherntanomwong (2017), ACO routing with visible-light positioning. https://doi.org/10.1109/ieecon.2017.8075830
- Charles University thesis, multi-agent picker routing. https://dspace.cuni.cz/bitstream/handle/20.500.11956/148349/130316027.pdf?sequence=1

**Dynamic or interventionist picking and information level**
- Lu et al. (2016), dynamic order picking algorithm (EJOR). https://doi.org/10.1016/j.ejor.2015.06.074
- Giannikas et al. (2017), interventionist strategy, two case studies (IJPE). https://doi.org/10.1016/j.ijpe.2017.04.002
- Atashi Khoei et al., dynamic management of order pickers. https://researchportal.bath.ac.uk/en/publications/on-the-dynamic-management-of-order-pickers-modelling-solution-app/ ; conference version https://digitalcommons.georgiasouthern.edu/cgi/viewcontent.cgi?article=1151&context=imhrc
- Ballestin et al. (2013), static and dynamic policies with RFID (CIE). https://doi.org/10.1016/j.cie.2013.09.020
- Sangani and Nof (2026), AMR-assisted picking synchronisation (IJAMT). https://doi.org/10.1007/s00170-026-19118-x
- Schyga et al. (2023), location data requirements for intralogistics. https://doi.org/10.15488/13429
- Smart navigation via strategic communications (Liverpool repository). https://livrepository.liverpool.ac.uk/3184730/1/Manuscript_Smart%20Navigation_Final%20version.pdf

**Learned methods**
- Cals et al. (2021), order batching and sequencing with deep RL. https://arxiv.org/pdf/2006.09507
- Beeks et al. (2022), multi-objective online batching with deep RL (ICAPS). https://doi.org/10.1609/icaps.v32i1.19829
- Mahmoudinazlou et al. (2025), dynamic order picking with deep RL (COR). https://doi.org/10.1016/j.cor.2025.107112 ; https://arxiv.org/html/2408.01656v2
- Luttmann and Xie (2024), neural combinatorial optimisation for mixed-shelves picker routing (ICAPS). https://doi.org/10.1609/icaps.v34i1.31494 ; follow-up https://arxiv.org/abs/2502.10233 ; code https://github.com/ltluttmann/marl4msprp
- Begnardi et al. (2024), two-sided online bipartite matching in collaborative picking (PMLR). https://proceedings.mlr.press/v222/begnardi24a/begnardi24a.pdf ; code https://github.com/ai-for-decision-making-tue/DRL-TOBM-CPR
- Krnjaic et al. (2024), scalable MARL with robotic and human co-workers (IROS). https://doi.org/10.1109/iros58592.2024.10802813 ; https://arxiv.org/html/2212.11498v3 ; environment https://github.com/uoe-agents/task-assignment-robotic-warehouse
- Wang et al. (2025), multi-tour picking with attention-aware deep RL (RCIM). https://doi.org/10.1016/j.rcim.2025.102959
- Role-based multi-robot coordination with RL task selection (Sci. Rep. 2026, snippet only). https://doi.org/10.1038/s41598-026-63868-3

**MAPF and robustness**
- Ma et al. (2019), PBS. https://www2.cs.sfu.ca/~hangma/pub/aaai19a.pdf
- Li et al. (2021), RHCR (AAAI). https://doi.org/10.1609/aaai.v35i13.17344 ; code https://github.com/Jiaoyang-Li/RHCR
- Zheng et al. (2026), RL-RH-PP (JAIR). https://doi.org/10.1613/jair.1.20611 ; https://arxiv.org/html/2603.23838 ; code https://github.com/MikeZheng777/RL-RH-PP
- Skrynnik et al. (2025), POGEMA benchmark (ICLR). https://proceedings.iclr.cc/paper_files/paper/2025/file/10d19888a94f390e58f922ab3937e1cb-Paper-Conference.pdf
- Skrynnik et al. (2024), Follower (AAAI). https://doi.org/10.1609/aaai.v38i16.29704
- Andreychuk et al. (2024), MAPF-GPT. https://arxiv.org/html/2409.00134v3
- Veerapaneni et al. (2024), learnt local MAPF policies with heuristic search (ICAPS). https://doi.org/10.1609/icaps.v34i1.31522
- Giuffrida et al. (2025), learning-based MAPF in warehouses (Robot. Auton. Syst.). https://doi.org/10.1016/j.robot.2025.105149
- Atzmon et al. (2020), robust MAPF (JAIR). https://jair.org/index.php/jair/article/view/11734
- Ma et al. (2017), MAPF with delay probabilities (AAAI). https://doi.org/10.1609/aaai.v31i1.11035
- Atzmon et al. (2020), k-robust plans (ICAPS). https://doi.org/10.1609/icaps.v30i1.6642
- Lodigiani et al. (2023), robust pickup and delivery with delays (ECMR). https://doi.org/10.1109/ecmr59166.2023.10256381
- Kudo and Cai (2025), human-in-the-loop MAPD. https://ieeexplore.ieee.org/document/11151327
- Lifelong MAPF with workers (AAAI-25 workshop). https://womapf.github.io/aaai-25/pdf/Submission_22.pdf

**Human factors**
- Leroy et al. (2025), route deviations in voice picking (IFAC-PapersOnLine). https://doi.org/10.1016/j.ifacol.2025.09.006 ; thesis https://hdl.handle.net/1942/47873
- De Lombaert et al. (2026), heuristics vs optimal routing under deviation (Oper. Manag. Res.). https://doi.org/10.1007/s12063-026-00588-x
- Elbert et al. (2017), effects of route deviations (CIE; read only through Leroy et al.). https://doi.org/10.1016/j.cie.2016.11.033
- Glock et al. (2017), maverick picking (IJPR). https://doi.org/10.1080/00207543.2016.1252862
- Bal et al. (2022), head-worn displays for picking (IJLM). https://doi.org/10.1108/ijlm-12-2021-0570
- Setayesh et al. (2021), human-system errors in manual picking (IJPR). https://doi.org/10.1080/00207543.2021.1991022
- De Lombaert et al. (2024), involving pickers in operational decisions. https://hdl.handle.net/1942/45238
- Gait and cognitive functions in a picking context (2019). https://dl.acm.org/doi/10.1007/978-3-030-22341-0_33

**Datasets and validation data**
- Furlan de Assis et al. (2025), footwear-manufacturer order picking dataset (Data in Brief). https://doi.org/10.1016/j.dib.2025.111837 ; data https://data.mendeley.com/datasets/pf2w725pw3/1 (the data paper states there are no timestamps or continuous trajectories)
- Niemann et al. (2026), DaRA multi-sensor warehouse dataset. https://zenodo.org/records/10468175 ; paper https://www.mdpi.com/1424-8220/26/2/739
- Ichikari et al. (2019), PDR Challenge indoor localisation in a warehouse. https://pmc.ncbi.nlm.nih.gov/articles/PMC6412289/
- WMS picking-time prediction dataset (GitHub). https://github.com/samrabehic/wms-picking-time-prediction-dataset-results
- IPos UWB sample events (TU Dresden). https://git-st.inf.tu-dresden.de/ipos-public/project
