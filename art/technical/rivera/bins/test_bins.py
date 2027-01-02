"""Check exported bins, their ground contact and curb clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import bins


def triangles(path):
    raw = path.read_bytes()
    magic, version, length, size = struct.unpack_from("<4sIII", raw)
    if (magic, version, length) != (b"glTF", 2, len(raw)):
        raise ValueError(path)
    doc = json.loads(raw[20 : 20 + size])
    [prim] = doc["meshes"][0]["primitives"]
    [material] = doc["materials"]
    if material.get("alphaMode", "OPAQUE") != "OPAQUE":
        raise ValueError(path)

    def accessor(index, dtype, width):
        info = doc["accessors"][index]
        offset = 28 + size + doc["bufferViews"][info["bufferView"]]["byteOffset"]
        return np.frombuffer(raw, dtype, info["count"] * width, offset).reshape(
            -1, width
        )

    vertices = accessor(prim["attributes"]["POSITION"], "<f4", 3)
    indices = accessor(prim["indices"], "<u2", 1).reshape(-1, 3)
    return vertices[indices]


class FixtureTest(unittest.TestCase):
    def test_rebuild(self):
        source = bins.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(bins, "ROOT", target),
                patch.object(bins.Fixture, "output", target),
            ):
                bins.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 15)
            self.assertEqual(len(list(target.glob("*.png"))), 2)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_geometry(self):
        for kind in bins.TYPES:
            previous = 2000
            for lod in range(3):
                tri = triangles(bins.ROOT / f"{kind}-{lod}.glb")
                self.assertLess(len(tri), previous)
                previous = len(tri)
                a, b, c = tri.transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-9)
                )
                lo, hi = tri.min(axis=(0, 1)), tri.max(axis=(0, 1))
                self.assertAlmostEqual(lo[1], 0)
                if kind in ("clean", "steel", "marked"):
                    self.assertLessEqual(max(-lo[0], hi[0]), 0.941)
                    self.assertAlmostEqual(hi[1], 1.4755, delta=0.008)
                    self.assertGreaterEqual(3.95 + lo[2], 3.309)
                    self.assertLess(3.95 + hi[2], 4.591)
                    for x in (-1, 1):
                        for z in (-1, 1):
                            self.assertTrue(
                                np.any(
                                    (a[:, 0] * x > 0.6)
                                    & (a[:, 2] * z > 0.3)
                                    & (a[:, 1] < 1e-6)
                                )
                            )
                else:
                    self.assertAlmostEqual(hi[1], 0.925)
                    self.assertGreater(2.4 - hi[2], 1.28 + 0.75)
                    self.assertLess(2.4 - lo[2], 3)
                    self.assertLess(1.27 + hi[0], 1.8)

    def test_steel_atlas_and_budget(self):
        for lod, limit in enumerate((1580, 884, 204)):
            mesh = bins.Fixture(lod)
            mesh.build("steel")
            faces = np.array(mesh.parts[0]).reshape(-1, 4, 8)
            self.assertLessEqual(2 * len(faces), limit)
            uv = faces[:, :, -2:] * 1024
            # Every face stays inside one atlas cell with the original gutter.
            self.assertTrue(((uv >= 7) & (uv <= 1017)).all())
            self.assertTrue((np.ptp(uv // 256, axis=1) == 0).all())
            if lod == 2:
                continue
            shell = bins.Fixture(lod)
            shell.folded_shell()
            panels = np.array(shell.parts[0]).reshape(-1, 4, 8)
            zinc = panels[:, :, -2:] * 1024
            self.assertTrue(((zinc >= 7) & (zinc <= 249)).all())
            nx, nz = np.abs(panels[:, 0, 3]), np.abs(panels[:, 0, 5])
            corners = zinc[np.isclose(nx, nz)]
            self.assertEqual(len(corners), 4)
            for corner in corners:
                np.testing.assert_array_equal(
                    corner, [[7, 249], [249, 249], [249, 7], [7, 7]]
                )
