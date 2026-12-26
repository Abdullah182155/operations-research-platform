"""Benchmark-only adapters. Each returns a canonical candidate and native metadata."""

from datetime import timedelta
import time

from solver_cases import compatible


def value(obj, name):
    attr = getattr(obj, name)
    return attr() if callable(attr) else attr


def route(vid, depot, start, end, visits):
    return {"vehicle": vid, "start": depot, "end": depot, "start_time": start,
            "end_time": end, "visits": visits}


def ortools_solve(case, budget):
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    tick = time.perf_counter()
    vehicles, orders = case["vehicles"], case["orders"]
    manager = pywrapcp.RoutingIndexManager(len(case["duration"]), len(vehicles),
                                          [v["depot"] for v in vehicles], [v["depot"] for v in vehicles])
    routing = pywrapcp.RoutingModel(manager)
    policy = case["policy"]
    def cost(i, j):
        a, b = manager.IndexToNode(i), manager.IndexToNode(j)
        if case["duration"][a][b] is None:
            return 0  # These arcs are removed from NextVar below.
        return case["distance"][a][b] * policy["distance"] + case["duration"][a][b] * policy["time"]
    cost_id = routing.RegisterTransitCallback(cost)
    routing.SetArcCostEvaluatorOfAllVehicles(cost_id)
    by_node = {o["node"]: o for o in orders}
    def transit(i, j):
        a, b = manager.IndexToNode(i), manager.IndexToNode(j)
        return (case["duration"][a][b] or 0) + (by_node[a]["service"] if a in by_node else 0)
    for i in range(routing.Size()):
        for j in range(manager.GetNumberOfIndices()):
            if i != j and case["duration"][manager.IndexToNode(i)][manager.IndexToNode(j)] is None:
                routing.NextVar(i).RemoveValue(j)
    time_id = routing.RegisterTransitCallback(transit)
    routing.AddDimension(time_id, 43200, 43200, False, "Time")
    clock = routing.GetDimensionOrDie("Time")
    for v in vehicles:
        vid = v["id"]
        routing.SetFixedCostOfVehicle(policy["fixed"], vid)
        clock.CumulVar(routing.Start(vid)).SetValue(v["shift_start"])
        clock.CumulVar(routing.End(vid)).SetRange(v["shift_start"], v["shift_end"])
        clock.SetSpanUpperBoundForVehicle(v["max_duration"], vid)
        routing.AddVariableMinimizedByFinalizer(clock.CumulVar(routing.End(vid)))
    for dim in case["dimensions"]:
        def demand(index, dim=dim):
            order = by_node.get(manager.IndexToNode(index))
            return order["demand"][dim] if order else 0
        callback = routing.RegisterUnaryTransitCallback(demand)
        routing.AddDimensionWithVehicleCapacity(callback, 0, [v["capacity"][dim] for v in vehicles], True, f"Load{dim}")
    for o in orders:
        index = manager.NodeToIndex(o["node"])
        if not o["required"]:
            routing.AddDisjunction([index], policy["drop"])
        allowed = [v["id"] for v in vehicles if compatible(o, v)]
        if not allowed:
            routing.solver().Add(routing.ActiveVar(index) == 0)
        elif len(allowed) < len(vehicles):
            routing.VehicleVar(index).SetValues([-1, *allowed])
        clock.CumulVar(index).SetRange(o["early"], o["late"] + (o["late_cap"] if o["soft"] else 0))
        if o["soft"]:
            clock.SetCumulVarSoftUpperBound(index, o["late"], policy["late"])
        routing.AddVariableMinimizedByFinalizer(clock.CumulVar(index))
    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.FromMilliseconds(round(budget * 1000))
    built = time.perf_counter()
    solution = routing.SolveWithParameters(params)
    solved = time.perf_counter()
    status = routing.status()
    meta = {"native_status": status, "optimality_proven": status == 7,
            "build_ms": (built - tick) * 1000, "solve_ms": (solved - built) * 1000}
    if solution is None:
        return None, meta
    routes = []
    for v in vehicles:
        vid = v["id"]
        index = routing.Start(vid)
        visits = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            if node in by_node:
                visits.append({"order": by_node[node]["id"], "start": solution.Value(clock.CumulVar(index))})
            index = solution.Value(routing.NextVar(index))
        if visits:
            routes.append(route(vid, v["depot"], v["shift_start"], solution.Value(clock.CumulVar(index)), visits))
    unassigned = [o["id"] for o in orders if not solution.Value(routing.ActiveVar(manager.NodeToIndex(o["node"])))]
    return {"routes": routes, "unassigned": unassigned, "objective": solution.ObjectiveValue()}, meta


def pyvrp_solve(case, budget):
    from pyvrp import Model
    from pyvrp.stop import MaxRuntime

    if any(x is None for row in case["duration"] for x in row):
        raise ValueError("PyVRP benchmark adapter does not support unreachable arcs")
    if any(o["soft"] or o["allowed"] is not None for o in case["orders"]) or case["policy_name"] != "distance":
        raise ValueError("PyVRP benchmark adapter does not support soft windows, arbitrary compatibility or this objective")
    tick = time.perf_counter()
    models = []
    for depot in range(case["depot_count"]):
        vehicles = [v for v in case["vehicles"] if v["depot"] == depot]
        orders = [o for o in case["orders"] if o["depot"] == depot]
        model = Model()
        nodes = [depot] + [o["node"] for o in orders]
        locations = [model.add_location(i, 0) for i in range(len(nodes))]
        d = model.add_depot(locations[0], tw_late=43200)
        for o, loc in zip(orders, locations[1:]):
            model.add_client(loc, delivery=[o["demand"][dim] for dim in case["dimensions"]],
                             service_duration=o["service"], tw_early=o["early"], tw_late=o["late"],
                             required=o["required"], prize=0 if o["required"] else case["policy"]["drop"])
        for v in vehicles:
            model.add_vehicle_type(1, capacity=[v["capacity"][dim] for dim in case["dimensions"]],
                                   start_depot=d, end_depot=d, fixed_cost=case["policy"]["fixed"],
                                   tw_early=v["shift_start"], start_late=v["shift_start"],
                                   tw_late=v["shift_end"], shift_duration=v["max_duration"],
                                   unit_distance_cost=1, unit_duration_cost=0)
        for i, a in enumerate(locations):
            for j, b in enumerate(locations):
                model.add_edge(a, b, distance=case["distance"][nodes[i]][nodes[j]],
                               duration=case["duration"][nodes[i]][nodes[j]])
        models.append((depot, model, vehicles, orders))
    built = time.perf_counter()
    results = [model.solve(stop=MaxRuntime(budget / len(models)), seed=42, display=False, collect_stats=False)
               for _, model, _, _ in models]
    solved = time.perf_counter()
    meta = {"native_status": ["FEASIBLE" if r.is_feasible() else "NO_FEASIBLE_CANDIDATE" for r in results],
            "optimality_proven": False, "build_ms": (built - tick) * 1000,
            "solve_ms": (solved - built) * 1000, "seed": 42, "depot_decomposition": len(models) > 1}
    if not all(r.is_feasible() for r in results):
        return None, meta
    routes, assigned = [], set()
    objective = 0
    for (depot, _, vehicles, orders), result in zip(models, results):
        objective += int(result.cost())
        for r in result.best.routes():
            v = vehicles[value(r, "vehicle_type")]
            visits = []
            for activity in r:
                if value(activity, "is_client"):
                    o = orders[value(activity, "idx")]
                    assigned.add(o["id"])
                    visits.append({"order": o["id"], "start": value(activity, "start_time")})
            routes.append(route(v["id"], depot, value(r, "start_time"), value(r, "end_time"), visits))
    return {"routes": routes, "unassigned": [o["id"] for o in case["orders"] if o["id"] not in assigned],
            "objective": objective}, meta


def vroom_solve(case, budget):
    import vroom

    if any(x is None for row in case["duration"] for x in row):
        raise ValueError("VROOM benchmark adapter does not support unreachable arcs")
    if any(o["soft"] for o in case["orders"]) or case["policy_name"] != "distance":
        raise ValueError("VROOM benchmark adapter does not support soft windows or this objective")
    tick = time.perf_counter()
    model = vroom.Input()
    model.set_durations_matrix("car", case["duration"])
    model.set_distances_matrix("car", case["distance"])
    model.set_costs_matrix("car", case["distance"])
    skills_needed = case["depot_count"] > 1 or any(o["allowed"] is not None for o in case["orders"])
    for v in case["vehicles"]:
        skills = {o["id"] + 1 for o in case["orders"] if compatible(o, v)} if skills_needed else None
        end = min(v["shift_end"], v["shift_start"] + v["max_duration"])
        model.add_vehicle(vroom.Vehicle(v["id"], start=v["depot"], end=v["depot"],
                          capacity=[v["capacity"][d] for d in case["dimensions"]], skills=skills,
                          time_window=vroom.TimeWindow(v["shift_start"], end),
                          max_travel_time=v["max_duration"], costs=vroom.VehicleCosts(fixed=case["policy"]["fixed"])))
    for o in case["orders"]:
        model.add_job(vroom.Job(o["id"], location=o["node"],
                                delivery=[o["demand"][d] for d in case["dimensions"]],
                                default_service=o["service"], priority=100,
                                skills={o["id"] + 1} if skills_needed else None,
                                time_windows=[vroom.TimeWindow(o["early"], o["late"])]))
    built = time.perf_counter()
    solution = model.solve(exploration_level=3, nb_threads=1, timeout=timedelta(seconds=budget)).to_dict()
    solved = time.perf_counter()
    meta = {"native_status": solution.get("code"), "optimality_proven": False,
            "build_ms": (built - tick) * 1000, "solve_ms": (solved - built) * 1000,
            "native_cost": solution["summary"]["cost"], "drop_penalty_in_native_objective": False}
    routes = []
    vehicles = {v["id"]: v for v in case["vehicles"]}
    for r in solution["routes"]:
        v = vehicles[r["vehicle"]]
        visits = [{"order": s["id"], "start": s["arrival"] + s["waiting_time"] + s["setup"]}
                  for s in r["steps"] if s["type"] == "job"]
        routes.append(route(v["id"], v["depot"], v["shift_start"], r["steps"][-1]["arrival"], visits))
    unassigned = [o["id"] for o in solution["unassigned"]]
    # The drop term is added for common evaluation. VROOM does not optimize this term.
    return {"routes": routes, "unassigned": unassigned,
            "objective": solution["summary"]["cost"] + len(unassigned) * case["policy"]["drop"]}, meta


ADAPTERS = {"ortools": ortools_solve, "pyvrp": pyvrp_solve, "vroom": vroom_solve}
