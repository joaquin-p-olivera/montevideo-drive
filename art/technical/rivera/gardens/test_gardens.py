"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import gardens


def mesh(kind, lod):
    raw = (gardens.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class GardenTest(unittest.TestCase):
    def test_regenerate(self):
        with tempfile.TemporaryDirectory() as directory:
            dest = Path(directory)
            gardens.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 17)
            for f in dest.iterdir():
                self.assertEqual(
                    f.read_bytes(), (gardens.ROOT / f.name).read_bytes(), f.name
                )
        with Image.open(gardens.ROOT / "paint.png") as atlas:
            alpha = np.asarray(atlas.convert("RGBA"))[:, :, 3]
        for key in ("frond", "leaf", "flower", "vine", "spray"):
            x, y, w, h = gardens.Plant.rects[key]
            tile = alpha[y : y + h, x : x + w]
            self.assertLess(tile.min(), 10)
            self.assertGreater(tile.max(), 245)

    def test_lods(self):
        for kind in gardens.TYPES:
            previous = 750
            for lod in range(3):
                mat, p, uv, indices = mesh(kind, lod)
                self.assertEqual(mat["alphaMode"], "MASK")
                self.assertTrue(mat["doubleSided"])
                self.assertEqual(p[:, 1].min(), 0)
                self.assertTrue(np.all((uv > 0) & (uv < 1)))
                self.assertLess(len(indices), previous)
                previous = len(indices)
                a, b, c = p[indices].transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                )

    def test_clearances(self):
        for lod in range(3):
            for kind, x, z, scale in (
                ("fern", 0.56, 0.5, 1),
                ("rosette", 1.06, 0.61, 0.83),
                ("geranium", 1.69, 0.68, 1.06),
            ):
                p = mesh(kind, lod)[1] * scale
                radius = np.linalg.norm(p[:, [0, 2]], axis=1).max()
                dx, dz = (
                    (radius, radius)
                    if kind != "geranium"
                    else np.abs(p[:, [0, 2]]).max(0)
                )
                self.assertGreater(x - dx, -0.45)
                self.assertLess(x + dx, 2.34)
                self.assertGreater(z - dz, 0.08)
                self.assertLess(z + dz, 1.0)
            for kind, x, z, scale in (
                ("fern", 1.54, 0.49, 0.95),
                ("rosette", 2.08, 0.57, 1),
                ("geranium", 1.75, 0.44, 0.88),
                ("ivy", 2.23, 0, 1),
                ("hedge", 2.4, 0.51, 0.94),
            ):
                p = mesh(kind, lod)[1] * scale
                radius = np.linalg.norm(p[:, [0, 2]], axis=1).max()
                dx, dz = (
                    (radius, radius)
                    if kind in ("fern", "rosette")
                    else np.abs(p[:, [0, 2]]).max(0)
                )
                self.assertGreater(x - dx, 1.2)
                self.assertGreater(3 - z - dz, 1.5)
