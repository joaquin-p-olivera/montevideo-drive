"""Geometry and delivery contract for the apartment library."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from .apartments import PROFILES, ROOT, Building, generate


class ApartmentTests(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)
            generate(output)
            for name in [f"{key}-{i}.glb" for key in PROFILES for i in range(3)] + [
                "paint.png",
                "surface.png",
                "normal.png",
            ]:
                self.assertTrue(
                    (ROOT / name).read_bytes() == (output / name).read_bytes(), name
                )

    def test_delivery(self):
        for style in PROFILES:
            previous = 17000
            for lod in range(3):
                blob = (ROOT / f"{style}-{lod}.glb").read_bytes()
                self.assertEqual(blob[:4], b"glTF")
                doc = json.loads(blob[20 : 20 + int.from_bytes(blob[12:16], "little")])
                self.assertEqual(len(doc["materials"]), 1)
                self.assertEqual(
                    [t["uri"] for t in doc["images"]],
                    ["paint.png", "surface.png", "normal.png"],
                )
                self.assertEqual(doc["materials"][0]["normalTexture"]["index"], 2)
                (mesh,) = doc["meshes"]
                (part,) = mesh["primitives"]
                count = doc["accessors"][part["indices"]]["count"] // 3
                self.assertLess(count, previous)
                previous = count

    def test_footprints(self):
        for style, (w, d, floors) in PROFILES.items():
            for lod in range(3):
                model = Building(style, lod, w, d, floors)
                data = np.array(model.parts[0])
                self.assertTrue(np.isfinite(data).all())
                self.assertTrue(np.all((data[:, 6:] >= 0) & (data[:, 6:] <= 1)))
                np.testing.assert_allclose(np.linalg.norm(data[:, 3:6], axis=1), 1)
                x, y, z = data[:, :3].T
                self.assertLessEqual(
                    max(abs(x)), w / 2 + (1.25 if style == "terrace" else 0.05)
                )
                self.assertGreaterEqual(z.min(), -d - 0.25)
                self.assertLessEqual(z.max(), 1.45)
                self.assertEqual(y.min(), 0)
                self.assertAlmostEqual(
                    y.max(), 3.4 + 2.92 * (floors - 1) + 4.01, delta=0.03
                )
                self.assertFalse(
                    np.any((abs(x) < 0.8) & (y > 0.06) & (y < 2.2) & (z > -0.8))
                )

    def test_brick_density(self):
        # A 28 cm pier and a 2.8 m wall need the same number of texels per metre.
        model = Building("brick", 2, *PROFILES["brick"])
        for w, h in ((0.28, 2.8), (2.8, 0.28)):
            model.panel("brick", 0, w, 0, h, 0)
            uv = np.array(model.parts[0][-4:])[:, 6:]
            np.testing.assert_allclose(np.ptp(uv, axis=0) / [w, h], 242 / 1024 / 3.1)

    def test_limits(self):
        for style in PROFILES:
            for spec in [(8, 12, 4), (24, 35, 12)]:
                model = Building(style, 0, *spec)
                self.assertLess(len(model.parts[0]), 65536)
            with self.assertRaises(ValueError):
                Building(style, 0, 7, 12, 4)
