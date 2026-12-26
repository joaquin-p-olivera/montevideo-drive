"""Check compatibility, reproducibility and overhangs in local metres."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from art.technical.rivera import generate as fronts

from . import awnings


class AwningsTest(unittest.TestCase):
    def test_regenerate(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder)
            awnings.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 21)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(),
                    (awnings.ROOT / path.name).read_bytes(),
                    path.name,
                )
            with patch.object(fronts.Kit, "output", dest):
                for shop, *_ in fronts.SHOPS:
                    for lod in range(3):
                        fronts.build(shop, lod, 5.4)
                        name = f"{shop}-{lod}.glb"
                        self.assertEqual(
                            (dest / name).read_bytes(),
                            (fronts.ROOT / name).read_bytes(),
                            name,
                        )

    def test_envelopes(self):
        for width in (4.2, 5.4, 6.4):
            for shop, *_ in fronts.SHOPS:
                for component in awnings.PARTS:
                    previous = 1200
                    for lod in range(3):
                        item = awnings.Fitting(shop, lod, width)
                        getattr(item, component)()
                        vertices = np.array(item.parts[0])
                        self.assertFalse(item.parts[1])
                        self.assertTrue(np.all(np.isfinite(vertices)))
                        self.assertLessEqual(abs(vertices[:, 0]).max(), width / 2)
                        self.assertGreaterEqual(vertices[:, 1].min(), 2.40)
                        self.assertLessEqual(vertices[:, 1].max(), 3.60)
                        self.assertGreaterEqual(vertices[:, 2].min(), -1e-6)
                        self.assertLessEqual(vertices[:, 2].max(), 0.87)
                        self.assertTrue(
                            np.all((vertices[:, 6:] >= 0) & (vertices[:, 6:] <= 1))
                        )
                        self.assertLess(len(vertices) // 2, previous)
                        previous = len(vertices) // 2
                        a, b, c, d = (
                            vertices[:, :3].reshape(-1, 4, 3).transpose(1, 0, 2)
                        )
                        for u, v in ((b, c), (c, d)):
                            self.assertTrue(
                                np.all(
                                    np.linalg.norm(np.cross(u - a, v - a), axis=1)
                                    > 1e-8
                                )
                            )
                        if component == "blade":
                            mask = (vertices[:, 7] > 0.3) & (vertices[:, 7] < 0.437)
                            self.assertEqual(set(vertices[mask, 3]), {-1, 1})
                        if width == 5.4:
                            raw = (
                                awnings.ROOT / f"{shop}-{component}-{lod}.glb"
                            ).read_bytes()
                            size = struct.unpack_from("<I", raw, 12)[0]
                            doc = json.loads(raw[20 : 20 + size])
                            self.assertEqual(len(doc["materials"]), 1)
                            prim = doc["meshes"][0]["primitives"][0]
                            self.assertEqual(
                                doc["accessors"][prim["indices"]]["count"], 3 * previous
                            )

    def test_joint_below_fabric(self):
        for shop, *_ in fronts.SHOPS:
            item = awnings.Fitting(shop, 0, 5.4)
            item.canopy()
            vertices = np.asarray(item.parts[0])

            def select(key, vertices=vertices):
                x, y, w, h = awnings.RECTS[key]
                uv = vertices[:, 6:] * 1024
                return vertices[
                    (uv[:, 0] > x)
                    & (uv[:, 0] < x + w)
                    & (uv[:, 1] > y)
                    & (uv[:, 1] < y + h),
                    :3,
                ]

            fabric = select("canvas" if shop == "books" else "wine")
            # Recover the upper profile from the actual mesh, excluding the valance.
            depth = np.unique(fabric[:, 2])
            height = [fabric[fabric[:, 2] == z, 1].max() for z in depth]
            joint = select("rubber")
            self.assertGreater(len(joint), 0)
            for z in np.r_[
                joint[:, 2],
                depth[(depth >= joint[:, 2].min()) & (depth <= joint[:, 2].max())],
            ]:
                self.assertGreater(
                    np.interp(z, depth, height) - joint[:, 1].max(), 0.005
                )
