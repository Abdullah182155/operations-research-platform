"""Render the committed road-matrix report from the measured JSON files."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESULTS = HERE.parent / "results" / "matrix"
raw = json.loads((RESULTS / "matrix-results.json").read_text())
comparison = json.loads((RESULTS / "matrix-comparison.json").read_text())


def timing(t):
    return f'{t["median_ms"]:.0f} ({t["min_ms"]:.0f}–{t["max_ms"]:.0f})'


lines = ["# Road matrix benchmark", "",
         "Measured 21 December 2026 in Ubuntu WSL2 on the workstation described in [the environment record](../../README.md). "
         "OSRM v26.11.0, MLD, `car.lua`, two threads. The benchmark used the pinned Egypt extract and a Cairo bounding-box clip. "
         "The scripts were run from the working tree based on commit `8e1f05e`.", "",
         "## Preprocessing", "",
         "| Region / step | Wall clock | Peak RSS (KiB) |", "| --- | ---: | ---: |"]
for region, data in raw["regions"].items():
    if "clip" in data:
        p = data["clip"]
        lines.append(f'| Cairo clip | {p["wall_clock"]} | {p["max_rss_kib"]:,} |')
    for step, p in data["preprocessing"].items():
        lines.append(f'| {region.title()} {step} | {p["wall_clock"]} | {p["max_rss_kib"]:,} |')
lines += ["", "| Region | `.osrm*` logical bytes | Allocated bytes (`du`) | Server peak RSS default / override (KiB) |",
          "| --- | ---: | ---: | ---: |"]
for region, data in raw["regions"].items():
    lines.append(f'| {region.title()} | {data["graph_bytes"]:,} | {data["graph_allocated_bytes"]:,} | '
                 f'{data["default_server_peak_rss_kib"]:,} / {data["override_server_peak_rss_kib"]:,} |')
lines += ["", "Peak preprocessing RSS comes from `/usr/bin/time -v`. Server peak RSS is Linux `VmHWM` after the query workload. "
          "The two server modes ran sequentially. File cache and other host activity were not controlled.", "",
          "## Table latency and correctness", "",
          "Each case includes one depot. Three sequential repetitions are shown as median (min–max) in milliseconds. "
          "The full mode uses `--max-table-size 501`. Batching uses the default limit, 50-row/50-column blocks, "
          "and sequential requests. Timings include HTTP, JSON decoding and batch assembly, excluding validation and hashing. "
          "Raw per-request timings, hashes, validation counts and default-limit probes are in [matrix-results.json](matrix-results.json).", "",
          "| Region | Stops | Locations | Requests batch/full | Batch ms | Full ms | Unreachable cells | Distance cells differing full vs batch |",
          "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
for region, data in raw["regions"].items():
    for stops in (10, 50, 100, 250, 500):
        c = comparison["regions"][region][str(stops)]
        b, f = c["timings"]["batched_default"], c["timings"]["full_override"]
        first = next(r for r in data["runs"] if r["stops"] == stops and r["mode"] == "full_override")
        lines.append(f'| {region.title()} | {stops} | {stops + 1} | {b["requests"]}/{f["requests"]} | '
                     f'{timing(b)} | {timing(f)} | {first["stats"]["duration"]["unreachable_cells"]:,} | '
                     f'{c["full_vs_batch"]["distance"]["different_cells"]} |')
lines += ["", "Default `--max-table-size=100` accepted 11 and 51 locations and rejected 101, 251 and 501 "
          "with HTTP 400 `TooBig`. The override accepted all sizes. All returned matrices had the expected dimensions, "
          "zero diagonal and no negative or non-finite numeric values. Nulls were retained as unreachable. "
          "For 501 locations, each region had 5,940 unreachable directed cells and mutually reachable groups of 495 and 6. "
          "The six points were synthetic grid samples, not verified delivery addresses.", "",
          "At 501 locations the full tables had 122,226 asymmetric duration pairs and 122,148 asymmetric distance pairs "
          "out of 125,250 unordered pairs. A pair with one unreachable direction also counts as asymmetric.", "",
          "Full and batched durations matched exactly in the first run of each case. Distance differences were at most 0.1 m "
          "in the differing cells. Each mode produced one distinct matrix hash across its three repetitions. "
          "Cairo and Egypt full durations also matched for these points; at 500 stops their distances differed in 764 cells by at most 0.1 m. "
          "See [matrix-comparison.json](matrix-comparison.json) for differences and reachability details. Exact hashes can differ across modes or extracts.", "",
          "The coordinates are a deterministic jittered Cairo grid with seed 20261221 and one depot. "
          f'Coordinate SHA-256: `{raw["metadata"]["coordinates_sha256"]}`. Maximum snap distance was 749.3 m at 500 stops. '
          "The OSRM default snap radius was unlimited. Review suspect locations before using them operationally.", "",
          "## Route sanity inspection", "",
          "The three returned samples showed plausible street names and directional differences. "
          "The first route included ميدان التحرير and شارع الجلاء (3,042.3 m, 250.1 s). "
          "The reverse included شارع عزيز أباظة and شارع 26 يوليو (4,628.4 m, 470.3 s). "
          "The third included شارع التحرير and شارع القلعه (4,099.3 m, 331.9 s). "
          "This was a review of returned names, snapped coordinates and totals. No independent map-geometry or live-traffic accuracy was established.", "",
          "## Decision inputs", "",
          "The 501-location override was faster than sequential batching in this run. It needs a larger request limit and showed a higher "
          "server peak RSS. A practical candidate is the default limit for up to 100 locations and a measured override or explicit batching "
          "for larger requests. Batch results need a defined distance precision policy and a canonical matrix hash. "
          "The Cairo graph used substantially less disk and RAM, while the full Egypt extraction peaked at roughly 5.84 GiB RSS. "
          "This single workstation run does not establish a production limit or approve a final configuration. "
          "Review coverage, memory headroom, null handling and precision before the owner selects a configuration.", "",
          "## Reproduce", "",
          "```bash", "bash benchmarks/phase-2/matrix/prepare-matrices.sh",
          "python benchmarks/phase-2/matrix/benchmark-matrices.py",
          'ROOT="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"',
          'cp "$(cat "$ROOT/matrix-runs/latest-run.txt")/matrix-results.json" benchmarks/phase-2/results/matrix/',
          "python benchmarks/phase-2/matrix/analyze-matrices.py --output benchmarks/phase-2/results/matrix/matrix-comparison.json",
          "python benchmarks/phase-2/matrix/render-matrix-report.py", "```", "",
          "Run from WSL after Task 1 setup. Copy the run's `matrix-results.json` into `benchmarks/phase-2/results/matrix/` "
          "before rendering. Full matrices, logs and graph files remain in the local run directory. "
          "The allocated-byte values and narrative observations above are specific to the recorded run and require review for a new run.", ""]

(RESULTS / "road-matrix-report.md").write_text("\n".join(lines), encoding="utf-8")
