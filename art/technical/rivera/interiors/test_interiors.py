"""Check published meshes, regenerated content and the example clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from . import interiors


def mesh(kind, lod):
    raw = (interiors.ROOT / f"{kind}-{lod}.glb").read_bytes()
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


class InteriorTest(unittest.TestCase):
    def test_regenerate(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            interiors.generate(dest)
            self.assertEqual(len(list(dest.iterdir())), 14)
            for path in dest.iterdir():
                self.assertEqual(
                    path.read_bytes(),
                    (interiors.ROOT / path.name).read_bytes(),
                    path.name,
                )
        for name in ("paint", "surface"):
            with Image.open(interiors.ROOT / f"{name}.png") as image:
                self.assertEqual(image.size, (1024, 1024))

    def test_default_storefront(self):
        from unittest.mock import patch

        from art.technical.rivera import generate as front

        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(front.Kit, "output", Path(tmp)),
        ):
            for shop, _, _ in front.SHOPS:
                for lod in range(3):
                    front.build(shop, lod, 5.4)
                    name = f"{shop}-{lod}.glb"
                    self.assertEqual(
                        (Path(tmp) / name).read_bytes(),
                        (front.ROOT / name).read_bytes(),
                        name,
                    )
                    if shop == "coffee":
                        open_shell = front.build_shell(shop, lod, 5.4, furnished=False)
                        self.assertTrue(open_shell.parts[1])
                        self.assertFalse(
                            any(abs(p[2] + 0.98) < 1e-6 for p in open_shell.parts[0])
                        )

    def test_clearances(self):
        for shop in interiors.SHOPS:
            previous = 5000
            for lod in range(3):
                mat, p, uv, idx = mesh(shop, lod)
                self.assertEqual(mat["name"], "Shell")
                self.assertLess(len(idx), previous)
                previous = len(idx)
                a, b, c = p[idx].transpose(1, 0, 2)
                self.assertTrue(
                    np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                )
                self.assertTrue(np.all((uv > 0) & (uv < 1)))
                self.assertTrue(np.all(p >= [-2.55, -0.00001, -3.39]))
                self.assertTrue(np.all(p <= [2.55, 2.81, -0.29]))
                # Reserve the recessed entrance up to the rear shelving.
                low = p[idx].min(1)
                high = p[idx].max(1)
                overlap = (
                    (high[:, 0] > -2.40)
                    & (low[:, 0] < -1.31)
                    & (high[:, 1] > 0.031)
                    & (low[:, 1] < 2.18)
                    & (high[:, 2] > -2.1)
                )
                self.assertFalse(overlap.any(), shop)

    def test_cafe_chair_contact_and_budget(self):
        for lod, budget in enumerate((72, 72, 56)):
            _, positions, _, indices = mesh("cafe", lod)
            for x in (-0.929, 0.241, 0.969, 2.139):
                local = positions[indices] - [x, 0.03, -1.35]
                chair = local[
                    (np.abs(local[:, :, [0, 2]]) < 0.201).all((1, 2))
                    & (local[:, :, 1] < 0.91).all(1)
                ]
                self.assertEqual(len(chair), budget)
                v = np.unique(chair.reshape(-1, 3), axis=0)
                self.assertEqual(np.count_nonzero(np.isclose(v[:, 1], 0)), 16)
                self.assertAlmostEqual(v[:, 1].min(), 0)
                self.assertAlmostEqual(v[:, 1].max(), 0.907)
                # Two uninterrupted posts behind the open grip. Check their
                # four edges at the bottom of the crest and at the buried tip.
                ends = v[np.isclose(v[:, 1], 0.855)]
                feet = v[np.isclose(v[:, 1], 0) & (v[:, 2] < 0)]
                self.assertEqual(len(ends), 8)
                self.assertEqual(len(feet), 8)
                for t in (0.64 / 0.855, 1):
                    points = feet + t * (ends - feet)
                    centre = np.full(8, -0.148)
                    if lod < 2:
                        centre -= 0.029 * (1 - np.abs(points[:, 0]) / 0.1835)
                    self.assertTrue((np.abs(points[:, 2] - centre) < 0.022).all())
