"""Compare locally saved first-run matrices and summarize raw timing measurements."""

import argparse
import gzip
import json
import os
from pathlib import Path
import statistics

ROOT = Path(os.environ.get("ORP_BENCH_ROOT", Path.home() / ".local/share/orp-phase2"))


def read_matrix(run, region, stops, mode):
    with gzip.open(run / f"{region}-{stops}-{mode}.json.gz", "rt") as stream:
        return json.load(stream)


def compare(a, b):
    result = {}
    for key in ("duration", "distance"):
        changes = []
        null_mismatches = 0
        for i, (row_a, row_b) in enumerate(zip(a[key], b[key])):
            for j, (x, y) in enumerate(zip(row_a, row_b)):
                if x == y:
                    continue
                if x is None or y is None:
                    null_mismatches += 1
                else:
                    changes.append({"row": i, "col": j, "a": x, "b": y, "absolute": abs(x - y)})
        changes.sort(key=lambda item: item["absolute"], reverse=True)
        result[key] = {"different_cells": len(changes) + null_mismatches,
                       "null_mismatches": null_mismatches,
                       "max_absolute": round(changes[0]["absolute"], 6) if changes else 0,
                       "largest_examples": changes[:3]}
    return result


def reachability(duration):
    # Group mutually reachable coordinates using the returned all-pairs table.
    groups = []
    for i in range(len(duration)):
        for group in groups:
            j = group[0]
            if duration[i][j] is not None and duration[j][i] is not None:
                group.append(i)
                break
        else:
            groups.append([i])
    return {"component_sizes": sorted((len(group) for group in groups), reverse=True),
            "smaller_components": [group for group in groups if len(group) != max(map(len, groups))]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    run = args.run or Path((ROOT / "matrix-runs/latest-run.txt").read_text().strip())
    raw = json.loads((run / "matrix-results.json").read_text())
    out = {"regions": {}, "cairo_vs_egypt_full": {}}
    sizes = (10, 50, 100, 250, 500)
    for region, data in raw["regions"].items():
        summary = {}
        for stops in sizes:
            timings = {}
            for mode in ("batched_default", "full_override"):
                runs = [r for r in data["runs"] if r["stops"] == stops and r["mode"] == mode]
                elapsed = [r["elapsed_ms"] for r in runs]
                timings[mode] = {"median_ms": statistics.median(elapsed), "min_ms": min(elapsed),
                                 "max_ms": max(elapsed), "requests": len(runs[0]["request_ms"]),
                                 "distinct_hashes": len({r["stats"]["sha256"] for r in runs})}
            full = read_matrix(run, region, stops, "full")
            batch = read_matrix(run, region, stops, "batch")
            summary[str(stops)] = {"timings": timings, "full_vs_batch": compare(full, batch)}
            if stops == 500:
                summary[str(stops)]["fully_isolated_source_indices"] = [
                    i for i, row in enumerate(full["duration"]) if sum(x is None for x in row) == len(row) - 1]
                summary[str(stops)]["reachability"] = reachability(full["duration"])
        out["regions"][region] = summary
    for stops in sizes:
        out["cairo_vs_egypt_full"][str(stops)] = compare(
            read_matrix(run, "cairo", stops, "full"), read_matrix(run, "egypt", stops, "full"))
    output = json.dumps(out, indent=2) + "\n"
    if args.output:
        args.output.write_text(output)
    else:
        print(output, end="")


if __name__ == "__main__":
    main()
