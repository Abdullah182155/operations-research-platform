# Solver comparison and independent verification

## Run record

Benchmark source commit `e947ce5da5e909d5784c240a3acd0b45c329bd01`, run from a clean checkout. Platform `Linux-6.6.87.2-microsoft-standard-WSL2-x86_64-with-glibc2.35`, Python 3.12.16. Budget 2.0 s per solve, two repetitions for main cases, one for edge cases. The short time-limit probes use 1 ms and 50 ms. See the environment record for CPU, RAM and versions.

Road source SHA-256 `10d7bc10f03aab920f76776d8a0a939f03bc76d89c2d03f6844188b37276c0df`. The source is the Task 2 Egypt OSRM table. The deterministic synthetic orders use connected grid coordinates, with repeated locations when the 500-stop case exceeds the connected source points. Distances and travel times are rounded half-up to integer metres and seconds. Snapshot and matrix hashes, sizes and preparation times are in [the manifest](solver-results.manifest.json).

Raw candidates, native statuses, verification results and stage measurements are in [solver-results.jsonl](solver-results.jsonl). [solver-summary.csv](solver-summary.csv) contains medians and ranges for quality, costs, timing, CPU and memory. The source table and compressed snapshots remain in the local WSL run directory.

Run outcomes: FEASIBLE 94, INFEASIBLE_PROVEN 1, INVALID_INPUT 6, NO_FEASIBLE_CANDIDATE 1, PARTIAL 36, TIMEOUT_NO_CANDIDATE 1, UNSUPPORTED 22, VERIFIER_FAILED 1. 131 candidates were checked; 0 had an objective difference. A rejected candidate is never counted as verified.

## Comparison

Values are medians with min–max when different. Objective values use the synthetic policy for that row. Only independently verified candidates contribute to quality columns. Solve time excludes model build. RSS is the worker process peak.

### Track A · shared hard windows

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 10 | distance | ortools | FEASIBLE | 10 | 1 | 79,630 | 0 | 2,000 (1,999–2,000) | 52.4 (52.3–52.6) |
| baseline | 10 | distance | pyvrp | FEASIBLE | 10 | 1 | 79,630 | 0 | 2,001 (2,001–2,001) | 41.1 |
| baseline | 10 | distance | vroom | FEASIBLE | 10 | 1 | 79,630 | 0 | 7 (6–8) | 74.1 (74.0–74.2) |
| baseline | 50 | distance | ortools | FEASIBLE | 50 | 3 | 196,631 | 0 | 2,000 (2,000–2,000) | 55.2 (55.1–55.3) |
| baseline | 50 | distance | pyvrp | FEASIBLE | 50 | 3 | 189,440 | 0 | 2,008 (2,004–2,011) | 41.6 (41.6–41.7) |
| baseline | 50 | distance | vroom | FEASIBLE | 50 | 3 | 191,122 | 0 | 216 (213–218) | 75.1 (75.0–75.2) |
| baseline | 100 | distance | ortools | FEASIBLE | 100 | 6 | 341,902 (340,196–343,609) | 0 | 2,002 (2,001–2,002) | 59.3 |
| baseline | 100 | distance | pyvrp | FEASIBLE | 100 | 5 | 303,233 | 0 | 2,014 (2,013–2,016) | 44.3 (44.2–44.4) |
| baseline | 100 | distance | vroom | FEASIBLE | 100 | 6 | 312,440 | 0 | 978 (971–986) | 77.1 (77.0–77.2) |
| baseline | 250 | distance | ortools | FEASIBLE | 250 | 14 | 666,088 | 0 | 2,001 (2,001–2,001) | 72.3 (72.3–72.3) |
| baseline | 250 | distance | pyvrp | FEASIBLE | 250 | 14 | 577,349 | 0 | 2,046 (2,045–2,047) | 58.7 (58.7–58.7) |
| baseline | 250 | distance | vroom | FEASIBLE | 250 | 13 | 613,226 (612,835–613,617) | 0 | 2,043 (2,041–2,045) | 86.0 (85.9–86.1) |
| baseline | 500 | distance | ortools | FEASIBLE | 500 | 28 | 1,209,966 (1,209,826–1,210,105) | 0 | 2,002 (2,002–2,002) | 102.8 (102.7–102.9) |
| baseline | 500 | distance | pyvrp | FEASIBLE | 500 | 27 | 1,039,558 | 0 | 2,137 (2,135–2,140) | 98.5 (98.5–98.5) |
| baseline | 500 | distance | vroom | FEASIBLE | 500 | 26 | 1,109,238 | 0 | 2,059 (2,056–2,062) | 114.4 (114.3–114.4) |

### Fixed-depot and compatibility subsets

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| compatibility | 10 | distance | ortools | PARTIAL | 6 | 2 | 297,216 | 0 | 2,000 (2,000–2,000) | 52.7 (52.6–52.7) |
| compatibility | 10 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 10 | distance | vroom | PARTIAL | 6 | 2 | 297,216 | 0 | 3 (3–3) | 74.2 (74.1–74.3) |
| compatibility | 50 | distance | ortools | PARTIAL | 49 | 4 | 359,046 | 0 | 2,000 (2,000–2,000) | 55.4 (55.3–55.6) |
| compatibility | 50 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 50 | distance | vroom | PARTIAL | 49 | 4 | 349,585 | 0 | 54 (50–58) | 74.9 (74.9–74.9) |
| compatibility | 100 | distance | ortools | PARTIAL | 99 | 6 | 548,603 | 0 | 2,001 (2,000–2,001) | 59.4 |
| compatibility | 100 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 100 | distance | vroom | PARTIAL | 99 | 7 | 512,572 | 0 | 350 (350–351) | 76.9 (76.7–77.2) |
| compatibility | 250 | distance | ortools | PARTIAL | 249 | 15 | 1,045,375 | 0 | 2,000 (2,000–2,001) | 72.6 (72.5–72.6) |
| compatibility | 250 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 250 | distance | vroom | PARTIAL | 249 | 15 | 928,342 | 0 | 2,015 (2,013–2,016) | 87.6 (87.3–87.8) |
| compatibility | 500 | distance | ortools | PARTIAL | 499 | 29 | 1,879,702 (1,878,311–1,881,094) | 0 | 2,013 (2,013–2,014) | 103.4 (103.2–103.6) |
| compatibility | 500 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 500 | distance | vroom | PARTIAL | 499 | 28 | 1,648,240 (1,647,132–1,649,347) | 0 | 2,024 (2,008–2,039) | 115.0 (114.9–115.1) |
| multi_depot | 10 | distance | ortools | FEASIBLE | 10 | 2 | 121,021 | 0 | 2,000 (1,999–2,000) | 52.4 (52.4–52.5) |
| multi_depot | 10 | distance | pyvrp | FEASIBLE | 10 | 2 | 121,021 | 0 | 2,001 (2,001–2,002) | 41.1 |
| multi_depot | 10 | distance | vroom | FEASIBLE | 10 | 2 | 121,021 | 0 | 4 (3–4) | 74.0 (73.9–74.1) |
| multi_depot | 50 | distance | ortools | FEASIBLE | 50 | 4 | 257,460 | 0 | 2,000 (2,000–2,001) | 55.2 (55.2–55.3) |
| multi_depot | 50 | distance | pyvrp | FEASIBLE | 50 | 4 | 253,408 | 0 | 2,004 (2,003–2,004) | 41.1 |
| multi_depot | 50 | distance | vroom | FEASIBLE | 50 | 4 | 258,294 | 0 | 129 (125–132) | 75.1 (74.8–75.3) |
| multi_depot | 100 | distance | ortools | FEASIBLE | 100 | 6 | 407,278 | 0 | 2,001 (2,000–2,001) | 59.0 (58.9–59.0) |
| multi_depot | 100 | distance | pyvrp | FEASIBLE | 100 | 6 | 393,474 | 0 | 2,012 (2,011–2,012) | 42.4 (42.4–42.4) |
| multi_depot | 100 | distance | vroom | FEASIBLE | 100 | 6 | 402,407 | 0 | 607 (597–616) | 77.0 (76.8–77.2) |
| multi_depot | 250 | distance | ortools | FEASIBLE | 250 | 15 | 851,724 | 0 | 2,001 (2,000–2,002) | 72.8 (72.8–72.9) |
| multi_depot | 250 | distance | pyvrp | FEASIBLE | 250 | 14 | 722,004 (719,385–724,623) | 0 | 2,030 (2,030–2,031) | 51.5 |
| multi_depot | 250 | distance | vroom | FEASIBLE | 250 | 14 | 753,284 | 0 | 2,037 (2,034–2,039) | 87.0 (86.8–87.3) |
| multi_depot | 500 | distance | ortools | FEASIBLE | 500 | 29 | 1,537,776 (1,537,600–1,537,953) | 0 | 2,002 (2,002–2,003) | 102.7 (102.6–102.7) |
| multi_depot | 500 | distance | pyvrp | FEASIBLE | 500 | 27 | 1,278,508 | 0 | 2,092 (2,092–2,092) | 82.7 |
| multi_depot | 500 | distance | vroom | FEASIBLE | 500 | 26 | 1,374,568 | 0 | 2,031 (2,030–2,032) | 115.2 (115.0–115.4) |

### Track B · full constraints and objective policies

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 10 | distance | ortools | PARTIAL | 6 | 2 | 301,496 | 1,070 | 2,000 (2,000–2,001) | 53.7 (53.6–53.7) |
| full | 10 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 10 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 10 | operating | ortools | PARTIAL | 6 | 2 | 577,068 | 1,070 | 2,000 (2,000–2,000) | 53.7 (53.6–53.7) |
| full | 10 | time | ortools | PARTIAL | 6 | 2 | 128,211 | 0 | 2,000 (2,000–2,001) | 53.7 (53.7–53.7) |
| full | 50 | distance | ortools | FEASIBLE | 50 | 5 | 426,089 | 18,257 | 2,001 (2,001–2,002) | 56.7 (56.4–56.9) |
| full | 50 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 50 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 50 | operating | ortools | FEASIBLE | 50 | 5 | 826,490 | 20,033 | 2,001 (2,000–2,002) | 56.6 (56.6–56.7) |
| full | 50 | time | ortools | FEASIBLE | 50 | 5 | 96,466 | 16,236 | 2,001 (2,001–2,001) | 56.7 |
| full | 100 | distance | ortools | FEASIBLE | 100 | 10 | 645,000 | 22,825 | 2,001 (2,000–2,001) | 61.1 (61.0–61.1) |
| full | 100 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 100 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 100 | operating | ortools | FEASIBLE | 100 | 10 | 1,344,799 | 29,157 | 2,001 (2,000–2,001) | 60.8 (60.7–60.9) |
| full | 100 | time | ortools | FEASIBLE | 100 | 10 | 110,053 | 14,407 | 2,009 (2,000–2,018) | 60.7 |
| full | 250 | distance | ortools | FEASIBLE | 250 | 19 | 1,462,428 (1,459,132–1,465,723) | 73,791 (72,766–74,816) | 2,001 (2,001–2,002) | 75.4 (75.4–75.4) |
| full | 250 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 250 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 250 | operating | ortools | FEASIBLE | 250 | 18 | 2,733,946 (2,731,244–2,736,647) | 91,602 (90,720–92,485) | 2,001 (2,000–2,001) | 75.3 (75.3–75.4) |
| full | 250 | time | ortools | FEASIBLE | 250 | 24 | 370,855 (367,343–374,367) | 60,414 (59,505–61,322) | 2,001 (2,001–2,001) | 75.4 (75.4–75.5) |
| full | 500 | distance | ortools | FEASIBLE | 500 | 32 (32–33) | 4,089,747 (4,060,629–4,118,865) | 549,459 (541,501–557,417) | 2,009 (2,001–2,016) | 107.9 (107.9–107.9) |
| full | 500 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 500 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 500 | operating | ortools | FEASIBLE | 500 | 33 | 6,264,762 (6,254,125–6,275,399) | 486,539 (484,330–488,748) | 2,006 (2,005–2,008) | 107.4 (107.4–107.5) |
| full | 500 | time | ortools | FEASIBLE | 500 | 32 (31–34) | 2,473,790 (2,398,004–2,549,576) | 571,806 (552,159–591,452) | 2,009 (2,001–2,017) | 107.6 (107.5–107.7) |

## Edge cases

| Family | Solver | Outcomes | Verified candidates |
| --- | --- | --- | ---: |
| aggregate_deficit | ortools | PARTIAL | 1/1 |
| aggregate_deficit | pyvrp | PARTIAL | 1/1 |
| aggregate_deficit | vroom | PARTIAL | 1/1 |
| colocated | ortools | FEASIBLE | 1/1 |
| colocated | pyvrp | FEASIBLE | 1/1 |
| colocated | vroom | FEASIBLE | 1/1 |
| invalid_matrix | ortools | INVALID_INPUT | 0/1 |
| invalid_matrix | pyvrp | INVALID_INPUT | 0/1 |
| invalid_matrix | vroom | INVALID_INPUT | 0/1 |
| invalid_window | ortools | INVALID_INPUT | 0/1 |
| invalid_window | pyvrp | INVALID_INPUT | 0/1 |
| invalid_window | vroom | INVALID_INPUT | 0/1 |
| mandatory_infeasible | ortools | INFEASIBLE_PROVEN | 0/1 |
| mandatory_infeasible | pyvrp | NO_FEASIBLE_CANDIDATE | 0/1 |
| mandatory_infeasible | vroom | VERIFIER_FAILED | 0/1 |
| oversized | ortools | PARTIAL | 1/1 |
| oversized | pyvrp | PARTIAL | 1/1 |
| oversized | vroom | PARTIAL | 1/1 |
| tight_windows | ortools | PARTIAL | 1/1 |
| tight_windows | pyvrp | PARTIAL | 1/1 |
| tight_windows | vroom | PARTIAL | 1/1 |
| time_limit_candidate | ortools | FEASIBLE | 1/1 |
| time_limit_short | ortools | TIMEOUT_NO_CANDIDATE | 0/1 |
| unreachable | ortools | PARTIAL | 1/1 |
| unreachable | pyvrp | UNSUPPORTED | 0/1 |
| unreachable | vroom | UNSUPPORTED | 0/1 |
| volume | ortools | FEASIBLE | 1/1 |
| volume | pyvrp | FEASIBLE | 1/1 |
| volume | vroom | FEASIBLE | 1/1 |
| weight | ortools | FEASIBLE | 1/1 |
| weight | pyvrp | FEASIBLE | 1/1 |
| weight | vroom | FEASIBLE | 1/1 |

## Objective trade-offs

The same verified full-case routes were rescored under each policy. [Cross-scores](policy-cross-scores.csv) include every size and repeat. The 500-stop medians follow.

| Optimized for | Distance m | Driving s | Vehicles | Unassigned | Late s | Distance score | Time score | Operating score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| distance | 1,843,161 (1,841,197–1,845,125) | 166,556 (166,182–166,931) | 32 (32–33) | 0 | 549,459 (541,501–557,417) | 4,089,747 (4,060,629–4,118,865) | 2,383,892 (2,352,735–2,415,050) | 6,465,078 (6,439,547–6,490,608) |
| time | 1,952,415 (1,925,163–1,979,667) | 167,068 (165,168–168,968) | 32 (31–34) | 0 | 571,806 (552,159–591,452) | 4,288,387 (4,239,303–4,337,471) | 2,473,790 (2,398,004–2,549,576) | 6,774,506 (6,759,874–6,789,138) |
| operating | 1,866,560 (1,865,463–1,867,657) | 167,662 (167,531–167,793) | 33 | 0 | 486,539 (484,330–488,748) | 3,862,216 (3,852,283–3,872,149) | 2,133,618 (2,124,913–2,142,323) | 6,264,762 (6,254,125–6,275,399) |

## Soft-window sensitivity

One factor changes at a time from the 10,800 s cap and rate 4. All scores below are recomputed at the common rate 4 for comparison. Caps change the feasible set. [Sensitivity runs](solver-sensitivity.jsonl) and [manifest](solver-sensitivity.manifest.json) retain the native scores and routes.

| Cap s | Rate | Stops | Outcomes | Served | Late s | Vehicles | Common score |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 10800 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 10800 | 4 | 50 | FEASIBLE | 50 | 18,257 | 5 | 426,089 |
| 10800 | 4 | 100 | FEASIBLE | 100 | 22,825 | 10 | 645,000 |
| 10800 | 4 | 250 | FEASIBLE | 250 | 73,791 (72,766–74,816) | 19 | 1,462,428 (1,459,132–1,465,723) |
| 10800 | 4 | 500 | FEASIBLE | 500 | 549,459 (541,501–557,417) | 32 (32–33) | 4,089,747 (4,060,629–4,118,865) |
| 1800 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 1800 | 4 | 50 | PARTIAL | 47 | 5,124 | 5 | 487,550 |
| 1800 | 4 | 100 | FEASIBLE | 100 | 17,031 | 8 | 670,736 |
| 1800 | 4 | 250 | FEASIBLE | 250 | 25,692 | 20 | 1,286,674 |
| 1800 | 4 | 500 | FEASIBLE | 500 | 107,659 (106,900–108,418) | 37 | 2,812,308 (2,808,119–2,816,497) |
| 5400 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 5400 | 4 | 50 | FEASIBLE | 50 | 18,257 | 5 | 426,089 |
| 5400 | 4 | 100 | FEASIBLE | 100 | 20,377 | 10 | 650,240 |
| 5400 | 4 | 250 | FEASIBLE | 250 | 75,440 (74,311–76,568) | 21 | 1,499,326 (1,490,636–1,508,016) |
| 5400 | 4 | 500 | FEASIBLE | 500 | 346,515 (328,073–364,957) | 32 | 3,479,105 (3,424,435–3,533,775) |
| 10800 | 1 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 10800 | 1 | 50 | FEASIBLE | 50 | 37,932 | 4 | 461,566 |
| 10800 | 1 | 100 | FEASIBLE | 100 | 34,628 | 10 | 657,626 |
| 10800 | 1 | 250 | FEASIBLE | 250 | 141,766 (140,745–142,786) | 17 | 1,618,003 (1,613,190–1,622,816) |
| 10800 | 1 | 500 | FEASIBLE | 500 | 563,558 (562,575–564,542) | 31 | 4,129,536 (4,123,250–4,135,823) |
| 10800 | 12 | 10 | PARTIAL | 6 | 0 | 2 | 309,328 |
| 10800 | 12 | 50 | PARTIAL | 48 | 8,867 | 5 | 461,637 |
| 10800 | 12 | 100 | FEASIBLE | 100 | 15,767 | 10 | 651,249 |
| 10800 | 12 | 250 | FEASIBLE | 250 | 72,912 (67,954–77,870) | 22 (22–23) | 1,637,352 (1,632,268–1,642,437) |
| 10800 | 12 | 500 | FEASIBLE | 500 | 547,658 (545,516–549,800) | 35 | 4,119,965 (4,111,285–4,128,645) |

## Modeling and limitations

Track A uses the same directed matrices, active weight/volume limits, hard service-start windows, service times, fixed shifts, maximum duration and optional orders. The common score is distance + vehicle fixed cost + unassigned penalty. VROOM optimizes its native priority and route costs. Its score adds the drop penalty after solving, so its objective search lacks exact drop-penalty parity.

The multi-depot PyVRP adapter solves independent fixed-depot subproblems with the total budget split equally. VROOM represents depot/vehicle compatibility with skills. Its maximum driving time is supplemented by a fixed-start shift-end bound to cover waiting and service. The full Track B adds arbitrary compatibility and bounded, penalized soft windows. OR-Tools runs all three policies. The PyVRP and VROOM adapters mark the full soft-window case unsupported. PyVRP also marks arbitrary compatibility unsupported.

Policies use synthetic integer scales. Distance uses 1 per metre, fixed 1,500 and drop 50,000. Time uses 1 per driving second, fixed 600 and drop 30,000. Operating proxy uses 2 per metre, 3 per driving second, fixed 2,500 and drop 90,000. Soft lateness costs 4 per second with a 10,800-second cap. These are benchmark weights, not measured operating costs. Objective totals across policies have different scales and cannot be ranked directly.

OR-Tools uses parallel cheapest insertion and guided local search with a wall-clock limit. PyVRP uses seed 42 and its runtime stopping criterion. VROOM uses exploration level 3 and one thread. Only an explicit native optimal status counts as a proof. A time-limited feasible result is not a proof of optimality. VROOM may return unassigned mandatory jobs; the independent verifier rejects those candidates. Unassigned reasons identify direct capacity/compatibility conflicts where possible and otherwise say `SOLVER_LEFT_UNASSIGNED`.

Each run loads precomputed OSRM data. Queue wait is inapplicable, and OSRM query latency is measured in Task 2. Process wall time includes startup, loading, model build, solving and verification. Peak system use is sampled from WSL `/proc/meminfo`; other host activity and filesystem cache were not controlled. The benchmark runs sequentially. A final solver and objective policy require owner review of correctness, coverage, resource use and licensing.

## Decision inputs

OR-Tools is the broadest tested candidate for the full constraints. PyVRP is a useful hard-window comparison, with fixed-depot decomposition and no arbitrary compatibility in this adapter. VROOM returned small cases quickly, with the native drop-priority limitation described above. Review the quality and runtime ranges before selecting a solver.

The installed package metadata reports OR-Tools Apache 2.0, PyVRP MIT and pyvroom BSD-2-Clause. A distribution-wide dependency and license review remains open. See the [VROOM API](https://github.com/VROOM-Project/vroom/blob/master/docs/API.md) and [PyVRP concepts](https://pyvrp.org/stable/setup/concepts.html) for model semantics.

The 50 ms candidate probe did not establish `TIMEOUT_WITH_CANDIDATE` coverage. The CPU was an i7-1165G7 and WSL2 had no explicit memory cap; see the environment record.

For the 500-stop hard-window baseline, median common scores were ortools 1,209,966 (1,209,826–1,210,105), pyvrp 1,039,558, vroom 1,109,238. Lower is better for this policy. This is one synthetic instance per size and two runs, with no global optimality proof.

## Reproduce

```bash
commit=$(git rev-parse HEAD)
python benchmarks/phase-2/solvers/run-solvers.py --output /tmp/solver-results.jsonl --budget 2 --commit "$commit"
python benchmarks/phase-2/solvers/run-solvers.py --output /tmp/solver-sensitivity.jsonl --budget 2 --sensitivity --commit "$commit"
python benchmarks/phase-2/solvers/summarize-solvers.py --results /tmp/solver-results.jsonl
```

Run in WSL after Tasks 1 and 2. The output directory must be writable. The runner saves the manifest alongside the JSONL. Replay each result file with `python benchmarks/phase-2/solvers/audit-solver-results.py /tmp/solver-results.jsonl` and the corresponding sensitivity file. The audit requires the local snapshot directory recorded in the manifest.
