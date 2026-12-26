import copy
import unittest

from solver_cases import validate, verify


def fixture():
    case = {"depot_count": 1, "dimensions": [0, 1],
            "duration": [[0, 10, 20], [10, 0, 10], [20, 10, 0]],
            "distance": [[0, 100, 250], [110, 0, 100], [260, 110, 0]],
            "policy": {"distance": 1, "time": 0, "fixed": 1500, "drop": 50000, "late": 4},
            "vehicles": [{"id": 0, "depot": 0, "capacity": [10, 20], "shift_start": 0,
                          "shift_end": 100, "max_duration": 100}],
            "orders": [{"id": 0, "node": 1, "depot": 0, "demand": [3, 5], "early": 20,
                        "late": 30, "soft": False, "late_cap": 0, "service": 5, "allowed": None, "required": True},
                       {"id": 1, "node": 2, "depot": 0, "demand": [4, 6], "early": 0,
                        "late": 25, "soft": True, "late_cap": 20, "service": 5, "allowed": None, "required": False}]}
    candidate = {"routes": [{"vehicle": 0, "start": 0, "end": 0, "start_time": 0, "end_time": 60,
                              "visits": [{"order": 0, "start": 20}, {"order": 1, "start": 35}]}],
                 "unassigned": [], "objective": 2000}
    return case, candidate


class VerifierTests(unittest.TestCase):
    def test_valid_replay(self):
        case, candidate = fixture()
        result = verify(case, candidate)
        self.assertTrue(result["passed"], result)
        self.assertEqual((result["distance_m"], result["drive_s"], result["wait_s"], result["late_s"]), (460, 40, 10, 10))

    def test_mutations(self):
        case, candidate = fixture()
        mutations = [
            ("DUPLICATE_ORDER", lambda c, s: s["routes"][0]["visits"].append({"order": 0, "start": 40})),
            ("MANDATORY_UNASSIGNED", lambda c, s: (s["routes"][0]["visits"].pop(0), s["unassigned"].append(0))),
            ("WRONG_DEPOT", lambda c, s: s["routes"][0].update(end=1)),
            ("CAPACITY_EXCEEDED", lambda c, s: c["vehicles"][0].update(capacity=[1, 1])),
            ("WINDOW_EXCEEDED", lambda c, s: s["routes"][0]["visits"][0].update(start=31)),
            ("SHIFT_OR_DURATION_EXCEEDED", lambda c, s: c["vehicles"][0].update(max_duration=50)),
            ("OBJECTIVE_MISMATCH", lambda c, s: s.update(objective=1999)),
            ("INCOMPATIBLE_OR_DEPOT", lambda c, s: c["orders"][0].update(allowed=[])),
            ("MATRIX_VALUE", lambda c, s: c["duration"][0].__setitem__(1, -1)),
        ]
        for code, mutate in mutations:
            with self.subTest(code=code):
                c, s = copy.deepcopy(case), copy.deepcopy(candidate)
                mutate(c, s)
                result = verify(c, s)
                self.assertFalse(result["passed"])
                self.assertIn(code, result["violations"])

    def test_invalid_window(self):
        case, _ = fixture()
        case["orders"][0].update(early=100, late=1)
        self.assertIn("WINDOW_BOUNDS", validate(case))

    def test_unreachable_arc_is_valid_but_forbidden(self):
        case, candidate = fixture()
        case["duration"][1][2] = case["distance"][1][2] = None
        self.assertEqual(validate(case), [])
        self.assertIn("UNREACHABLE_ARC", verify(case, candidate)["violations"])
        case["distance"][1][2] = 100
        self.assertIn("MATRIX_REACHABILITY_MISMATCH", validate(case))

    def test_solver_avoids_unreachable_and_preserves_partition(self):
        try:
            import ortools  # noqa: F401
        except ImportError:
            self.skipTest("OR-Tools is not installed")
        from solver_adapters import ortools_solve
        case, _ = fixture()
        case["orders"][0]["soft"] = False
        case["orders"][1]["soft"] = False
        case["policy_name"] = "distance"
        for key in ("duration", "distance"):
            for i in (0, 1):
                case[key][i][2] = case[key][2][i] = None
        candidate, _ = ortools_solve(case, 0.1)
        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["unassigned"], [1])
        result = verify(case, candidate)
        self.assertTrue(result["passed"], result)


if __name__ == "__main__":
    unittest.main()
