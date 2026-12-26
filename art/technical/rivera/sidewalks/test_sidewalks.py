"""Regression checks for the generated assets and the pavement seams."""

import math
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import sidewalks as kit


def surface(kind, lod):
    mesh = kit.Walk(kind, lod)
    mesh.paving()
    mesh.curb()
    return np.array(mesh.parts[0]).reshape(-1, 4, 8)


class SidewalkTest(unittest.TestCase):
    def test_rebuild(self):
        source = kit.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(kit, "ROOT", target),
                patch.object(kit.Walk, "output", target),
            ):
                kit.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 18)
            self.assertEqual(len(list(target.glob("*.png"))), 2)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_winding_and_plan_area(self):
        for kind in kit.TYPES:
            for lod in range(3):
                with self.subTest(kind=kind, lod=lod):
                    faces = surface(kind, lod)
                    a, b, c, d = faces[:, :, :3].transpose(1, 0, 2)
                    area = 0
                    for v, w in ((b, c), (c, d)):
                        normal = np.cross(v - a, w - a)
                        self.assertTrue(
                            ((normal * faces[:, 0, 3:6]).sum(axis=1) > 0).all()
                        )
                        self.assertGreaterEqual(normal[:, 1].min(), -1e-10)
                        area += normal[:, 1].sum() / 2
                    expected = (
                        8 * 3.15**2 * math.sin(math.pi / 32)
                        if kind == "turn"
                        else 3.6 * 3.15
                    )
                    self.assertAlmostEqual(area, expected, places=6)

    def test_boundary_profile(self):
        # Compare the emitted edge, including the two tangents of the bend.
        for kind in kit.TYPES:
            for lod in range(3):
                points = surface(kind, lod)[:, :, :3].reshape(-1, 3)
                for side in (-1, 1):
                    if kind == "turn":
                        if side == 1:
                            points = points[:, [2, 1, 0]]
                        x = 0
                    else:
                        x = 1.8 * side
                    edge = points[np.isclose(points[:, 0], x)]
                    h = np.interp(edge[:, 2], [0, 3.126, 3.15], [0, 0, -0.008])
                    h[edge[:, 1] < -0.1] = -0.15
                    np.testing.assert_allclose(h, edge[:, 1], atol=1e-8)
                    self.assertAlmostEqual(edge[:, 1].min(), -0.15)
                    self.assertAlmostEqual(edge[:, 2].max(), 3.15)
                    self.assertAlmostEqual(edge[:, 2].min(), 0)

    def test_support_and_drops(self):
        for lod in range(3):
            points = surface("post", lod)[:, :, :3].reshape(-1, 3)
            radius = np.hypot(points[:, 0], points[:, 2] - 2.4)
            self.assertGreaterEqual(radius.min(), 0.29999)
            for kind in ("drive", "ramp"):
                points = surface(kind, lod)[:, :, :3].reshape(-1, 3)
                center = points[
                    np.isclose(points[:, 0], 0) & np.isclose(points[:, 2], 3)
                ]
                self.assertGreater(len(center), 0)
                np.testing.assert_allclose(center[:, 1], -0.14)
