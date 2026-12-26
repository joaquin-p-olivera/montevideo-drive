"""Regression checks on shipped geometry, including joints and mounting clearances."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import utilities as kit


def mesh(kind, lod):
    data = (kit.ROOT / f"{kind}-{lod}.glb").read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + size])
    [primitive] = doc["meshes"][0]["primitives"]
    [material] = doc["materials"]
    if material.get("alphaMode", "OPAQUE") != "OPAQUE":
        raise ValueError(kind)

    def read(index, fmt, n):
        entry = doc["accessors"][index]
        offset = 28 + size + doc["bufferViews"][entry["bufferView"]]["byteOffset"]
        return np.frombuffer(data, fmt, entry["count"] * n, offset).reshape(-1, n)

    vertices = read(primitive["attributes"]["POSITION"], "<f4", 3)
    indices = read(primitive["indices"], "<u2", 1).reshape(-1, 3)
    return vertices[indices]


class UtilityTest(unittest.TestCase):
    def test_rebuild(self):
        source = kit.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(kit, "ROOT", target),
                patch.object(kit.Utility, "output", target),
            ):
                kit.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 21)
            self.assertEqual(len(list(target.glob("*.png"))), 2)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_geometry(self):
        for kind in kit.TYPES:
            previous = 2000
            for lod in range(3):
                with self.subTest(kind=kind, lod=lod):
                    triangles = mesh(kind, lod)
                    self.assertLess(len(triangles), previous)
                    previous = len(triangles)
                    a, b, c = triangles.transpose(1, 0, 2)
                    self.assertTrue(
                        (np.linalg.norm(np.cross(b - a, c - a), axis=1) > 0).all()
                    )
                    self.assertAlmostEqual(triangles[:, :, 2].min(), 0, places=6)
                    self.assertLess(triangles[:, :, 2].max(), 0.42)

    def test_bay_clearance(self):
        for lod in range(3):
            # Aluminium sill extends 786 mm either side of the window centre.
            unit = mesh("split", lod)
            self.assertGreater(0.96 + unit[:, :, 0].min(), -0.28 + 0.786)
            self.assertLess(0.96 + unit[:, :, 0].max(), 1.8)
            np.testing.assert_allclose(unit, mesh("aged", lod))
            pipe = mesh("foot", lod)
            self.assertLess(-1.59 + pipe[:, :, 0].max(), -1.35)
            # Conservative triangle bounds against the 130 mm projecting cornice.
            lo, hi = pipe.min(axis=1), pipe.max(axis=1)
            self.assertFalse(
                ((hi[:, 1] > 2.535) & (lo[:, 1] < 2.65) & (lo[:, 2] < 0.13)).any()
            )
            span = mesh("span", lod)
            self.assertGreater(3.48 + span[:, :, 1].min(), 3.30)
            # Only cable triangles crossing the pipe in X. End anchors touch the wall.
            crosses = (span[:, :, 0].min(axis=1) < -1.52) & (
                span[:, :, 0].max(axis=1) > -1.66
            )
            self.assertGreater(
                span[crosses, :, 2].min(), pipe[pipe[:, :, 1] > 3.3][:, 2].max()
            )

    def test_connections(self):
        for lod in range(3):
            for low, high, height in (
                ("foot", "pipe", 3.6),
                ("pipe", "pipe", 3),
                ("pipe", "head", 3),
            ):
                a = mesh(low, lod).reshape(-1, 3)
                b = mesh(high, lod).reshape(-1, 3)
                top = a[np.isclose(a[:, 1], height)][:, [0, 2]]
                bottom = b[np.isclose(b[:, 1], 0)][:, [0, 2]]
                self.assertGreater(len(bottom), 0)
                for point in bottom:
                    self.assertLess(np.linalg.norm(top - point, axis=1).min(), 1e-6)
            span = mesh("span", lod).reshape(-1, 3)
            ends = [
                np.unique(span[np.isclose(span[:, 0], x), 1:], axis=0)
                for x in (-1.8, 1.8)
            ]
            self.assertGreaterEqual(len(ends[0]), 4)
            np.testing.assert_allclose(*ends)
