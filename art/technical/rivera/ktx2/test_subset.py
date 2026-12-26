"""Check complete and partial publication independently of the Showcase branch."""

import json
import tempfile
import unittest
from pathlib import Path

from .encode import HERE, ROOT
from .pack import stage
from .subset import subset


class SubsetTests(unittest.TestCase):
    def test_equivalence(self):
        with tempfile.TemporaryDirectory() as tmp:
            full, selected = Path(tmp) / "full", Path(tmp) / "selected"
            stage(full)
            models = [p.relative_to(ROOT) for p in ROOT.rglob("*.glb")]
            result = subset(ROOT, selected, models)
            self.assertEqual(
                len(result["ktx2"]),
                len(json.loads((HERE / "manifest.json").read_text())),
            )
            self.assertLess(result["mixed_bytes"], result["png_bytes"])
            for path in full.rglob("*"):
                if path.is_file():
                    self.assertEqual(
                        path.read_bytes(),
                        (selected / path.relative_to(full)).read_bytes(),
                    )

    def test_partial_and_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            model = "bins/clean-0.glb"
            staged = Path(tmp) / "kit"
            result = subset(ROOT, staged, [model, model])
            self.assertEqual(result["models"], 1)
            self.assertEqual(result["ktx2"], ["bins/paint.ktx2", "bins/surface.ktx2"])
            self.assertFalse((staged / "paint.ktx2").exists())
            (staged / "bins/paint.png").write_bytes(b"changed")
            (staged / model).write_bytes((ROOT / model).read_bytes())
            with self.assertRaisesRegex(ValueError, "Stale"):
                subset(staged, Path(tmp) / "other", [model])
            with self.assertRaises(ValueError):
                subset(ROOT, Path(tmp) / "outside", ["../x.glb"])
