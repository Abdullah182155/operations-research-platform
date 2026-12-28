"""Local OSRM table benchmark. Run after prepare-matrices.sh in WSL."""

import argparse
import contextlib
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import socket
import statistics
import subprocess
import time
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("ORP_BENCH_ROOT", Path.home() / ".local/share/orp-phase2"))
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
SIZES = (10, 50, 100, 250, 500)
BLOCK = 50


def coordinates():
    rng = random.Random(20261221)
    points = [(31.18 + (x + rng.uniform(0.1, 0.9)) * 0.18 / 25,
               30.00 + (y + rng.uniform(0.1, 0.9)) * 0.12 / 20)
              for y in range(20) for x in range(25)]
    rng.shuffle(points)
    return [(31.235, 30.045)] + [(round(lon, 6), round(lat, 6)) for lon, lat in points]


def get_json(url):
    with OPENER.open(url, timeout=180) as response:
        return json.load(response)


def coordinate_string(points):
    return ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in points)


def table(base, points, sources=None, destinations=None):
    query = "annotations=duration,distance"
    if sources is not None:
        query += "&sources=" + ";".join(map(str, sources))
        query += "&destinations=" + ";".join(map(str, destinations))
    url = f"{base}/table/v1/driving/{coordinate_string(points)}?{query}"
    result = get_json(url)
    if result.get("code") != "Ok":
        raise RuntimeError(f"OSRM table failed: {result.get('code')} {result.get('message')}")
    return result


def full_matrix(base, points):
    start = time.perf_counter()
    result = table(base, points)
    elapsed = (time.perf_counter() - start) * 1000
    return {"duration": result["durations"], "distance": result["distances"],
            "snaps": [p["distance"] for p in result["sources"]]}, [elapsed], elapsed


def batched_matrix(base, points):
    n = len(points)
    matrices = {key: [[None] * n for _ in range(n)] for key in ("duration", "distance")}
    snaps = [None] * n
    request_ms = []
    start = time.perf_counter()
    for i in range(0, n, BLOCK):
        rows = list(range(i, min(i + BLOCK, n)))
        for j in range(0, n, BLOCK):
            cols = list(range(j, min(j + BLOCK, n)))
            indices = list(dict.fromkeys(rows + cols))
            if len(indices) == 1:
                indices.append(0 if indices[0] != 0 else 1)
            position = {value: index for index, value in enumerate(indices)}
            tick = time.perf_counter()
            try:
                result = table(base, [points[k] for k in indices],
                               [position[k] for k in rows], [position[k] for k in cols])
            except urllib.error.HTTPError as exc:
                raise RuntimeError(f"Batch {i},{j}: HTTP {exc.code}: {exc.read().decode()[:500]}") from exc
            request_ms.append((time.perf_counter() - tick) * 1000)
            for r, row in enumerate(rows):
                snaps[row] = result["sources"][r]["distance"]
                for c, col in enumerate(cols):
                    matrices["duration"][row][col] = result["durations"][r][c]
                    matrices["distance"][row][col] = result["distances"][r][c]
    return {**matrices, "snaps": snaps}, request_ms, (time.perf_counter() - start) * 1000


def matrix_stats(matrix, n):
    stats = {}
    digest = hashlib.sha256()
    for key in ("duration", "distance"):
        values = matrix[key]
        if len(values) != n or any(len(row) != n for row in values):
            raise ValueError(f"Invalid {key} dimensions")
        invalid = sum(v is not None and (not math.isfinite(v) or v < 0) for row in values for v in row)
        diagonal = sum(values[i][i] != 0 for i in range(n))
        unreachable = sum(v is None for row in values for v in row)
        asymmetric = sum(values[i][j] != values[j][i] for i in range(n) for j in range(i + 1, n))
        stats[key] = {"invalid": invalid, "nonzero_diagonal": diagonal,
                      "unreachable_cells": unreachable, "asymmetric_pairs": asymmetric}
        digest.update(json.dumps(values, separators=(",", ":"), allow_nan=False).encode())
    stats["sha256"] = digest.hexdigest()
    stats["snap_meters"] = {"median": statistics.median(matrix["snaps"]),
                            "max": max(matrix["snaps"]),
                            "over_1000": sum(x > 1000 for x in matrix["snaps"])}
    return stats


def differences(a, b):
    return {key: sum(x != y for row_a, row_b in zip(a[key], b[key]) for x, y in zip(row_a, row_b))
            for key in ("duration", "distance")}


def peak_rss(pid):
    try:
        status = Path(f"/proc/{pid}/status").read_text()
        match = re.search(r"^VmHWM:\s+(\d+) kB", status, re.MULTILINE)
        return int(match.group(1)) if match else None
    except FileNotFoundError:
        return None


@contextlib.contextmanager
def server(run, region, limit):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    args = ["bash", str(HERE.parent / "env" / "osrm-command.sh"), "osrm-routed", "--algorithm", "mld",
            "--threads", "2", "--ip", "127.0.0.1", "--port", str(port)]
    if limit:
        args += ["--max-table-size", str(limit)]
    args += [str(run / region / f"{region}.osrm")]
    with (run / f"{region}-server-{limit or 'default'}.log").open("w") as log:
        proc = subprocess.Popen(args, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(600):
                if proc.poll() is not None:
                    raise RuntimeError(f"OSRM exited {proc.returncode}; see server log")
                try:
                    get_json(f"{base}/nearest/v1/driving/31.235,30.045")
                    break
                except (OSError, urllib.error.URLError):
                    time.sleep(0.2)
            else:
                raise TimeoutError("OSRM startup timed out")
            yield base, proc, args
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def route_samples(base):
    pairs = [((31.2357, 30.0444), (31.2243, 30.0617)),
             ((31.2243, 30.0617), (31.2357, 30.0444)),
             ((31.2357, 30.0444), (31.2620, 30.0350))]
    samples = []
    for pair in pairs:
        result = get_json(f"{base}/route/v1/driving/{coordinate_string(pair)}?overview=false&steps=true")
        item = {"input_lon_lat": pair, "code": result.get("code")}
        if result.get("routes"):
            route = result["routes"][0]
            item.update(distance_m=route["distance"], duration_s=route["duration"],
                        snapped=[w["location"] for w in result["waypoints"]],
                        snap_m=[w["distance"] for w in result["waypoints"]],
                        first_step_names=[s["name"] for s in route["legs"][0]["steps"][:8]])
        samples.append(item)
    return samples


def parse_time(path):
    text = path.read_text()
    elapsed = re.search(r"Elapsed \(wall clock\) time.*?: (.+)", text)
    rss = re.search(r"Maximum resident set size \(kbytes\): (\d+)", text)
    return {"wall_clock": elapsed.group(1) if elapsed else None,
            "max_rss_kib": int(rss.group(1)) if rss else None}


def allocated_graph_bytes(run, region):
    files = sorted((run / region).glob("*.osrm*"))
    output = subprocess.check_output(["du", "-B1", "-c", *map(str, files)], text=True)
    return int(output.splitlines()[-1].split()[0])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", type=Path, default=None)
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("repeats must be positive")
    run = args.run or Path((ROOT / "matrix-runs/latest-run.txt").read_text().strip())
    points = coordinates()
    report = {"metadata": {"seed": 20261221, "repeats": args.repeats, "block_size": BLOCK,
                           "coordinates_sha256": hashlib.sha256(coordinate_string(points).encode()).hexdigest(),
                           "units": {"duration": "seconds", "distance": "meters"},
                           "profile": "car.lua", "algorithm": "MLD", "threads": 2}, "regions": {}}
    for region in ("cairo", "egypt"):
        result = {"preprocessing": {name: parse_time(run / f"{region}-{name}.time.txt")
                                     for name in ("extract", "partition", "customize")},
                  "graph_bytes": int((run / f"{region}-graph-bytes.txt").read_text()),
                  "graph_allocated_bytes": allocated_graph_bytes(run, region), "runs": []}
        if region == "cairo":
            result["clip"] = parse_time(run / "cairo-clip.time.txt")
            result["clip_bbox"] = [31.10, 29.90, 31.55, 30.25]
        refs = {}
        with server(run, region, None) as (base, proc, command):
            result["default_command"] = command[:-1] + ["<region>.osrm"]
            for stops in SIZES:
                subset = points[:stops + 1]
                try:
                    matrix, times, elapsed = full_matrix(base, subset)
                    probe = {"status": "ok", "elapsed_ms": elapsed, "stats": matrix_stats(matrix, len(subset))}
                except urllib.error.HTTPError as exc:
                    probe = {"status": f"HTTP {exc.code}", "response": exc.read().decode()[:500]}
                result.setdefault("default_full_probe", {})[str(stops)] = probe
                for repeat in range(args.repeats):
                    matrix, times, elapsed = batched_matrix(base, subset)
                    stats = matrix_stats(matrix, len(subset))
                    result["runs"].append({"stops": stops, "mode": "batched_default", "repeat": repeat + 1,
                                           "elapsed_ms": elapsed, "request_ms": times, "stats": stats})
                    if repeat == 0:
                        refs[stops] = matrix
                        with gzip.open(run / f"{region}-{stops}-batch.json.gz", "wt") as out:
                            json.dump(matrix, out, separators=(",", ":"))
            result["default_server_peak_rss_kib"] = peak_rss(proc.pid)
            result["route_samples"] = route_samples(base)
        with server(run, region, 501) as (base, proc, command):
            result["override_command"] = command[:-1] + ["<region>.osrm"]
            for stops in SIZES:
                subset = points[:stops + 1]
                for repeat in range(args.repeats):
                    matrix, times, elapsed = full_matrix(base, subset)
                    stats = matrix_stats(matrix, len(subset))
                    result["runs"].append({"stops": stops, "mode": "full_override", "repeat": repeat + 1,
                                           "elapsed_ms": elapsed, "request_ms": times, "stats": stats,
                                           "difference_from_first_batch": differences(matrix, refs[stops])})
                    if repeat == 0:
                        with gzip.open(run / f"{region}-{stops}-full.json.gz", "wt") as out:
                            json.dump(matrix, out, separators=(",", ":"))
            result["override_server_peak_rss_kib"] = peak_rss(proc.pid)
        report["regions"][region] = result
        (run / "matrix-results.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
        print(f"Completed {region}; results in {run}", flush=True)


if __name__ == "__main__":
    main()
