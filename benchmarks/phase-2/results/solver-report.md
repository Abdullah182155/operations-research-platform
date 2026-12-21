# Solver comparison and independent verification

## Run record

Base commit `8e1f05e` with the benchmark working-tree changes. Platform `Linux-6.6.87.2-microsoft-standard-WSL2-x86_64-with-glibc2.35`, Python 3.12.16. Budget 2.0 s per solve, two repetitions for main cases, one for edge cases. The short time-limit probes use 1 ms and 50 ms. See the environment record for CPU, RAM and versions.

Road source SHA-256 `10d7bc10f03aab920f76776d8a0a939f03bc76d89c2d03f6844188b37276c0df`. The source is the Task 2 Egypt OSRM table. The deterministic synthetic orders use connected grid coordinates, with repeated locations when the 500-stop case exceeds the connected source points. Distances and travel times are rounded half-up to integer metres and seconds. Snapshot and matrix hashes, sizes and preparation times are in [the manifest](solver-results.manifest.json).

Raw candidates, native statuses, verification results and stage measurements are in [solver-results.jsonl](solver-results.jsonl). [solver-summary.csv](solver-summary.csv) contains medians and ranges for quality, costs, timing, CPU and memory. The source table and compressed snapshots remain in the local WSL run directory.

Run outcomes: FEASIBLE 94, INFEASIBLE_PROVEN 1, INVALID_INPUT 6, NO_FEASIBLE_CANDIDATE 1, PARTIAL 35, TIMEOUT_NO_CANDIDATE 1, UNSUPPORTED 20, VERIFIER_FAILED 1. 130 candidates were checked; 0 had an objective difference. A rejected candidate is never counted as verified.

## Comparison

Values are medians with min–max when different. Objective values use the synthetic policy for that row. Only independently verified candidates contribute to quality columns. Solve time excludes model build. RSS is the worker process peak.

### Track A · shared hard windows

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 10 | distance | ortools | FEASIBLE | 10 | 1 | 79,630 | 0 | 2,001 (2,001–2,001) | 52.0 (52.0–52.0) |
| baseline | 10 | distance | pyvrp | FEASIBLE | 10 | 1 | 79,630 | 0 | 2,001 (2,001–2,002) | 40.9 |
| baseline | 10 | distance | vroom | FEASIBLE | 10 | 1 | 79,630 | 0 | 6 (6–7) | 74.0 (74.0–74.0) |
| baseline | 50 | distance | ortools | FEASIBLE | 50 | 3 | 192,890 | 0 | 2,000 (2,000–2,000) | 55.0 (55.0–55.0) |
| baseline | 50 | distance | pyvrp | FEASIBLE | 50 | 3 | 189,440 | 0 | 2,005 (2,005–2,005) | 41.4 (41.4–41.5) |
| baseline | 50 | distance | vroom | FEASIBLE | 50 | 3 | 191,122 | 0 | 197 (182–213) | 75.3 (75.2–75.4) |
| baseline | 100 | distance | ortools | FEASIBLE | 100 | 6 | 337,916 | 0 | 2,003 (2,000–2,006) | 59.1 (59.0–59.1) |
| baseline | 100 | distance | pyvrp | FEASIBLE | 100 | 5 | 303,233 | 0 | 2,013 (2,013–2,013) | 44.4 |
| baseline | 100 | distance | vroom | FEASIBLE | 100 | 6 | 312,440 | 0 | 965 (914–1,016) | 76.9 (76.8–77.0) |
| baseline | 250 | distance | ortools | FEASIBLE | 250 | 14 | 664,959 (663,364–666,554) | 0 | 2,001 (2,001–2,002) | 72.1 (72.0–72.1) |
| baseline | 250 | distance | pyvrp | FEASIBLE | 250 | 14 | 577,349 | 0 | 2,044 (2,044–2,044) | 58.4 (58.2–58.5) |
| baseline | 250 | distance | vroom | FEASIBLE | 250 | 13 | 612,098 (609,554–614,641) | 0 | 2,056 (2,054–2,058) | 86.2 (86.0–86.5) |
| baseline | 500 | distance | ortools | FEASIBLE | 500 | 28 | 1,209,646 (1,209,465–1,209,826) | 0 | 2,003 (2,002–2,003) | 102.6 (102.4–102.9) |
| baseline | 500 | distance | pyvrp | FEASIBLE | 500 | 27 | 1,039,558 | 0 | 2,141 (2,136–2,147) | 98.1 (97.9–98.2) |
| baseline | 500 | distance | vroom | FEASIBLE | 500 | 26 | 1,113,440 (1,109,238–1,117,643) | 0 | 2,058 (2,056–2,060) | 114.1 (114.0–114.2) |

### Fixed-depot and compatibility subsets

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| compatibility | 10 | distance | ortools | PARTIAL | 6 | 2 | 297,216 | 0 | 2,001 (2,000–2,001) | 52.5 (52.4–52.6) |
| compatibility | 10 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 10 | distance | vroom | PARTIAL | 6 | 2 | 297,216 | 0 | 2 (2–3) | 74.2 (74.1–74.3) |
| compatibility | 50 | distance | ortools | PARTIAL | 49 | 4 | 359,046 | 0 | 2,000 (2,000–2,000) | 55.1 (55.0–55.1) |
| compatibility | 50 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 50 | distance | vroom | PARTIAL | 49 | 4 | 349,585 | 0 | 47 (47–47) | 75.1 (74.9–75.2) |
| compatibility | 100 | distance | ortools | PARTIAL | 99 | 6 | 548,603 | 0 | 2,001 (2,001–2,001) | 59.2 (59.1–59.4) |
| compatibility | 100 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 100 | distance | vroom | PARTIAL | 99 | 7 | 512,572 | 0 | 311 (302–319) | 77.0 (77.0–77.1) |
| compatibility | 250 | distance | ortools | PARTIAL | 249 | 15 | 1,045,308 (1,045,241–1,045,375) | 0 | 2,001 (2,001–2,001) | 72.4 (72.2–72.6) |
| compatibility | 250 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 250 | distance | vroom | PARTIAL | 249 | 15 | 928,342 | 0 | 1,973 (1,964–1,981) | 87.8 (87.7–87.9) |
| compatibility | 500 | distance | ortools | PARTIAL | 499 | 29 | 1,875,617 (1,875,293–1,875,941) | 0 | 2,004 (2,002–2,006) | 103.2 (103.1–103.3) |
| compatibility | 500 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| compatibility | 500 | distance | vroom | PARTIAL | 499 | 28 | 1,648,228 (1,639,833–1,656,623) | 0 | 2,000 (1,998–2,003) | 115.2 (115.2–115.2) |
| multi_depot | 10 | distance | ortools | FEASIBLE | 10 | 2 | 121,021 | 0 | 2,000 (2,000–2,000) | 52.4 (52.4–52.4) |
| multi_depot | 10 | distance | pyvrp | FEASIBLE | 10 | 2 | 121,021 | 0 | 2,001 (2,001–2,001) | 40.9 |
| multi_depot | 10 | distance | vroom | FEASIBLE | 10 | 2 | 121,021 | 0 | 3 (3–3) | 74.1 (74.0–74.3) |
| multi_depot | 50 | distance | ortools | FEASIBLE | 50 | 4 | 257,460 | 0 | 2,000 (2,000–2,000) | 54.9 (54.7–55.0) |
| multi_depot | 50 | distance | pyvrp | FEASIBLE | 50 | 4 | 253,408 | 0 | 2,003 (2,003–2,004) | 40.9 |
| multi_depot | 50 | distance | vroom | FEASIBLE | 50 | 4 | 258,294 | 0 | 145 (117–174) | 74.9 (74.9–75.0) |
| multi_depot | 100 | distance | ortools | FEASIBLE | 100 | 6 | 407,278 | 0 | 2,000 (2,000–2,001) | 58.9 (58.8–59.0) |
| multi_depot | 100 | distance | pyvrp | FEASIBLE | 100 | 6 | 394,301 | 0 | 2,016 (2,014–2,017) | 42.4 (42.4–42.4) |
| multi_depot | 100 | distance | vroom | FEASIBLE | 100 | 6 | 402,407 | 0 | 683 (668–698) | 76.8 (76.8–76.9) |
| multi_depot | 250 | distance | ortools | FEASIBLE | 250 | 15 | 837,409 | 0 | 2,001 (2,001–2,001) | 73.1 (73.0–73.1) |
| multi_depot | 250 | distance | pyvrp | FEASIBLE | 250 | 14 | 719,385 | 0 | 2,031 (2,031–2,031) | 51.1 (51.0–51.3) |
| multi_depot | 250 | distance | vroom | FEASIBLE | 250 | 14 | 753,284 | 0 | 2,037 (2,036–2,037) | 87.3 (86.9–87.7) |
| multi_depot | 500 | distance | ortools | FEASIBLE | 500 | 29 | 1,531,626 (1,525,653–1,537,600) | 0 | 2,011 (2,003–2,019) | 102.6 (102.6–102.6) |
| multi_depot | 500 | distance | pyvrp | FEASIBLE | 500 | 27 | 1,278,508 | 0 | 2,094 (2,089–2,099) | 82.5 |
| multi_depot | 500 | distance | vroom | FEASIBLE | 500 | 26 | 1,377,182 (1,375,545–1,378,819) | 0 | 2,009 (2,005–2,012) | 114.8 (114.7–114.9) |

### Track B · full constraints and objective policies

| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 10 | distance | ortools | PARTIAL | 6 | 2 | 301,496 | 1,070 | 2,000 (2,000–2,000) | 53.6 (53.5–53.6) |
| full | 10 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 10 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 10 | operating | ortools | PARTIAL | 6 | 2 | 577,068 | 1,070 | 2,000 (2,000–2,000) | 53.6 (53.6–53.7) |
| full | 10 | time | ortools | PARTIAL | 6 | 2 | 128,211 | 0 | 2,000 (2,000–2,001) | 53.7 (53.6–53.7) |
| full | 50 | distance | ortools | FEASIBLE | 50 | 5 | 426,089 | 18,257 | 2,002 (2,001–2,003) | 56.9 (56.8–56.9) |
| full | 50 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 50 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 50 | operating | ortools | FEASIBLE | 50 | 5 | 826,490 | 20,033 | 2,000 (2,000–2,000) | 56.5 (56.4–56.6) |
| full | 50 | time | ortools | FEASIBLE | 50 | 5 | 96,466 | 16,236 | 2,000 (2,000–2,001) | 56.6 (56.6–56.6) |
| full | 100 | distance | ortools | FEASIBLE | 100 | 10 | 645,000 | 22,825 | 2,000 (2,000–2,000) | 60.9 (60.8–60.9) |
| full | 100 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 100 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 100 | operating | ortools | FEASIBLE | 100 | 10 | 1,344,799 | 29,157 | 2,000 (2,000–2,001) | 60.8 (60.6–61.0) |
| full | 100 | time | ortools | FEASIBLE | 100 | 10 | 110,053 | 14,407 | 2,000 (2,000–2,001) | 60.6 (60.5–60.7) |
| full | 250 | distance | ortools | FEASIBLE | 250 | 19 | 1,451,308 (1,444,221–1,458,396) | 72,456 (72,198–72,713) | 2,001 (2,001–2,002) | 75.2 (75.2–75.2) |
| full | 250 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 250 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 250 | operating | ortools | FEASIBLE | 250 | 18 | 2,759,204 (2,733,908–2,784,499) | 95,504 (92,485–98,524) | 2,001 (2,000–2,001) | 75.4 |
| full | 250 | time | ortools | FEASIBLE | 250 | 24 | 349,618 (344,754–354,481) | 55,254 (54,041–56,467) | 2,003 (2,001–2,005) | 75.5 (75.4–75.5) |
| full | 500 | distance | ortools | FEASIBLE | 500 | 33 | 3,957,832 (3,953,384–3,962,281) | 506,133 (505,045–507,221) | 2,009 (2,006–2,011) | 107.8 (107.8–107.9) |
| full | 500 | distance | pyvrp | UNSUPPORTED | — | — | — | — | — | — |
| full | 500 | distance | vroom | UNSUPPORTED | — | — | — | — | — | — |
| full | 500 | operating | ortools | FEASIBLE | 500 | 33 | 6,229,098 (6,182,798–6,275,399) | 474,270 (459,792–488,748) | 2,010 (2,010–2,010) | 107.4 (107.3–107.5) |
| full | 500 | time | ortools | FEASIBLE | 500 | 34 | 2,356,710 (2,345,227–2,368,194) | 541,886 (538,708–545,064) | 2,011 (2,008–2,014) | 107.6 (107.6–107.7) |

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
| distance | 1,883,800 (1,883,704–1,883,897) | 169,375 (169,330–169,420) | 33 | 0 | 506,133 (505,045–507,221) | 3,957,832 (3,953,384–3,962,281) | 2,213,707 (2,209,310–2,218,104) | 6,382,758 (6,378,078–6,387,438) |
| time | 1,972,408 (1,952,899–1,991,918) | 168,766 (167,538–169,995) | 34 | 0 | 541,886 (538,708–545,064) | 4,190,952 (4,184,155–4,197,750) | 2,356,710 (2,345,227–2,368,194) | 6,703,660 (6,673,668–6,733,653) |
| operating | 1,872,691 (1,867,657–1,877,725) | 168,046 (167,531–168,560) | 33 | 0 | 474,270 (459,792–488,748) | 3,819,271 (3,766,393–3,872,149) | 2,084,926 (2,027,528–2,142,323) | 6,229,098 (6,182,798–6,275,399) |

## Soft-window sensitivity

One factor changes at a time from the 10,800 s cap and rate 4. All scores below are recomputed at the common rate 4 for comparison. Caps change the feasible set. [Sensitivity runs](solver-sensitivity.jsonl) and [manifest](solver-sensitivity.manifest.json) retain the native scores and routes.

| Cap s | Rate | Stops | Outcomes | Served | Late s | Vehicles | Common score |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 10800 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 10800 | 4 | 50 | FEASIBLE | 50 | 18,257 | 5 | 426,089 |
| 10800 | 4 | 100 | FEASIBLE | 100 | 22,825 | 10 | 645,000 |
| 10800 | 4 | 250 | FEASIBLE | 250 | 72,456 (72,198–72,713) | 19 | 1,451,308 (1,444,221–1,458,396) |
| 10800 | 4 | 500 | FEASIBLE | 500 | 506,133 (505,045–507,221) | 33 | 3,957,832 (3,953,384–3,962,281) |
| 1800 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 1800 | 4 | 50 | PARTIAL | 47 | 5,124 | 5 | 487,550 |
| 1800 | 4 | 100 | FEASIBLE | 100 | 17,031 | 8 | 670,736 |
| 1800 | 4 | 250 | FEASIBLE | 250 | 28,402 (27,227–29,578) | 20 | 1,310,554 (1,306,641–1,314,467) |
| 1800 | 4 | 500 | FEASIBLE | 500 | 108,914 (106,173–111,655) | 37 | 2,821,486 (2,806,660–2,836,312) |
| 5400 | 4 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 5400 | 4 | 50 | FEASIBLE | 50 | 18,257 | 5 | 426,089 |
| 5400 | 4 | 100 | FEASIBLE | 100 | 20,377 | 10 | 650,240 |
| 5400 | 4 | 250 | FEASIBLE | 250 | 60,556 (55,549–65,562) | 22 | 1,426,742 (1,404,734–1,448,751) |
| 5400 | 4 | 500 | FEASIBLE | 500 | 325,988 (321,468–330,509) | 32 | 3,406,886 (3,399,263–3,414,510) |
| 10800 | 1 | 10 | PARTIAL | 6 | 1,070 | 2 | 301,496 |
| 10800 | 1 | 50 | FEASIBLE | 50 | 37,932 | 4 | 461,566 |
| 10800 | 1 | 100 | FEASIBLE | 100 | 34,628 | 10 | 657,626 |
| 10800 | 1 | 250 | FEASIBLE | 250 | 132,500 | 17 | 1,557,739 |
| 10800 | 1 | 500 | FEASIBLE | 500 | 495,152 (494,752–495,552) | 31 | 3,857,858 (3,857,235–3,858,480) |
| 10800 | 12 | 10 | PARTIAL | 6 | 0 | 2 | 309,328 |
| 10800 | 12 | 50 | PARTIAL | 48 | 8,867 | 5 | 461,637 |
| 10800 | 12 | 100 | FEASIBLE | 100 | 15,767 | 10 | 651,249 |
| 10800 | 12 | 250 | FEASIBLE | 250 | 44,901 | 24 | 1,530,762 |
| 10800 | 12 | 500 | FEASIBLE | 500 | 494,222 (490,871–497,574) | 35 | 3,973,582 (3,968,769–3,978,396) |

## Modeling and limitations

Track A uses the same directed matrices, active weight/volume limits, hard service-start windows, service times, fixed shifts, maximum duration and optional orders. The common score is distance + vehicle fixed cost + unassigned penalty. VROOM optimizes its native priority and route costs. Its score adds the drop penalty after solving, so its objective search lacks exact drop-penalty parity.

The multi-depot PyVRP adapter solves independent fixed-depot subproblems with the total budget split equally. VROOM represents depot/vehicle compatibility with skills. Its maximum driving time is supplemented by a fixed-start shift-end bound to cover waiting and service. The full Track B adds arbitrary compatibility and bounded, penalized soft windows. OR-Tools runs all three policies. The PyVRP and VROOM adapters mark the full soft-window case unsupported. PyVRP also marks arbitrary compatibility unsupported.

Policies use synthetic integer scales. Distance uses 1 per metre, fixed 1,500 and drop 50,000. Time uses 1 per driving second, fixed 600 and drop 30,000. Operating proxy uses 2 per metre, 3 per driving second, fixed 2,500 and drop 90,000. Soft lateness costs 4 per second with a 10,800-second cap. These are benchmark weights, not measured operating costs. Objective totals across policies have different scales and cannot be ranked directly.

OR-Tools uses parallel cheapest insertion and guided local search with a wall-clock limit. PyVRP uses seed 42 and its runtime stopping criterion. VROOM uses exploration level 3 and one thread. Only an explicit native optimal status counts as a proof. A time-limited feasible result is not a proof of optimality. VROOM may return unassigned mandatory jobs; the independent verifier rejects those candidates. Unassigned reasons identify direct capacity/compatibility conflicts where possible and otherwise say `SOLVER_LEFT_UNASSIGNED`.

Each run loads precomputed OSRM data. Queue wait is inapplicable, and OSRM query latency is measured in Task 2. Process wall time includes startup, loading, model build, solving and verification. Peak system use is sampled from WSL `/proc/meminfo`; other host activity and filesystem cache were not controlled. The benchmark runs sequentially. A final solver and objective policy require owner review of correctness, coverage, resource use and licensing.

## Decision inputs

OR-Tools is the broadest tested candidate for the full constraints. PyVRP is a useful hard-window comparison, with fixed-depot decomposition and no arbitrary compatibility in this adapter. VROOM returned small cases quickly, with the native drop-priority limitation described above. Review the quality and runtime ranges before selecting a solver.

The installed package metadata reports OR-Tools Apache 2.0, PyVRP MIT and pyvroom BSD-2-Clause. A distribution-wide dependency and license review remains open. See the [VROOM API](https://github.com/VROOM-Project/vroom/blob/master/docs/API.md) and [PyVRP concepts](https://pyvrp.org/stable/setup/concepts.html) for model semantics.

For the 500-stop hard-window baseline, median common scores were ortools 1,209,646 (1,209,465–1,209,826), pyvrp 1,039,558, vroom 1,113,440 (1,109,238–1,117,643). Lower is better for this policy. This is one synthetic instance per size and two runs, with no global optimality proof.

## Reproduce

```bash
python benchmarks/phase-2/run-solvers.py --output /tmp/solver-results.jsonl --budget 2 --commit YOUR_COMMIT
python benchmarks/phase-2/run-solvers.py --output /tmp/solver-sensitivity.jsonl --budget 2 --sensitivity --commit YOUR_COMMIT
python benchmarks/phase-2/summarize-solvers.py --results /tmp/solver-results.jsonl
```

Run in WSL after Tasks 1 and 2. The output directory must be writable. The runner saves the manifest alongside the JSONL. Replay each result file with `python benchmarks/phase-2/audit-solver-results.py /tmp/solver-results.jsonl` and the corresponding sensitivity file. The audit requires the local snapshot directory recorded in the manifest.
