"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import furniture


def mesh(kind, lod):
    raw = (furniture.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class FurnitureTest(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            furniture.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 20)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(),
                    (furniture.ROOT / path.name).read_bytes(),
                    path.name,
                )
        for name in ("paint", "surface"):
            with Image.open(furniture.ROOT / f"{name}.png") as image:
                self.assertEqual(image.size, (1024, 1024))

    def test_geometry(self):
        for kind in furniture.TYPES:
            previous = 1200
            for lod in range(3):
                material, p, uv, idx = mesh(kind, lod)
                self.assertEqual(material["name"], "Shell")
                self.assertLess(len(idx), previous)
                previous = len(idx)
                self.assertTrue(np.all((uv > 0) & (uv < 1)))
                a, b, c = p[idx].transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                )
                self.assertAlmostEqual(float(p[:, 1].min()), 0)
                if kind == "bench":
                    self.assertAlmostEqual(float(np.ptp(p[:, 2])), 1.7, places=6)
                    self.assertTrue(np.any(np.isclose(p[:, 1], 0.465)))
                    self.assertLess(float(p[p[:, 1] > 0.75, 0].max()), -0.2)

    def test_clearance(self):
        placements = json.loads((furniture.ROOT / "layout.json").read_text())
        for lod in range(3):
            occupied = []
            for kind, x, z, angle in placements:
                _, p, _, _ = mesh(kind, lod)
                theta = np.radians(angle)
                c, s = np.cos(theta), np.sin(theta)
                footprint = p[:, [0, 2]] @ np.array([[c, -s], [s, c]]) + [x, z]
                left, back = footprint.min(0)
                right, front = footprint.max(0)
                self.assertGreater(back, 1.65)
                self.assertLess(front, 2.88)
                for center in [-10.8, 0, 10.8]:
                    for lo, hi in [(-3, -0.6), (1.8, 5.4)]:
                        self.assertTrue(right < center + lo or left > center + hi, kind)
                for lo, hi in occupied:
                    self.assertTrue(right < lo or left > hi, kind)
                occupied.append((left, right))
