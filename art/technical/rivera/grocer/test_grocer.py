"""Keep the detailed market opt-in, reproducible and compatible with its bay."""

import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from ..displays.displays import Bay
from ..ktx2.test_ktx2 import split
from .grocer import ROOT, Grocer, generate


class GrocerTests(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            generate(path)
            self.assertEqual(len(list(path.iterdir())), 6)
            for item in path.iterdir():
                self.assertEqual(
                    item.read_bytes(), (ROOT / item.name).read_bytes(), item.name
                )

    def test_layout(self):
        previous = 7600
        for lod in range(3):
            model = Grocer(lod)
            old = Bay("market", lod)
            np.testing.assert_allclose(
                np.array(model.parts[1])[:, :3], np.array(old.parts[1])[:, :3]
            )
            doc, _ = split((ROOT / f"market-{lod}.glb").read_bytes())
            self.assertEqual(len(doc["materials"]), 2)
            self.assertEqual(doc["materials"][0]["normalTexture"]["index"], 2)
            parts = doc["meshes"][0]["primitives"]
            self.assertEqual(len(parts), 2)
            count = sum(doc["accessors"][p["indices"]]["count"] // 3 for p in parts)
            self.assertLess(count, previous)
            previous = count
            a = np.asarray(model.parts[0])
            self.assertTrue(np.isfinite(a).all())
            self.assertTrue(np.all((a[:, 6:] > 0) & (a[:, 6:] < 1)))
            quads = a[:, :3].reshape(-1, 4, 3)
            lo, hi = quads.min(1), quads.max(1)
            self.assertFalse(
                (
                    (hi[:, 0] > -2.37)
                    & (lo[:, 0] < -1.37)
                    & (hi[:, 1] > 0.06)
                    & (lo[:, 1] < 2.18)
                    & (lo[:, 2] < -0.705)
                    & (hi[:, 2] > -2.1)
                ).any()
            )

    def test_maps(self):
        for name, size in (("paint", 2048), ("normal", 1024), ("surface", 512)):
            with Image.open(ROOT / (name + ".png")) as tex:
                self.assertEqual(tex.size, (size, size))
                if name == "surface":
                    self.assertGreater(len(np.unique(np.asarray(tex)[:, :, 1])), 64)
                if name == "normal":
                    normals = np.asarray(tex, dtype=float) / 127.5 - 1
                    self.assertLess(
                        np.max(abs(np.linalg.norm(normals, axis=2) - 1)), 0.02
                    )
