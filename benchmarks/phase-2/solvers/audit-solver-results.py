"""Replay saved candidates against their local immutable snapshots without solver libraries."""

import argparse
from collections import defaultdict
import gzip
import hashlib
import json
from pathlib import Path

from solver_cases import digest, validate, verify


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("results", type=Path)
    parser.add_argument("--run-directory", type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.results.with_suffix(".manifest.json").read_text(encoding="utf-8"))
    if hashlib.sha256(args.results.read_bytes()).hexdigest() != manifest["result_sha256"]:
        raise SystemExit("Result file hash mismatch")
    run = args.run_directory or Path(manifest["run_directory"])
    groups = defaultdict(list)
    for line in args.results.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if "snapshot_sha256" in row:
            groups[f'{row["family"]}-S{row["size"]}-{row["policy"]}'].append(row)
    replayed = rejected = 0
    for key, rows in groups.items():
        with gzip.open(run / f"{key}.json.gz", "rt", encoding="utf-8") as stream:
            case = json.load(stream)
        info = manifest["snapshots"][key]
        if digest(case) != info["snapshot_sha256"] or digest([case["duration"], case["distance"]]) != info["matrix_sha256"]:
            raise SystemExit(f"Snapshot or matrix hash mismatch: {key}")
        for row in rows:
            if row["snapshot_sha256"] != info["snapshot_sha256"]:
                raise SystemExit(f"Run snapshot hash mismatch: {key}")
            if row.get("candidate") is not None:
                checked = verify(case, row["candidate"])
                if checked != row["verification"]:
                    raise SystemExit(f"Verification replay mismatch: {key}, {row['solver']}")
                replayed += 1
                rejected += not checked["passed"]
            elif row["status"] == "INVALID_INPUT" and validate(case) != row["violations"]:
                raise SystemExit(f"Input validation mismatch: {key}")
    print(f"Replayed {replayed} candidates, including {rejected} recorded rejection(s); {len(groups)} snapshots verified.")


if __name__ == "__main__":
    main()
