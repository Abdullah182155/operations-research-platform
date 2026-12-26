"""Generate fixed snapshots and run isolated benchmark workers sequentially in WSL."""

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time

from solver_cases import SENSITIVITY, SIZES, digest, encode, load_road, make_case

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("ORP_BENCH_ROOT", Path.home() / ".local/share/orp-phase2"))
SOLVERS = ("ortools", "pyvrp", "vroom")


def memory_used_kib():
    data = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        data[key] = int(value.split()[0])
    return data["MemTotal"] - data["MemAvailable"]


def execute(snapshot, solver, budget):
    command = [sys.executable, str(HERE / "solver_worker.py"), str(snapshot), solver, "--budget", str(budget)]
    start = time.perf_counter()
    peak_system = memory_used_kib()
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as proc:
        while True:
            try:
                stdout, stderr = proc.communicate(timeout=0.2)
                break
            except subprocess.TimeoutExpired:
                peak_system = max(peak_system, memory_used_kib())
                if time.perf_counter() - start > 300:
                    proc.kill()
                    stdout, stderr = proc.communicate()
                    return {"status": "WORKER_TIMEOUT", "stderr": stderr[-3000:]}
        peak_system = max(peak_system, memory_used_kib())
    elapsed = (time.perf_counter() - start) * 1000
    if proc.returncode:
        return {"status": "WORKER_ERROR", "returncode": proc.returncode, "stderr": stderr[-5000:],
                "process_wall_ms": elapsed, "peak_system_used_kib": peak_system}
    result = json.loads(stdout)
    result.update(process_wall_ms=elapsed, peak_system_used_kib=peak_system)
    if stderr.strip():
        result["stderr"] = stderr[-3000:]
    return result


def schedule(quick):
    if quick:
        return [(family, 10, 2, "distance", solver, 1)
                for family in ("baseline", "multi_depot", "compatibility", "full", "oversized", "mandatory_infeasible",
                               "invalid_matrix", "invalid_window") for solver in SOLVERS]
    jobs = []
    for size, fleet in SIZES:
        for family in ("baseline", "multi_depot", "compatibility"):
            for solver in SOLVERS:
                for repeat in (1, 2):
                    jobs.append((family, size, fleet, "distance", solver, repeat))
        for policy in ("distance", "time", "operating"):
            for repeat in (1, 2):
                jobs.append(("full", size, fleet, policy, "ortools", repeat))
        for solver in ("pyvrp", "vroom"):
            jobs.append(("full", size, fleet, "distance", solver, 1))
    for family in ("weight", "volume", "oversized", "aggregate_deficit", "tight_windows", "colocated", "mandatory_infeasible",
                   "invalid_matrix", "invalid_window", "unreachable"):
        for solver in SOLVERS:
            jobs.append((family, 10, 2, "distance", solver, 1))
    jobs.append(("time_limit_short", 500, 50, "distance", "ortools", 1))
    jobs.append(("time_limit_candidate", 10, 2, "distance", "ortools", 1))
    return jobs


def unsupported(family, solver):
    if family == "unreachable" and solver != "ortools":
        return "This adapter does not support unreachable matrix arcs."
    if family == "full" and solver != "ortools":
        return "Soft time windows with bounded lateness and linear penalty are not supported by this adapter."
    if family == "compatibility" and solver == "pyvrp":
        return "Arbitrary vehicle-client compatibility is not supported by this open-source adapter."
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True, help="JSONL result file")
    parser.add_argument("--budget", type=float, default=2.0)
    parser.add_argument("--commit", default="unknown")
    parser.add_argument("--road", type=Path)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--pilot", action="store_true", help="Run one large baseline and full case per solver")
    parser.add_argument("--sensitivity", action="store_true", help="Vary soft-window caps and rates using OR-Tools")
    args = parser.parse_args()
    if args.budget <= 0:
        parser.error("budget must be positive")
    road_path = args.road or Path((ROOT / "matrix-runs/latest-run.txt").read_text().strip()) / "egypt-500-full.json.gz"
    (ROOT / "solver-runs").mkdir(parents=True, exist_ok=True)
    run = Path(tempfile.mkdtemp(prefix="run-", dir=ROOT / "solver-runs"))
    road, core = load_road(road_path)
    source_hash = hashlib.sha256(road_path.read_bytes()).hexdigest()
    manifest = {"commit": args.commit, "platform": platform.platform(), "python": platform.python_version(),
                "road_file_sha256": source_hash, "road_file_bytes": road_path.stat().st_size,
                "seed_base": 20261221, "budget_s": args.budget, "run_directory": str(run),
                "system_ram_used_start_kib": memory_used_kib(), "snapshots": {}}
    snapshots = {}
    if args.sensitivity:
        jobs = [(family, size, fleet, "distance", "ortools", repeat)
                for family in SENSITIVITY for size, fleet in SIZES for repeat in (1, 2)]
    elif args.pilot:
        jobs = [(family, 500, 50, "distance", solver, 1)
                for family in ("baseline", "full") for solver in SOLVERS]
    else:
        jobs = schedule(args.quick)
    with args.output.open("w", encoding="utf-8") as out:
        for number, (family, size, fleet, policy, solver, repeat) in enumerate(jobs, 1):
            key = f"{family}-S{size}-{policy}"
            skip = unsupported(family, solver)
            base = {"family": family, "size": size, "fleet": fleet, "policy": policy,
                    "solver": solver, "repeat": repeat}
            if skip:
                result = {**base, "status": "UNSUPPORTED", "reason": skip}
            else:
                if key not in snapshots:
                    tick = time.perf_counter()
                    case = make_case(road, core, size, fleet, family, policy)
                    data = encode(case)
                    path = run / f"{key}.json.gz"
                    with gzip.open(path, "wb", compresslevel=3) as stream:
                        stream.write(data)
                    info = {"snapshot_sha256": hashlib.sha256(data).hexdigest(),
                            "matrix_sha256": digest([case["duration"], case["distance"]]),
                            "snapshot_bytes": path.stat().st_size, "uncompressed_bytes": len(data),
                            "prepare_ms": (time.perf_counter() - tick) * 1000}
                    snapshots[key] = (path, info)
                    manifest["snapshots"][key] = info
                path, info = snapshots[key]
                budget = 0.001 if family == "time_limit_short" else 0.05 if family == "time_limit_candidate" else args.budget
                result = {**base, **execute(path, solver, budget)}
                if result.get("snapshot_sha256") and result["snapshot_sha256"] != info["snapshot_sha256"]:
                    result["status"] = "SNAPSHOT_HASH_MISMATCH"
            out.write(json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n")
            out.flush()
            print(f"{number}/{len(jobs)} {key} {solver}: {result['status']}", flush=True)
    manifest["system_ram_used_end_kib"] = memory_used_kib()
    manifest["jobs"] = len(jobs)
    manifest["result_sha256"] = hashlib.sha256(args.output.read_bytes()).hexdigest()
    args.output.with_suffix(".manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
