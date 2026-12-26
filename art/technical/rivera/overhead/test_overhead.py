"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import overhead


def mesh(kind, lod):
    raw = (overhead.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class NetworkTest(unittest.TestCase):
    def test_regeneration(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            overhead.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 23)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(),
                    (overhead.ROOT / path.name).read_bytes(),
                    path.name,
                )
        for name in ("paint", "surface"):
            with Image.open(overhead.ROOT / f"{name}.png") as image:
                self.assertEqual(image.size, (1024, 1024))

    def test_geometry(self):
        for kind in overhead.TYPES:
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
                if kind in ("timber", "concrete", "service"):
                    self.assertAlmostEqual(float(p[:, 1].min()), 0)
                    foot = p[p[:, 1] < 2.2]
                    self.assertLessEqual(float(abs(foot[:, 2]).max()), 0.22)
                elif kind in ("phone", "transformer"):
                    self.assertGreater(float(p[:, 1].min()), 5)

    def test_splices_and_clearance(self):
        for lod in range(3):
            for kind, axis, length in (("span", 0, 10.8), ("crossing", 2, 14.4)):
                p = mesh(kind, lod)[1].astype(float)
                ends = []
                for sign in (-1, 1):
                    ring = p[np.isclose(p[:, axis], sign * length / 2)]
                    end = np.unique(np.delete(ring, axis, axis=1), axis=0)
                    ends.append(end)
                    for y, z in (
                        [(6.46, 0.19)]
                        if axis == 2
                        else [(y, z) for y, z, _, _ in overhead.LINES]
                    ):
                        center = np.array([z, y] if axis == 2 else [y, z])
                        selected = end[np.linalg.norm(end - center, axis=1) < 0.05]
                        self.assertEqual(len(selected), (6, 4, 3)[lod])
                        np.testing.assert_allclose(selected.mean(0), center, atol=1e-6)
                np.testing.assert_allclose(*ends, atol=1e-6)
                if axis == 2:
                    self.assertGreater(p[:, 1].min() + 0.15, 6.17)
                else:
                    self.assertGreater(p[:, 1].min(), 6.28)

    def test_custom_lengths(self):
        for kind, axis in (("span", 0), ("crossing", 2)):
            for n in (6, 19, 24):
                for lod in range(3):
                    p = np.asarray(overhead.Network(kind, lod, n, n).parts[0])
                    self.assertAlmostEqual(float(np.ptp(p[:, axis])), n)
                    self.assertGreater(p[:, 1].min(), 5.75)
