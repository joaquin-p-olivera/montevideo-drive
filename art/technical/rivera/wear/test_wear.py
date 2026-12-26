"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import wear


def mesh(kind, lod):
    raw = (wear.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class WearTest(unittest.TestCase):
    def test_regeneration(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            wear.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 27)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(), (wear.ROOT / path.name).read_bytes(), path.name
                )
        for kind in wear.TYPES:
            self.assertFalse(
                np.array_equal(wear.make(kind, 440)[0], wear.make(kind, 441)[0])
            )

    def test_atlas(self):
        with Image.open(wear.ROOT / "masks.png") as image:
            masks = np.asarray(image)
        self.assertEqual(masks.shape, (1024, 1024, 3))
        for kind, (x, y, w, h) in wear.Insert.rects.items():
            tile = masks[y : y + h, x : x + w]
            self.assertEqual(bool(tile.any()), kind not in ("wall", "paving"))
            np.testing.assert_array_equal(tile[0], tile[7])
            np.testing.assert_array_equal(tile[:, -1], tile[:, -8])
            if kind in ("slab", "fissure"):
                self.assertGreater(tile[:, :, 1].max(), 180)

    def test_edges_and_relief(self):
        for kind in wear.TYPES:
            ground = kind in wear.PAVING
            height = 1 if ground else 2
            vertical = 2 if ground else 1
            size = 1.2 if ground else 1.03
            x, y, w, h = wear.Insert.rects[kind]
            for lod in range(3):
                material, p, uv, idx = mesh(kind, lod)
                self.assertEqual(material["name"], "Shell")
                self.assertTrue(np.all(uv * 1024 >= [x + 7, y + 7]))
                self.assertTrue(np.all(uv * 1024 <= [x + w - 7, y + h - 7]))
                self.assertAlmostEqual(float(np.ptp(p[:, 0])), 2.4, places=6)
                self.assertAlmostEqual(float(np.ptp(p[:, vertical])), size, places=6)
                border = (
                    (abs(p[:, 0]) > 1.1999)
                    | (p[:, vertical] < 0.0001)
                    | (p[:, vertical] > size - 0.0001)
                )
                self.assertTrue(np.all(p[border, height] == 0))
                self.assertGreaterEqual(float(p[:, height].min()), -0.021)
                self.assertLessEqual(float(p[:, height].max()), 0)
                a, b, c = p[idx].transpose(1, 0, 2)
                self.assertTrue(np.all(np.cross(b - a, c - a)[:, height] > 0))
                flat = kind in ("wall", "paving", "rust") or lod == 2
                self.assertEqual(len(idx), 2 if flat else (576, 64)[lod])
                self.assertEqual(bool(p[:, height].min() == 0), flat)
