"""Guard the single-site replacement independently of web build outputs."""

import tempfile
import unittest
from pathlib import Path

from ..finishes.audit import decode
from .returns import ROOT, generate


class ReturnTests(unittest.TestCase):
    def test_rebuild_both_fronts(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            generate(folder)
            for style in ("brick", "plaster"):
                for lod in range(3):
                    name = f"front-{style}-{lod}.glb"
                    self.assertTrue(
                        (folder / name).read_bytes() == (ROOT / name).read_bytes(), name
                    )

    def test_published_980(self):
        for lod, triangles in enumerate((1584, 870, 388)):
            name = f"front-plaster-{lod}"
            doc, _ = decode((ROOT / f"{name}.glb").read_bytes())
            self.assertEqual(doc["nodes"], [{"mesh": 0, "name": name}])
            self.assertEqual([m["name"] for m in doc["materials"]], ["Shell"])
            self.assertEqual(
                {m["uri"] for m in doc["images"]},
                {"paint.png", "surface.png", "normal.png"},
            )
            (mesh,) = doc["meshes"]
            (part,) = mesh["primitives"]
            self.assertEqual(doc["accessors"][part["indices"]]["count"], 3 * triangles)
            bounds = doc["accessors"][part["attributes"]["POSITION"]]
            for key, w, h in (("min", -4.69, 0), ("max", 4.69, 12.16)):
                self.assertAlmostEqual(bounds[key][0], w, places=4)
                self.assertAlmostEqual(bounds[key][1], h, places=4)
