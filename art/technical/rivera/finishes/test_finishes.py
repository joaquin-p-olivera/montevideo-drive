"""Check delivered assets without relying on a working Git history."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

from ..garages.garages import Garage
from ..windows import windows
from .audit import REVISED, ROOT, decode


class FinishTest(unittest.TestCase):
    def test_normals(self):
        for family in REVISED:
            directory = ROOT / family
            with (
                self.subTest(family=family),
                Image.open(directory / "normal.png") as image,
            ):
                self.assertEqual(image.size, (512, 512))
                vectors = np.asarray(image.convert("RGB"), dtype=float) / 127.5 - 1
                self.assertGreater(vectors[:, :, 2].min(), 0)
                self.assertGreater(vectors[:, :, :2].std(), 0.008)
                np.testing.assert_allclose(
                    np.linalg.norm(vectors, axis=2), 1, atol=0.045
                )
            for path in directory.glob("*.glb"):
                doc, _ = decode(path.read_bytes())
                base, *rest = doc["materials"]
                self.assertEqual(base["normalTexture"]["scale"], 0.72)
                texture = doc["textures"][base["normalTexture"]["index"]]
                self.assertEqual(doc["images"][texture["source"]]["uri"], "normal.png")
                for other in rest:
                    self.assertNotIn("normalTexture", other)

    def test_pier_corner(self):
        model = Garage("gate", 0)
        model.block("brick", 0, 0.45, 0.39, 2.58, -0.65, 0)
        faces = np.array(model.parts[0]).reshape(-1, 4, 8)
        for face in faces[:4]:
            width = np.linalg.norm(face[1, :3] - face[0, :3])
            self.assertAlmostEqual(np.ptp(face[:, 6]) * 1024 / 242 / width, 1 / 0.675)

    def test_window_rebuild(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder)
            with (
                patch.object(windows, "ROOT", dest),
                patch.object(windows.Window, "output", dest),
            ):
                windows.main()
            for source in (ROOT / "windows").iterdir():
                if source.suffix in (".png", ".glb"):
                    self.assertTrue(
                        (dest / source.name).read_bytes() == source.read_bytes(),
                        source.name,
                    )
