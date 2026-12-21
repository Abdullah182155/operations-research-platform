"""Run one solver in a separate process so peak RSS is attributable to that run."""

import argparse
import gzip
import importlib.metadata
import json
import resource
import time

from solver_adapters import ADAPTERS
from solver_cases import digest, reason, validate, verify


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("snapshot")
    parser.add_argument("solver", choices=ADAPTERS)
    parser.add_argument("--budget", type=float, required=True)
    args = parser.parse_args()
    tick = time.perf_counter()
    cpu = time.process_time()
    with gzip.open(args.snapshot, "rt") as stream:
        case = json.load(stream)
    loaded = time.perf_counter()
    errors = validate(case)
    validated = time.perf_counter()
    result = {"solver": args.solver, "version": importlib.metadata.version(
        "pyvroom" if args.solver == "vroom" else args.solver), "budget_s": args.budget,
        "snapshot_sha256": digest(case)}
    if errors:
        result.update(status="INVALID_INPUT", violations=errors, candidate=None)
    else:
        candidate, native = ADAPTERS[args.solver](case, args.budget)
        solved = time.perf_counter()
        result["native"] = native
        if candidate is None:
            status = "NO_FEASIBLE_CANDIDATE"
            if args.solver == "ortools" and native["native_status"] == 6:
                status = "INFEASIBLE_PROVEN"
            elif args.solver == "ortools" and native["native_status"] == 4:
                status = "TIMEOUT_NO_CANDIDATE"
            result.update(status=status, candidate=None)
        else:
            verification_start = time.perf_counter()
            checked = verify(case, candidate)
            result["verification_ms"] = (time.perf_counter() - verification_start) * 1000
            orders = {o["id"]: o for o in case["orders"]}
            candidate["unassigned_reasons"] = {i: reason(orders[i], case) for i in candidate["unassigned"] if i in orders}
            status = "VERIFIER_FAILED" if not checked["passed"] else (
                "PARTIAL" if candidate["unassigned"] else "FEASIBLE")
            result.update(status=status, candidate=candidate, verification=checked)
        result["adapter_total_ms"] = (solved - validated) * 1000
    done = time.perf_counter()
    result.update(load_ms=(loaded - tick) * 1000, validation_ms=(validated - loaded) * 1000,
                  worker_total_ms=(done - tick) * 1000, cpu_ms=(time.process_time() - cpu) * 1000,
                  peak_rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    print(json.dumps(result, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
