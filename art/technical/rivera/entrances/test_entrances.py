"""Check portal fit and the reproducibility of the published assets."""

import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from . import entrances


class PortalTest(unittest.TestCase):
    def test_rebuild(self):
        source = entrances.ROOT
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            with (
                patch.object(entrances, "ROOT", target),
                patch.object(entrances.Portal, "output", target),
            ):
                entrances.main()
            self.assertEqual(len(list(target.glob("*.glb"))), 9)
            self.assertEqual(len(list(target.glob("*.png"))), 3)
            for path in target.iterdir():
                self.assertEqual(
                    path.read_bytes(), (source / path.name).read_bytes(), path.name
                )

    def test_fit(self):
        for style in entrances.STYLES:
            previous = 1500
            for lod in range(3):
                name = f"{style}-{lod}.glb"
                with self.subTest(name=name):
                    data = (entrances.ROOT / name).read_bytes()
                    magic, version, length, size = struct.unpack_from("<4sIII", data)
                    self.assertEqual((magic, version, length), (b"glTF", 2, len(data)))
                    doc = json.loads(data[20 : 20 + size])
                    primitives = doc["meshes"][0]["primitives"]
                    self.assertEqual([p["material"] for p in primitives], [0, 1])
                    self.assertEqual(doc["materials"][1]["alphaMode"], "BLEND")
                    count = (
                        sum(doc["accessors"][p["indices"]]["count"] for p in primitives)
                        // 3
                    )
                    self.assertLess(count, previous)
                    previous = count
                    positions = []
                    for prim in primitives:
                        pos = doc["accessors"][prim["attributes"]["POSITION"]]
                        offset = (
                            28
                            + size
                            + doc["bufferViews"][pos["bufferView"]]["byteOffset"]
                        )
                        positions.append(
                            np.frombuffer(
                                data, "<f4", 3 * pos["count"], offset
                            ).reshape(-1, 3)
                        )
                    shell, glass = positions
                    np.testing.assert_allclose(
                        shell.min(0), [-1.2, 0, -1.64], atol=1e-6
                    )
                    np.testing.assert_allclose(
                        shell.max(0), [1.2, 3.6, 0.088], atol=1e-6
                    )
                    np.testing.assert_allclose(glass[:, 2], -0.865)
                    # Keep the low threshold and all nosings off the sidewalk.
                    self.assertTrue((shell[shell[:, 1] < 0.39, 2] <= 0).all())
