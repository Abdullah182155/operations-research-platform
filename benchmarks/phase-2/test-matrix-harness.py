import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("matrix_harness", Path(__file__).with_name("benchmark-matrices.py"))
H = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(H)


def fake_table(base, points, sources, destinations):
    assert 2 <= len(points) <= 100
    values = [[abs(points[i][0] - points[j][0]) for j in destinations] for i in sources]
    return {"durations": values, "distances": values,
            "sources": [{"distance": 0} for _ in sources]}


class MatrixHarnessTests(unittest.TestCase):
    def test_coordinates(self):
        self.assertEqual(H.coordinates(), H.coordinates())
        self.assertEqual(len(set(H.coordinates())), 501)

    def test_batched_merge_including_singleton_blocks(self):
        for n in (11, 51, 101, 251):
            points = [(i, 0) for i in range(n)]
            with patch.object(H, "table", side_effect=fake_table):
                matrix, requests, _ = H.batched_matrix("unused", points)
            self.assertEqual(len(requests), ((n + 49) // 50) ** 2)
            self.assertEqual(matrix["duration"], [[abs(i - j) for j in range(n)] for i in range(n)])
            self.assertEqual(H.matrix_stats(matrix, n)["duration"]["nonzero_diagonal"], 0)

    def test_unreachable_is_preserved(self):
        matrix = {"duration": [[0, None], [1, 0]], "distance": [[0, None], [2, 0]], "snaps": [0, 0]}
        stats = H.matrix_stats(matrix, 2)
        self.assertEqual(stats["duration"]["unreachable_cells"], 1)
        self.assertEqual(stats["duration"]["asymmetric_pairs"], 1)

    def test_allocated_graph_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "cairo").mkdir()
            (root / "cairo" / "cairo.osrm.test").write_bytes(b"test")
            self.assertGreater(H.allocated_graph_bytes(root, "cairo"), 0)


if __name__ == "__main__":
    unittest.main()
