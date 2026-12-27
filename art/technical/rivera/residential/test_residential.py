"""Protect base footprints and the shared single-draw atlas."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from .residential import PROFILES, ROOT, STYLES, Building, Residential, generate


class ResidentialTests(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)
            generate(output)
            for name in ["paint.png", "surface.png", "normal.png"] + [
                f"{s}-{i}.glb" for s in STYLES for i in range(3)
            ]:
                self.assertTrue(
                    (output / name).read_bytes() == (ROOT / name).read_bytes(), name
                )

    def test_profiles(self):
        for style in STYLES:
            limit = 5000 if style == "plaster" else 18000
            for lod in range(3):
                args = (style, lod, *PROFILES[style])
                new = np.array(Residential(*args).parts[0])
                base = np.array(Building(*args).parts[0])
                self.assertTrue(np.isfinite(new).all())
                self.assertTrue(((new[:, 6:] >= 0) & (new[:, 6:] <= 1)).all())
                for f in (np.min, np.max):
                    np.testing.assert_allclose(
                        f(new[:, :3], axis=0), f(base[:, :3], axis=0), atol=0.061
                    )
                blob = (ROOT / f"{style}-{lod}.glb").read_bytes()
                doc = json.loads(blob[20 : 20 + int.from_bytes(blob[12:16], "little")])
                self.assertEqual(
                    [t["uri"] for t in doc["images"]],
                    ["paint.png", "surface.png", "normal.png"],
                )
                self.assertEqual(len(doc["materials"]), 1)
                (mesh,) = doc["meshes"]
                (part,) = mesh["primitives"]
                triangles = doc["accessors"][part["indices"]]["count"] // 3
                self.assertLess(triangles, limit)
                limit = triangles
