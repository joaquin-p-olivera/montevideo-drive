"""Validate emitted GLB geometry and the interface with busstops.js."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import stops


class StopTest(unittest.TestCase):
    def test_regenerate(self):
        source = stops.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(stops, "ROOT", target),
                patch.object(stops.Stop, "output", target),
            ):
                stops.main()
            self.assertEqual(len(list(target.iterdir())), 11)
            for file in target.iterdir():
                self.assertEqual(
                    file.read_bytes(), (source / file.name).read_bytes(), file.name
                )

    def test_geometry(self):
        for kind in stops.TYPES:
            previous = 1800
            for lod in range(3):
                raw = (stops.ROOT / f"{kind}-{lod}.glb").read_bytes()
                magic, version, length, size = struct.unpack_from("<4sIII", raw)
                self.assertEqual((magic, version, length), (b"glTF", 2, len(raw)))
                doc = json.loads(raw[20 : 20 + size])
                names = ["Shell", "Pane"] if kind == "metal" else ["Shell"]
                self.assertEqual([m["name"] for m in doc["materials"]], names)
                if kind == "metal":
                    self.assertEqual(doc["materials"][1]["alphaMode"], "BLEND")

                def array(index, dtype, width, doc=doc, raw=raw, size=size):
                    acc = doc["accessors"][index]
                    offset = (
                        28 + size + doc["bufferViews"][acc["bufferView"]]["byteOffset"]
                    )
                    return np.frombuffer(
                        raw, dtype, acc["count"] * width, offset
                    ).reshape(-1, width)

                total = 0
                for part in doc["meshes"][0]["primitives"]:
                    pos = array(part["attributes"]["POSITION"], "<f4", 3)
                    uv = array(part["attributes"]["TEXCOORD_0"], "<f4", 2)
                    self.assertTrue(np.all((uv >= 0) & (uv <= 1)))
                    indices = array(part["indices"], "<u2", 1).reshape(-1, 3)
                    total += len(indices)
                    a, b, c = pos[indices].transpose(1, 0, 2)
                    self.assertTrue(
                        np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10)
                    )
                    if part["material"] == 1:
                        self.assertEqual(len(indices), 4)
                        continue
                    self.assertEqual(pos[:, 1].min(), 0)
                    center = 4.35 if kind == "pole" else 2.55
                    self.assertGreater(center + pos[:, 0].min(), 1.5)
                    self.assertLess(center + pos[:, 0].max(), 5)
                    # Reserve a central approach from the bench to the curb.
                    if kind != "pole":
                        triangles = pos[indices]
                        lo, hi = triangles.min(1), triangles.max(1)

                        # Test triangle boxes, including slats spanning the entire strip.
                        def clear(low, high, lo=lo, hi=hi):
                            return not np.any(np.all((hi > low) & (lo < high), axis=1))

                        self.assertTrue(clear([0, 0, -0.45], [2.45, 2.10, 1.05]))
                        self.assertTrue(clear([-0.13, 0, -1.52], [0.87, 2, -0.52]))
                        self.assertTrue(np.any(abs(pos[:, 1] - 0.487) < 0.001))
                    # Both blue plates have to face along the curb.
                    mask = (uv[:, 0] < 0.25) & (uv[:, 1] > 0.75)
                    self.assertEqual(mask.sum(), 8)
                    normals = array(part["attributes"]["NORMAL"], "<f4", 3)
                    self.assertEqual(set(normals[mask, 2]), {-1, 1})
                    x, z = {"pole": (0, 0), "timber": (1, 2.1), "metal": (1, -2.3)}[
                        kind
                    ]
                    np.testing.assert_allclose(
                        pos[mask].mean(0), [x, 2.45, z], atol=1e-5
                    )
                self.assertLess(total, previous)
                previous = total
