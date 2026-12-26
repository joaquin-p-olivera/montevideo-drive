"""Check the optional building against the dimensions and assets on main."""

import tempfile
import unittest
from pathlib import Path

import numpy as np

from .brick import PROFILES, ROOT, Building, Residence, generate


class BrickTests(unittest.TestCase):
    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)
            generate(output)
            for name in (
                "brick-0.glb",
                "brick-1.glb",
                "brick-2.glb",
                "paint.png",
                "normal.png",
                "surface.png",
            ):
                self.assertTrue(
                    (ROOT / name).read_bytes() == (output / name).read_bytes(), name
                )

    def test_geometry(self):
        previous = 7400
        for lod in range(3):
            args = ("brick", lod, *PROFILES["brick"])
            old = np.array(Building(*args).parts[0])
            model = Residence(*args)
            self.assertFalse(model.parts[1])
            new = np.array(model.parts[0])
            self.assertLess(len(new) // 2, previous)
            previous = len(new) // 2
            self.assertTrue(np.isfinite(new).all())
            self.assertTrue(((new[:, 6:] >= 0) & (new[:, 6:] <= 1)).all())
            for f in (np.min, np.max):
                np.testing.assert_allclose(
                    f(new[:, :3], axis=0), f(old[:, :3], axis=0), atol=0.011
                )
