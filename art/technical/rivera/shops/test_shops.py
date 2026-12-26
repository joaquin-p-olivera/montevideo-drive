"""The detailed alternatives must fit the old bays and share a single PBR set."""

import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from ..displays.displays import Bay
from ..ktx2.test_ktx2 import split
from .materials import RECTS, SIGNS
from .shops import ROOT, Shop, generate


class ShopTests(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate(out)
            self.assertEqual(len(list(out.iterdir())), 15)
            for path in out.iterdir():
                self.assertEqual(
                    path.read_bytes(), (ROOT / path.name).read_bytes(), path.name
                )

    def test_tiles(self):
        mask = np.zeros((1024, 1024), dtype=bool)
        for key, (x, y, w, h) in RECTS.items():
            tile = mask[y : y + h, x : x + w]
            self.assertEqual(tile.shape, (h, w))
            self.assertFalse(tile.any(), key)
            tile[:] = True
        for key, size in (("paint", 2048), ("normal", 1024), ("surface", 512)):
            with Image.open(ROOT / f"{key}.png") as im:
                self.assertEqual(im.size, (size, size))
                if key == "surface":
                    self.assertGreater(len(np.unique(np.asarray(im)[:, :, 1])), 64)

    def test_bays(self):
        for name in SIGNS:
            last = 7200
            for lod in range(3):
                with self.subTest(name=name, lod=lod):
                    bay = Shop(name, lod)
                    old = Bay(name, lod)
                    np.testing.assert_allclose(
                        np.asarray(bay.parts[1])[:, :3], np.asarray(old.parts[1])[:, :3]
                    )
                    doc, _ = split((ROOT / f"{name}-{lod}.glb").read_bytes())
                    self.assertEqual(
                        [i["uri"] for i in doc["images"]],
                        ["paint.png", "surface.png", "normal.png"],
                    )
                    self.assertEqual(doc["materials"][0]["normalTexture"]["index"], 2)
                    parts = doc["meshes"][0]["primitives"]
                    self.assertEqual(len(parts), 2)
                    count = sum(
                        doc["accessors"][part["indices"]]["count"] // 3
                        for part in parts
                    )
                    self.assertLess(count, last)
                    last = count
                    a = np.asarray(bay.parts[0])
                    self.assertTrue(np.isfinite(a).all())
                    self.assertTrue(np.all((a[:, 6:] > 0) & (a[:, 6:] < 1)))
                    quads = a[:, :3].reshape(-1, 4, 3).copy()
                    if bay.right:
                        quads[:, :, 0] *= -1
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
