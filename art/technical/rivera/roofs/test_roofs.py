"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import roofs


def mesh(kind, lod):
    raw = (roofs.ROOT / f"{kind}-{lod}.glb").read_bytes()
    magic, version, length, size = struct.unpack_from("<4sIII", raw)
    if (magic, version, length) != (b"glTF", 2, len(raw)):
        raise ValueError(kind)
    doc = json.loads(raw[20 : 20 + size])
    [material] = doc["materials"]
    [prim] = doc["meshes"][0]["primitives"]

    def array(index, dtype, width):
        acc = doc["accessors"][index]
        offset = 28 + size + doc["bufferViews"][acc["bufferView"]]["byteOffset"]
        return np.frombuffer(raw, dtype, acc["count"] * width, offset).reshape(
            -1, width
        )

    attrs = prim["attributes"]
    return (
        material,
        array(attrs["POSITION"], "<f4", 3),
        array(attrs["TEXCOORD_0"], "<f4", 2),
        array(prim["indices"], "<u2", 1).reshape(-1, 3),
    )


class RoofTest(unittest.TestCase):
    def test_regenerate(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            roofs.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 29)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(), (roofs.ROOT / path.name).read_bytes(), path.name
                )
        for name in ("paint", "surface"):
            with Image.open(roofs.ROOT / f"{name}.png") as image:
                self.assertEqual(image.size, (1024, 1024))

    def test_geometry(self):
        for kind in roofs.TYPES:
            previous = 1000
            for lod in range(3):
                material, p, uv, indices = mesh(kind, lod)
                self.assertEqual(material["name"], "Shell")
                self.assertLess(len(indices), previous)
                previous = len(indices)
                self.assertTrue(np.all((uv > 0) & (uv < 1)))
                a, b, c = p[indices].transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                )
                self.assertAlmostEqual(float(p[:, 1].min()), 0, msg=kind)
                if kind == "parapet":
                    self.assertAlmostEqual(float(np.ptp(p[:, 0])), 1.8)
                    self.assertAlmostEqual(float(p[:, 1].max()), 0.56)

    def test_layout(self):
        layouts = json.loads((roofs.ROOT / "layout.json").read_text())
        for lod in range(3):
            for items in layouts:
                occupied = []
                for kind, x, z in items:
                    _, p, _, _ = mesh(kind, lod)
                    plan = p[:, [0, 2]] + [x, z]
                    low, high = plan.min(0), plan.max(0)
                    if kind == "access":
                        high[1] += 1
                    self.assertTrue(np.all(low > [-5.2, -10.8]), kind)
                    self.assertTrue(np.all(high < [5.2, -3.6]), kind)
                    for other, a, b in occupied:
                        self.assertTrue(np.any((low >= b) | (high <= a)), (kind, other))
                    occupied.append((kind, low, high))
