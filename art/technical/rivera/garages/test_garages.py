"""Check the published GLBs, including the straight approach to the open bay."""

import json
import math
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import garages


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


class GarageTest(unittest.TestCase):
    def test_rebuild(self):
        source = garages.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(garages, "ROOT", target),
                patch.object(garages.Garage, "output", target),
            ):
                garages.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 12)
            self.assertEqual(len(list(target.glob("*.png"))), 3)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_envelope(self):
        for style in garages.STYLES:
            previous = math.inf
            for lod in range(3):
                name = f"{style}-{lod}.glb"
                with self.subTest(name=name):
                    mesh = triangles(garages.ROOT / name)
                    self.assertLess(len(mesh), previous)
                    previous = len(mesh)
                    a, b, c = mesh.transpose(1, 0, 2)
                    self.assertTrue(
                        (np.linalg.norm(np.cross(b - a, c - a), axis=1) > 0).all()
                    )
                    rear = -5.85 if style in ("open", "gate") else -0.65
                    np.testing.assert_allclose(
                        mesh.min((0, 1)), [-1.8, -0.035, rear], atol=1e-6
                    )
                    np.testing.assert_allclose(mesh.max((0, 1))[:2], [1.8, 3.6])
                    self.assertLessEqual(mesh[:, :, 2].max(), 0.131)
                    # Below the plinth, no geometry crosses onto the sidewalk.
                    low = mesh.reshape(-1, 3)
                    self.assertTrue((low[low[:, 1] < 0.38, 2] <= 0).all())

    def test_static_clearance(self):
        # GE footprint (M-209) with mirrors and the taller taxi sign (M-208).
        # Sweep the centred envelope up to 41 cm behind the facade.
        length, width, height = 4.59, 1.78, 1.64
        nose = -(length + 0.41)
        half = width / 2
        for lod in range(3):
            garage = triangles(garages.ROOT / f"open-{lod}.glb")
            lo, hi = garage.min(axis=1), garage.max(axis=1)
            overlap = (hi > [-half, 0.001, nose]) & (lo < [half, height, 0])
            self.assertFalse(overlap.all(axis=1).any())
            sides = (
                (hi[:, 1] > 0.001)
                & (lo[:, 1] < height)
                & (hi[:, 2] > nose)
                & (lo[:, 2] < 0)
            )
            self.assertAlmostEqual(
                np.abs(garage[sides, :, 0]).min(), 1.295 if lod == 2 else 1.23, places=5
            )
            guides = sides & (lo[:, 2] > -0.65)
            self.assertAlmostEqual(np.abs(garage[guides, :, 0]).min(), 1.295, places=5)
            drive = triangles(
                garages.ROOT.parent / "sidewalks" / f"drive-{lod}.glb"
            ).reshape(-1, 3)
            center = drive[np.isclose(drive[:, 2], 3) & np.isclose(drive[:, 1], -0.14)]
            np.testing.assert_allclose(
                [center[:, 0].min(), center[:, 0].max()], [-1.2, 1.2]
            )
