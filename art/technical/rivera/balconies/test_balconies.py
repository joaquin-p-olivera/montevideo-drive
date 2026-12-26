"""Verify the shipped GLBs without requiring a browser."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import balconies as kit


class BalconyTest(unittest.TestCase):
    def test_rebuild(self):
        source = kit.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(kit, "ROOT", target),
                patch.object(kit.Module, "output", target),
            ):
                kit.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 39)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_geometry(self):
        for path in kit.ROOT.glob("*.glb"):
            with self.subTest(path=path.name):
                data = path.read_bytes()
                magic, version, length, size = struct.unpack_from("<4sIII", data)
                self.assertEqual((magic, version, length), (b"glTF", 2, len(data)))
                doc = json.loads(data[20 : 20 + size])
                blob = memoryview(data)[28 + size :]

                def values(index, doc=doc, blob=blob):
                    item = doc["accessors"][index]
                    view = doc["bufferViews"][item["bufferView"]]
                    scalar = item["type"] == "SCALAR"
                    dtype = "<u2" if scalar else "<f4"
                    return np.frombuffer(
                        blob,
                        dtype,
                        view["byteLength"] // (2 if scalar else 4),
                        view["byteOffset"],
                    ).reshape(item["count"], -1)

                points = []
                primitives = doc["meshes"][0]["primitives"]
                self.assertEqual(len(primitives), len(doc["materials"]))
                for prim in primitives:
                    indices = values(prim["indices"]).reshape(-1, 3)
                    attrs = prim["attributes"]
                    pos = values(attrs["POSITION"])
                    points.append(pos)
                    self.assertTrue(len(indices) and indices.max() < len(pos))
                    a, b, c = pos[indices].transpose(1, 0, 2)
                    normal = values(attrs["NORMAL"])[indices[:, 0]]
                    self.assertTrue(
                        ((np.cross(b - a, c - a) * normal).sum(axis=1) > 0).all()
                    )
                    uv = values(attrs["TEXCOORD_0"])
                    self.assertTrue(0 <= uv.min() <= uv.max() <= 1)
                if path.stem.rsplit("-", 1)[0] in kit.STYLES:
                    mesh = np.vstack(points)
                    np.testing.assert_allclose(mesh.min(0), [-2.4, -0.18, 0], atol=1e-6)
                    np.testing.assert_allclose(mesh.max(0), [2.4, 1, 1.1], atol=1e-6)
