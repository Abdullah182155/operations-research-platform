# Road matrix benchmark

Measured 21 December 2026 in Ubuntu WSL2 on the workstation described in [the environment record](../../README.md). OSRM v26.11.0, MLD, `car.lua`, two threads. The benchmark used the pinned Egypt extract and a Cairo bounding-box clip. The scripts were run from the working tree based on commit `8e1f05e`.

## Preprocessing

| Region / step | Wall clock | Peak RSS (KiB) |
| --- | ---: | ---: |
| Cairo clip | 0:07.80 | 3,832,772 |
| Cairo extract | 0:29.23 | 853,600 |
| Cairo partition | 0:09.73 | 247,500 |
| Cairo customize | 0:06.66 | 321,616 |
| Egypt extract | 4:40.53 | 6,123,532 |
| Egypt partition | 2:02.67 | 1,614,136 |
| Egypt customize | 0:39.96 | 2,364,072 |

| Region | `.osrm*` logical bytes | Allocated bytes (`du`) | Server peak RSS default / override (KiB) |
| --- | ---: | ---: | ---: |
| Cairo | 346,563,040 | 346,607,616 | 278,264 / 392,220 |
| Egypt | 2,784,923,836 | 2,784,989,184 | 1,962,188 / 2,079,880 |

Peak preprocessing RSS comes from `/usr/bin/time -v`. Server peak RSS is Linux `VmHWM` after the query workload. The two server modes ran sequentially. File cache and other host activity were not controlled.

## Table latency and correctness

Each case includes one depot. Three sequential repetitions are shown as median (min–max) in milliseconds. The full mode uses `--max-table-size 501`. Batching uses the default limit, 50-row/50-column blocks, and sequential requests. Timings include HTTP, JSON decoding and batch assembly, excluding validation and hashing. Raw per-request timings, hashes, validation counts and default-limit probes are in [matrix-results.json](matrix-results.json).

| Region | Stops | Locations | Requests batch/full | Batch ms | Full ms | Unreachable cells | Distance cells differing full vs batch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cairo | 10 | 11 | 1/1 | 26 (25–27) | 25 (25–27) | 0 | 0 |
| Cairo | 50 | 51 | 4/1 | 174 (158–203) | 111 (101–116) | 0 | 1 |
| Cairo | 100 | 101 | 9/1 | 535 (530–542) | 244 (236–263) | 0 | 7 |
| Cairo | 250 | 251 | 36/1 | 3163 (2859–3252) | 847 (838–915) | 1,488 | 5 |
| Cairo | 500 | 501 | 121/1 | 13224 (11986–15626) | 2676 (2503–2693) | 5,940 | 23 |
| Egypt | 10 | 11 | 1/1 | 39 (35–40) | 32 (31–33) | 0 | 0 |
| Egypt | 50 | 51 | 4/1 | 224 (214–235) | 142 (138–145) | 0 | 1 |
| Egypt | 100 | 101 | 9/1 | 763 (754–777) | 326 (315–347) | 0 | 6 |
| Egypt | 250 | 251 | 36/1 | 4254 (4189–4428) | 1137 (1090–1153) | 1,488 | 5 |
| Egypt | 500 | 501 | 121/1 | 14750 (14727–14797) | 3071 (3070–3081) | 5,940 | 19 |

Default `--max-table-size=100` accepted 11 and 51 locations and rejected 101, 251 and 501 with HTTP 400 `TooBig`. The override accepted all sizes. All returned matrices had the expected dimensions, zero diagonal and no negative or non-finite numeric values. Nulls were retained as unreachable. For 501 locations, each region had 5,940 unreachable directed cells and mutually reachable groups of 495 and 6. The six points were synthetic grid samples, not verified delivery addresses.

At 501 locations the full tables had 122,226 asymmetric duration pairs and 122,148 asymmetric distance pairs out of 125,250 unordered pairs. A pair with one unreachable direction also counts as asymmetric.

Full and batched durations matched exactly in the first run of each case. Distance differences were at most 0.1 m in the differing cells. Each mode produced one distinct matrix hash across its three repetitions. Cairo and Egypt full durations also matched for these points; at 500 stops their distances differed in 764 cells by at most 0.1 m. See [matrix-comparison.json](matrix-comparison.json) for differences and reachability details. Exact hashes can differ across modes or extracts.

The coordinates are a deterministic jittered Cairo grid with seed 20261221 and one depot. Coordinate SHA-256: `9de2e738ce32307c5391704dc8316a59a6bf7145b6ea0623540d24ea23a4f6b9`. Maximum snap distance was 749.3 m at 500 stops. The OSRM default snap radius was unlimited. Review suspect locations before using them operationally.

## Route sanity inspection

The three returned samples showed plausible street names and directional differences. The first route included ميدان التحرير and شارع الجلاء (3,042.3 m, 250.1 s). The reverse included شارع عزيز أباظة and شارع 26 يوليو (4,628.4 m, 470.3 s). The third included شارع التحرير and شارع القلعه (4,099.3 m, 331.9 s). This was a review of returned names, snapped coordinates and totals. No independent map-geometry or live-traffic accuracy was established.

## Decision inputs

The 501-location override was faster than sequential batching in this run. It needs a larger request limit and showed a higher server peak RSS. A practical candidate is the default limit for up to 100 locations and a measured override or explicit batching for larger requests. Batch results need a defined distance precision policy and a canonical matrix hash. The Cairo graph used substantially less disk and RAM, while the full Egypt extraction peaked at roughly 5.84 GiB RSS. This single workstation run does not establish a production limit or approve a final configuration. Review coverage, memory headroom, null handling and precision before the owner selects a configuration.

## Reproduce

```bash
bash benchmarks/phase-2/matrix/prepare-matrices.sh
python benchmarks/phase-2/matrix/benchmark-matrices.py
ROOT="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
cp "$(cat "$ROOT/matrix-runs/latest-run.txt")/matrix-results.json" benchmarks/phase-2/results/matrix/
python benchmarks/phase-2/matrix/analyze-matrices.py --output benchmarks/phase-2/results/matrix/matrix-comparison.json
python benchmarks/phase-2/matrix/render-matrix-report.py
```

Run from WSL after Task 1 setup. Copy the run's `matrix-results.json` into `benchmarks/phase-2/results/matrix/` before rendering. Full matrices, logs and graph files remain in the local run directory. The allocated-byte values and narrative observations above are specific to the recorded run and require review for a new run.
