"""Validate regenerated bays, handed clearances, geometry and LOD budgets."""

import tempfile
import unittest
from pathlib import Path

import numpy as np

from .displays import ROOT, SHOPS, Bay, generate


class DisplayTest(unittest.TestCase):
    def test_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)
            generate(output)
            self.assertEqual(len(list(output.iterdir())), 17)
            for path in output.iterdir():
                self.assertEqual(
                    path.read_bytes(), (ROOT / path.name).read_bytes(), path.name
                )

    def test_geometry(self):
        for name in SHOPS:
            previous = 6100
            for lod in range(3):
                with self.subTest(name=name, lod=lod):
                    model = Bay(name, lod)
                    triangles = sum(map(len, model.parts)) // 2
                    self.assertLess(triangles, previous)
                    previous = triangles
                    self.assertEqual(len(model.parts[1]), 12)
                    for part in model.parts:
                        data = np.asarray(part)
                        self.assertTrue(np.isfinite(data).all())
                        self.assertTrue(np.all((data[:, 6:] > 0) & (data[:, 6:] < 1)))
                        pos = data[:, :3]
                        self.assertTrue(np.all(pos >= [-2.701, -0.001, -3.381]))
                        self.assertTrue(np.all(pos <= [2.701, 3.601, 1.011]))
                        self.assertTrue(np.all(pos[pos[:, 2] > 0.20, 1] > 2.20))
                        quads = pos.reshape(-1, 4, 3)
                        for group in ([0, 1, 2], [0, 2, 3]):
                            a, b, c = quads[:, group, :].transpose(1, 0, 2)
                            self.assertTrue(
                                np.all(
                                    np.linalg.norm(np.cross(b - a, c - a), axis=1)
                                    > 1e-10
                                )
                            )
                        # Keep a metre clear behind the closed door to the rear fixtures.
                        x = quads[:, :, 0] * (-1 if model.right else 1)
                        y, z = quads[:, :, 1], quads[:, :, 2]
                        overlap = (
                            (x.max(1) > -2.37)
                            & (x.min(1) < -1.37)
                            & (y.max(1) > 0.051)
                            & (y.min(1) < 2.18)
                            & (z.max(1) > -2.1)
                            & (z.min(1) < -0.705)
                        )
                        self.assertFalse(overlap.any())

    def test_shutter(self):
        with self.assertRaises(ValueError):
            Bay("cafe", 0, 1.1)
        self.assertGreater(
            len(Bay("cafe", 0, 0.41).parts[0]), len(Bay("cafe", 0, 0).parts[0])
        )
