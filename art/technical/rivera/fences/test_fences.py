"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import fences


def mesh(kind, lod):
    raw = (fences.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class FenceTest(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            fences.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 27)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(), (fences.ROOT / path.name).read_bytes(), path.name
                )
        with Image.open(fences.ROOT / "paint.png") as atlas:
            a = np.asarray(atlas.convert("RGBA"))[:, :, 3]
            for key in ("wire", "bars"):
                x, y, w, h = fences.RECTS[key]
                ratio = (a[y : y + h, x : x + w] > 128).mean()
                self.assertTrue(0.18 < ratio < 0.36)

    def test_geometry(self):
        for kind in fences.TYPES:
            prev = 1200
            for lod in range(3):
                material, p, uv, indices = mesh(kind, lod)
                self.assertLess(len(indices), prev)
                prev = len(indices)
                self.assertTrue(np.all((uv > 0) & (uv < 1)))
                if kind == "wire" or (
                    kind in ("wicket", "render", "brick") and lod == 2
                ):
                    self.assertEqual(material["alphaMode"], "MASK")
                    self.assertTrue(material["doubleSided"])
                a, b, c = p[indices].transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                )

    def test_frontage(self):
        for lod in range(3):
            for i, kind in enumerate(("render", "brick", "wire")):
                right = -5.4
                for part, x in (
                    ("post", -5.25),
                    (kind, -3.9),
                    ("post", -2.55),
                    ("wicket", -1.8),
                    (f"mail{i + 1}", -1.05),
                    (kind, 0.3),
                    ("post", 1.65),
                ):
                    _, p, _, _ = mesh(part, lod)
                    left = x + float(p[:, 0].min())
                    self.assertGreaterEqual(left, right - 1e-6)
                    self.assertLessEqual(left - right, 0.014)
                    right = x + float(p[:, 0].max())
                    self.assertLess(float(p[:, 2].max()) - 0.24, 0)
                    self.assertAlmostEqual(
                        float(p[:, 1].min()), 0.055 if part == "wicket" else 0
                    )
                    if part == "wicket":
                        self.assertGreaterEqual(left, -2.400001)
                        self.assertLessEqual(right, -1.199999)
                self.assertAlmostEqual(right, 1.8)
                self.assertAlmostEqual(5.4 - right, 3.6)
