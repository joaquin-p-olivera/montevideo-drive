"""Validate emitted GLB geometry and the interface with lampHeads."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import lamps


class LampTest(unittest.TestCase):
    def test_regenerate(self):
        source = lamps.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(lamps, "ROOT", target),
                patch.object(lamps.Lamp, "output", target),
            ):
                lamps.main()
            self.assertEqual(len(list(target.iterdir())), 8)
            for file in target.iterdir():
                self.assertEqual(
                    file.read_bytes(), (source / file.name).read_bytes(), file.name
                )

    def test_geometry(self):
        for kind in lamps.TYPES:
            previous = 1500
            for lod in range(3):
                raw = (lamps.ROOT / f"{kind}-{lod}.glb").read_bytes()
                magic, version, length, size = struct.unpack_from("<4sIII", raw)
                self.assertEqual((magic, version, length), (b"glTF", 2, len(raw)))
                doc = json.loads(raw[20 : 20 + size])
                self.assertEqual(
                    doc["nodes"][0]["extras"]["lightAnchor"], [1.8, 8.38, 0]
                )
                self.assertEqual(
                    [m["name"] for m in doc["materials"]], ["Shell", "Optic"]
                )
                self.assertEqual(doc["materials"][1]["emissiveFactor"], [0, 0, 0])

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
                        np.testing.assert_allclose(
                            (pos.max(0) + pos.min(0)) / 2, [1.8, 8.38, 0], atol=0.04
                        )
                    else:
                        self.assertEqual(pos[:, 1].min(), 0)
                        foot = pos[pos[:, 1] < 0.09][:, [0, 2]]
                        self.assertLessEqual(
                            np.linalg.norm(foot, axis=1).max(), 0.19601
                        )
                        # The floor falls along world Z (local X after -90° yaw).
                        for grade in (-0.05, 0.05):
                            cover = 0.196 * abs(grade) - grade * foot[:, 0]
                            self.assertGreaterEqual(cover.min(), -1e-7)
                            self.assertLess(cover.max(), 0.020)
                        reach = np.linalg.norm(
                            pos[pos[:, 1] < 2.2][:, [0, 2]], axis=1
                        ).max()
                        self.assertGreater(2.58 - reach, 1.50)
                        self.assertLess(2.58 + reach, 3)
                self.assertLess(total, previous)
                previous = total
