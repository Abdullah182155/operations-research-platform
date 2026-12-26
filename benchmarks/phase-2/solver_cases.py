"""Deterministic benchmark snapshots and solver-independent route verification."""

import gzip
import hashlib
import json
import math
import random
from pathlib import Path

SIZES = ((10, 2), (50, 5), (100, 10), (250, 25), (500, 50))
POLICIES = {
    "distance": {"distance": 1, "time": 0, "fixed": 1500, "drop": 50000, "late": 4},
    "time": {"distance": 0, "time": 1, "fixed": 600, "drop": 30000, "late": 4},
    "operating": {"distance": 2, "time": 3, "fixed": 2500, "drop": 90000, "late": 4},
}
SENSITIVITY = {
    "full_cap1800": (1800, 4), "full_cap5400": (5400, 4),
    "full_rate1": (10800, 1), "full_rate12": (10800, 12),
}


def encode(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True, allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(encode(value)).hexdigest()


def load_road(path):
    with gzip.open(path, "rt") as stream:
        road = json.load(stream)
    core = [i for i, value in enumerate(road["duration"][0])
            if value is not None and road["duration"][i][0] is not None]
    if len(core) < 490:
        raise ValueError("Expected the connected Cairo grid from Task 2")
    return road, core


def make_case(road, core, size, fleet, family="baseline", policy="distance"):
    rng = random.Random(20261221 + size)
    selected = list(core)
    rng.shuffle(selected)
    full = family == "full" or family in SENSITIVITY
    multi = family in ("multi_depot", "compatibility") or full
    depots = [0, selected[0]] if multi else [0]
    source = depots + [selected[i % len(selected)] for i in range(size)]
    if family == "colocated":
        source[len(depots)] = depots[0]
        source[len(depots) + 1] = depots[0]

    def scaled(key):
        return [[None if road[key][i][j] is None else math.floor(road[key][i][j] + 0.5)
                 for j in source] for i in source]

    vehicles = [{"id": v, "depot": v % len(depots), "capacity": [1600 + (v % 3) * 200, 7000 + (v % 3) * 500],
                 "shift_start": (v % 2) * 300, "shift_end": 43200, "max_duration": 36000}
                for v in range(fleet)]
    orders = []
    for i in range(size):
        depot = i % len(depots)
        early = (i % 4) * 600
        late = 28800 + (i % 3) * 1800
        allowed = None
        if family == "compatibility" or full:
            allowed = [v for v in range(fleet) if v % 3 != i % 3]
        soft = full and i % 3 == 0
        if soft:
            late = early + 900
        orders.append({"id": i, "node": len(depots) + i, "depot": depot,
                       "demand": [60 + (i * 17) % 71, 250 + (i * 43) % 301],
                       "early": early, "late": late, "soft": soft,
                       "late_cap": SENSITIVITY.get(family, (10800, 4))[0] if soft else 0,
                       "service": 120 + (i % 4) * 40, "allowed": allowed, "required": False})
    dims = [0, 1]
    if family == "weight":
        dims = [0]
    if family == "volume":
        dims = [1]
    if family in ("oversized", "mandatory_infeasible"):
        orders[0]["demand"] = [100000, 100000]
        orders[0]["required"] = family == "mandatory_infeasible"
    if family == "aggregate_deficit":
        for vehicle in vehicles:
            vehicle["capacity"] = [400, 1600]
    if family == "tight_windows":
        for order in orders[:3]:
            order.update(early=0, late=1)
    if family == "compatibility":
        orders[0]["allowed"] = []
    if family == "colocated":
        orders[0]["demand"] = [0, 0]
    policy_values = dict(POLICIES[policy])
    if family in SENSITIVITY:
        policy_values["late"] = SENSITIVITY[family][1]
    case = {"version": 1, "size": size, "family": family, "policy_name": policy,
            "policy": policy_values, "dimensions": dims, "depot_count": len(depots),
            "vehicles": vehicles, "orders": orders, "duration": scaled("duration"),
            "distance": scaled("distance"), "source_indices": source}
    if family == "invalid_matrix":
        case["duration"][0][1] = -1
    if family == "unreachable":
        node = orders[-1]["node"]
        for key in ("duration", "distance"):
            for i in range(len(case[key])):
                if i != node:
                    case[key][i][node] = case[key][node][i] = None
    if family == "invalid_window":
        orders[0].update(early=100, late=1)
    return case


def validate(case):
    errors = []
    n = case["depot_count"] + len(case["orders"])
    for key in ("duration", "distance"):
        matrix = case[key]
        if len(matrix) != n or any(len(row) != n for row in matrix):
            errors.append("MATRIX_DIMENSIONS")
            continue
        if any(x is not None and (type(x) is not int or x < 0) for row in matrix for x in row):
            errors.append("MATRIX_VALUE")
        if any(matrix[i][i] != 0 for i in range(n)):
            errors.append("MATRIX_DIAGONAL")
    if all(len(case[k]) == n and all(len(row) == n for row in case[k]) for k in ("duration", "distance")):
        if any((case["duration"][i][j] is None) != (case["distance"][i][j] is None)
               for i in range(n) for j in range(n)):
            errors.append("MATRIX_REACHABILITY_MISMATCH")
    if any(o["early"] > o["late"] or o["late_cap"] < 0 for o in case["orders"]):
        errors.append("WINDOW_BOUNDS")
    return sorted(set(errors))


def compatible(order, vehicle):
    return order["depot"] == vehicle["depot"] and (order["allowed"] is None or vehicle["id"] in order["allowed"])


def reason(order, case):
    vehicles = [v for v in case["vehicles"] if compatible(order, v)]
    if not vehicles:
        return "NO_COMPATIBLE_VEHICLE"
    if all(any(order["demand"][d] > v["capacity"][d] for d in case["dimensions"]) for v in vehicles):
        return "EXCEEDS_MAX_VEHICLE_CAPACITY"
    return "SOLVER_LEFT_UNASSIGNED"


def verify(case, candidate):
    """Replay supplied service starts against raw matrices. No solver imports."""
    errors = set(validate(case))
    if errors:
        return {"passed": False, "violations": sorted(errors), "objective_difference": None}
    orders = {o["id"]: o for o in case["orders"]}
    vehicles = {v["id"]: v for v in case["vehicles"]}
    seen, used = set(), set()
    distance = drive = wait = service = lateness = 0
    for route in candidate["routes"]:
        vid = route["vehicle"]
        if vid not in vehicles:
            errors.add("UNKNOWN_VEHICLE")
            continue
        v = vehicles[vid]
        if vid in used:
            errors.add("DUPLICATE_VEHICLE")
        used.add(vid)
        if route["start"] != v["depot"] or route["end"] != v["depot"]:
            errors.add("WRONG_DEPOT")
        if route["start_time"] != v["shift_start"]:
            errors.add("SHIFT_START")
        node, clock = v["depot"], route["start_time"]
        load = [0, 0]
        for visit in route["visits"]:
            oid = visit["order"]
            if oid not in orders:
                errors.add("UNKNOWN_ORDER")
                continue
            if oid in seen:
                errors.add("DUPLICATE_ORDER")
            seen.add(oid)
            o = orders[oid]
            if not compatible(o, v):
                errors.add("INCOMPATIBLE_OR_DEPOT")
            travel = case["duration"][node][o["node"]]
            if travel is None or case["distance"][node][o["node"]] is None:
                return {"passed": False, "violations": ["UNREACHABLE_ARC"], "objective_difference": None}
            arrival = clock + travel
            start = visit["start"]
            if start < arrival or start < o["early"]:
                errors.add("EARLY_SERVICE")
            if start > o["late"] + (o["late_cap"] if o["soft"] else 0):
                errors.add("WINDOW_EXCEEDED")
            distance += case["distance"][node][o["node"]]
            drive += travel
            wait += max(0, start - arrival)
            service += o["service"]
            lateness += max(0, start - o["late"]) if o["soft"] else 0
            for d in case["dimensions"]:
                load[d] += o["demand"][d]
            node, clock = o["node"], start + o["service"]
        if any(load[d] > v["capacity"][d] for d in case["dimensions"]):
            errors.add("CAPACITY_EXCEEDED")
        back = case["duration"][node][v["depot"]]
        if back is None or case["distance"][node][v["depot"]] is None:
            return {"passed": False, "violations": ["UNREACHABLE_ARC"], "objective_difference": None}
        distance += case["distance"][node][v["depot"]]
        drive += back
        if route["end_time"] < clock + back:
            errors.add("RETURN_TOO_EARLY")
        if route["end_time"] > v["shift_end"] or route["end_time"] - route["start_time"] > v["max_duration"]:
            errors.add("SHIFT_OR_DURATION_EXCEEDED")
    unassigned = candidate["unassigned"]
    if len(unassigned) != len(set(unassigned)) or seen & set(unassigned) or seen | set(unassigned) != set(orders):
        errors.add("PARTITION_INVALID")
    if any(orders[i]["required"] for i in unassigned if i in orders):
        errors.add("MANDATORY_UNASSIGNED")
    p = case["policy"]
    components = {"distance_cost": distance * p["distance"], "time_cost": drive * p["time"],
                  "fixed_cost": len(used) * p["fixed"], "drop_cost": len(unassigned) * p["drop"],
                  "late_cost": lateness * p["late"]}
    objective = sum(components.values())
    difference = objective - candidate["objective"]
    if difference:
        errors.add("OBJECTIVE_MISMATCH")
    return {"passed": not errors, "violations": sorted(errors), "objective_difference": difference,
            "objective": objective, "components": components, "served": len(seen), "unassigned": len(unassigned),
            "vehicles": len(used), "distance_m": distance, "drive_s": drive, "wait_s": wait,
            "service_s": service, "late_s": lateness}
