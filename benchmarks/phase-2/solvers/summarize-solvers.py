"""Summarize measured solver runs without treating unsupported cases as successes."""

import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import statistics

from solver_cases import POLICIES, SENSITIVITY

HERE = Path(__file__).resolve().parent


def median(values):
    return statistics.median(values) if values else None


def span(values, digits=0):
    if not values:
        return "—"
    fmt = lambda x: f"{x:,.{digits}f}"
    middle = fmt(statistics.median(values))
    return middle if min(values) == max(values) else f"{middle} ({fmt(min(values))}–{fmt(max(values))})"


def collect(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[(r["family"], r["size"], r["policy"], r["solver"])].append(r)
    return groups


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--results", type=Path, default=HERE.parent / "results/solvers/solver-results.jsonl")
    parser.add_argument("--sensitivity", type=Path)
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.results.read_text(encoding="utf-8").splitlines()]
    manifest = json.loads(args.results.with_suffix(".manifest.json").read_text(encoding="utf-8"))
    groups = collect(rows)
    csv_rows = []
    for key, runs in sorted(groups.items()):
        family, size, policy, solver = key
        valid = [r for r in runs if r.get("verification", {}).get("passed")]
        record = dict(family=family, size=size, policy=policy, solver=solver, runs=len(runs),
                      verified=len(valid), statuses=", ".join(f"{k}:{v}" for k, v in sorted(Counter(r["status"] for r in runs).items())),
                      proven=sum(r.get("native", {}).get("optimality_proven", False) for r in runs))
        fields = {"objective": "objective", "served": "served", "unassigned": "unassigned", "vehicles": "vehicles",
                  "distance_m": "distance_m", "drive_s": "drive_s", "wait_s": "wait_s", "service_s": "service_s",
                  "late_s": "late_s", "objective_difference": "objective_difference"}
        for name, field in fields.items():
            vals = [r["verification"][field] for r in valid]
            record.update({f"{name}_median": median(vals), f"{name}_min": min(vals) if vals else None,
                           f"{name}_max": max(vals) if vals else None})
        for name in ("build_ms", "solve_ms", "peak_rss_kib", "peak_system_used_kib", "cpu_ms", "process_wall_ms", "verification_ms"):
            vals = [r.get("native", {}).get(name, r.get(name)) for r in runs]
            vals = [v for v in vals if v is not None]
            record.update({f"{name}_median": median(vals), f"{name}_min": min(vals) if vals else None,
                           f"{name}_max": max(vals) if vals else None})
        durations = [sum(route["end_time"] - route["start_time"] for route in r["candidate"]["routes"]) for r in valid]
        record.update(route_duration_s_median=median(durations), route_duration_s_min=min(durations) if durations else None,
                      route_duration_s_max=max(durations) if durations else None)
        csv_rows.append(record)
    output_dir = args.results.parent
    with (output_dir / "solver-summary.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(csv_rows[0]))
        writer.writeheader()
        writer.writerows(csv_rows)

    status = Counter(r["status"] for r in rows)
    checked = [r for r in rows if "verification" in r]
    mismatch = [r for r in checked if r["verification"].get("objective_difference") not in (0, None)]
    lines = ["# Solver comparison and independent verification", "",
             "## Run record", "",
             f'Benchmark source commit `{manifest["commit"]}`, run from a clean checkout. '
             f'Platform `{manifest["platform"]}`, Python {manifest["python"]}. '
             f'Budget {manifest["budget_s"]} s per solve, two repetitions for main cases, one for edge cases. '
             "The short time-limit probes use 1 ms and 50 ms. See the environment record for CPU, RAM and versions.", "",
             f'Road source SHA-256 `{manifest["road_file_sha256"]}`. The source is the Task 2 Egypt OSRM table. '
             "The deterministic synthetic orders use connected grid coordinates, with repeated locations when the 500-stop case exceeds the connected source points. "
             "Distances and travel times are rounded half-up to integer metres and seconds. Snapshot and matrix hashes, sizes and preparation times are in [the manifest](solver-results.manifest.json).", "",
             "Raw candidates, native statuses, verification results and stage measurements are in [solver-results.jsonl](solver-results.jsonl). "
             "[solver-summary.csv](solver-summary.csv) contains medians and ranges for quality, costs, timing, CPU and memory. "
             "The source table and compressed snapshots remain in the local WSL run directory.", "",
             f'Run outcomes: {", ".join(f"{k} {v}" for k, v in sorted(status.items()))}. '
             f'{len(checked)} candidates were checked; {len(mismatch)} had an objective difference. '
             "A rejected candidate is never counted as verified.", "",
             "## Comparison", "",
             "Values are medians with min–max when different. Objective values use the synthetic policy for that row. "
             "Only independently verified candidates contribute to quality columns. Solve time excludes model build. RSS is the worker process peak.", ""]
    for title, families in [("Track A · shared hard windows", {"baseline"}),
                            ("Fixed-depot and compatibility subsets", {"multi_depot", "compatibility"}),
                            ("Track B · full constraints and objective policies", {"full"})]:
        lines += [f"### {title}", "", "| Family | Stops | Policy | Solver | Status | Served | Vehicles | Objective | Late s | Solve ms | Peak MiB |",
                  "| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
        for key, runs in sorted(groups.items(), key=lambda item: (item[0][0], item[0][1], item[0][2], item[0][3])):
            family, size, policy, solver = key
            if family not in families:
                continue
            valid = [r for r in runs if r.get("verification", {}).get("passed")]
            vals = lambda field: [r["verification"][field] for r in valid]
            solve = [r["native"]["solve_ms"] for r in runs if "solve_ms" in r.get("native", {})]
            rss = [r["peak_rss_kib"] / 1024 for r in runs if "peak_rss_kib" in r]
            statuses = "/".join(sorted({r["status"] for r in runs}))
            lines.append(f'| {family} | {size} | {policy} | {solver} | {statuses} | {span(vals("served"))} | '
                         f'{span(vals("vehicles"))} | {span(vals("objective"))} | {span(vals("late_s"))} | '
                         f'{span(solve)} | {span(rss, 1)} |')
        lines.append("")
    lines += ["## Edge cases", "", "| Family | Solver | Outcomes | Verified candidates |", "| --- | --- | --- | ---: |"]
    for (family, size, policy, solver), runs in sorted(groups.items()):
        if family in {"baseline", "multi_depot", "compatibility", "full"}:
            continue
        lines.append(f'| {family} | {solver} | {"/".join(sorted({r["status"] for r in runs}))} | '
                     f'{sum(r.get("verification", {}).get("passed", False) for r in runs)}/{len(runs)} |')
    # Re-evaluate each full-case solution under the same policies for fair trade-off inspection.
    cross = []
    for r in rows:
        if r["family"] != "full" or not r.get("verification", {}).get("passed"):
            continue
        v = r["verification"]
        for evaluation, p in POLICIES.items():
            score = (v["distance_m"] * p["distance"] + v["drive_s"] * p["time"] + v["vehicles"] * p["fixed"]
                     + v["unassigned"] * p["drop"] + v["late_s"] * p["late"])
            cross.append({"size": r["size"], "source_policy": r["policy"], "evaluation_policy": evaluation,
                          "repeat": r["repeat"], "score": score, "served": v["served"],
                          "unassigned": v["unassigned"], "vehicles": v["vehicles"], "distance_m": v["distance_m"],
                          "drive_s": v["drive_s"], "late_s": v["late_s"]})
    if cross:
        with (output_dir / "policy-cross-scores.csv").open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(cross[0]))
            writer.writeheader()
            writer.writerows(cross)
        lines += ["", "## Objective trade-offs", "", "The same verified full-case routes were rescored under each policy. "
                  "[Cross-scores](policy-cross-scores.csv) include every size and repeat. The 500-stop medians follow.", "",
                  "| Optimized for | Distance m | Driving s | Vehicles | Unassigned | Late s | Distance score | Time score | Operating score |",
                  "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
        for policy in POLICIES:
            group = [x for x in cross if x["size"] == 500 and x["source_policy"] == policy]
            if not group:
                continue
            values = lambda field: [x[field] for x in group if x["evaluation_policy"] == "distance"]
            scores = lambda p: [x["score"] for x in group if x["evaluation_policy"] == p]
            lines.append(f'| {policy} | {span(values("distance_m"))} | {span(values("drive_s"))} | '
                         f'{span(values("vehicles"))} | {span(values("unassigned"))} | {span(values("late_s"))} | '
                         f'{span(scores("distance"))} | {span(scores("time"))} | {span(scores("operating"))} |')
    sensitivity_path = args.sensitivity or output_dir / "solver-sensitivity.jsonl"
    if sensitivity_path.exists():
        sensitivity = [json.loads(line) for line in sensitivity_path.read_text(encoding="utf-8").splitlines()]
        combined = [r for r in rows if r["family"] == "full" and r["policy"] == "distance" and r["solver"] == "ortools"] + sensitivity
        lines += ["", "## Soft-window sensitivity", "", "One factor changes at a time from the 10,800 s cap and rate 4. "
                  "All scores below are recomputed at the common rate 4 for comparison. Caps change the feasible set. "
                  "[Sensitivity runs](solver-sensitivity.jsonl) and [manifest](solver-sensitivity.manifest.json) retain the native scores and routes.", "",
                  "| Cap s | Rate | Stops | Outcomes | Served | Late s | Vehicles | Common score |",
                  "| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |"]
        for family, (cap, rate) in [("full", (10800, 4)), *SENSITIVITY.items()]:
            for size in (10, 50, 100, 250, 500):
                group = [r for r in combined if r["family"] == family and r["size"] == size]
                valid = [r["verification"] for r in group if r.get("verification", {}).get("passed")]
                score = [v["distance_m"] + 1500 * v["vehicles"] + 50000 * v["unassigned"] + 4 * v["late_s"] for v in valid]
                fields = lambda f: [v[f] for v in valid]
                outcomes = "/".join(sorted({r["status"] for r in group}))
                lines.append(f'| {cap} | {rate} | {size} | {outcomes} | {span(fields("served"))} | '
                             f'{span(fields("late_s"))} | {span(fields("vehicles"))} | {span(score)} |')
    lines += ["", "## Modeling and limitations", "",
              "Track A uses the same directed matrices, active weight/volume limits, hard service-start windows, service times, fixed shifts, "
              "maximum duration and optional orders. The common score is distance + vehicle fixed cost + unassigned penalty. "
              "VROOM optimizes its native priority and route costs. Its score adds the drop penalty after solving, so its objective search lacks exact drop-penalty parity.", "",
              "The multi-depot PyVRP adapter solves independent fixed-depot subproblems with the total budget split equally. "
              "VROOM represents depot/vehicle compatibility with skills. Its maximum driving time is supplemented by a fixed-start shift-end bound to cover waiting and service. "
              "The full Track B adds arbitrary compatibility and bounded, penalized soft windows. OR-Tools runs all three policies. "
              "The PyVRP and VROOM adapters mark the full soft-window case unsupported. PyVRP also marks arbitrary compatibility unsupported.", "",
              "Policies use synthetic integer scales. Distance uses 1 per metre, fixed 1,500 and drop 50,000. "
              "Time uses 1 per driving second, fixed 600 and drop 30,000. Operating proxy uses 2 per metre, 3 per driving second, fixed 2,500 and drop 90,000. "
              "Soft lateness costs 4 per second with a 10,800-second cap. These are benchmark weights, not measured operating costs. "
              "Objective totals across policies have different scales and cannot be ranked directly.", "",
              "OR-Tools uses parallel cheapest insertion and guided local search with a wall-clock limit. "
              "PyVRP uses seed 42 and its runtime stopping criterion. VROOM uses exploration level 3 and one thread. "
              "Only an explicit native optimal status counts as a proof. A time-limited feasible result is not a proof of optimality. "
              "VROOM may return unassigned mandatory jobs; the independent verifier rejects those candidates. "
              "Unassigned reasons identify direct capacity/compatibility conflicts where possible and otherwise say `SOLVER_LEFT_UNASSIGNED`.", "",
              "Each run loads precomputed OSRM data. Queue wait is inapplicable, and OSRM query latency is measured in Task 2. "
              "Process wall time includes startup, loading, model build, solving and verification. Peak system use is sampled from WSL `/proc/meminfo`; "
              "other host activity and filesystem cache were not controlled. The benchmark runs sequentially. "
              "A final solver and objective policy require owner review of correctness, coverage, resource use and licensing.", "",
              "## Decision inputs", "",
              "OR-Tools is the broadest tested candidate for the full constraints. PyVRP is a useful hard-window comparison, "
              "with fixed-depot decomposition and no arbitrary compatibility in this adapter. VROOM returned small cases quickly, "
              "with the native drop-priority limitation described above. Review the quality and runtime ranges before selecting a solver.", "",
              "The installed package metadata reports OR-Tools Apache 2.0, PyVRP MIT and pyvroom BSD-2-Clause. "
              "A distribution-wide dependency and license review remains open. See the [VROOM API](https://github.com/VROOM-Project/vroom/blob/master/docs/API.md) "
              "and [PyVRP concepts](https://pyvrp.org/stable/setup/concepts.html) for model semantics.", "",
              "The 50 ms candidate probe did not establish `TIMEOUT_WITH_CANDIDATE` coverage. "
              "The CPU was an i7-1165G7 and WSL2 had no explicit memory cap; see the environment record.", "",
              "## Reproduce", "", "```bash", 'commit=$(git rev-parse HEAD)',
              'python benchmarks/phase-2/solvers/run-solvers.py --output /tmp/solver-results.jsonl --budget 2 --commit "$commit"',
              'python benchmarks/phase-2/solvers/run-solvers.py --output /tmp/solver-sensitivity.jsonl --budget 2 --sensitivity --commit "$commit"',
              "python benchmarks/phase-2/solvers/summarize-solvers.py --results /tmp/solver-results.jsonl", "```", "",
              "Run in WSL after Tasks 1 and 2. The output directory must be writable. The runner saves the manifest alongside the JSONL. "
              "Replay each result file with `python benchmarks/phase-2/solvers/audit-solver-results.py /tmp/solver-results.jsonl` "
              "and the corresponding sensitivity file. The audit requires the local snapshot directory recorded in the manifest.", ""]
    baseline = {solver: [r["verification"]["objective"] for r in rows if r["family"] == "baseline" and r["size"] == 500
                         and r["solver"] == solver and r.get("verification", {}).get("passed")]
                for solver in ("ortools", "pyvrp", "vroom")}
    if all(baseline.values()):
        observation = ("For the 500-stop hard-window baseline, median common scores were "
                       + ", ".join(f'{solver} {span(scores)}' for solver, scores in baseline.items())
                       + ". Lower is better for this policy. This is one synthetic instance per size and two runs, with no global optimality proof.")
        lines[lines.index("## Reproduce"):lines.index("## Reproduce")] = [observation, ""]
    (output_dir / "solver-report.md").write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
