"""Regression tests for audit completeness and isolated staging."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from ..finishes.audit import decode
from ..ktx2.subset import subset
from . import pilot
from .audit import DOCS, ROOT, compare, write


class IntegrationTests(unittest.TestCase):
    def test_showcase_package(self):
        published = ROOT.parents[2] / "web/public/babylon/solano-ktx2"
        if not published.is_dir():
            self.skipTest("Run npm run build:babylon first")
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            subset(ROOT, out, json.loads((DOCS / "showcase.json").read_text()))
            for file in out.rglob("*"):
                if not file.is_file():
                    continue
                relative = file.relative_to(out)
                actual = (published / relative).read_bytes()
                expected = file.read_bytes()
                if file.suffix == ".glb":
                    self.assertEqual(decode(expected), decode(actual), relative)
                else:
                    self.assertEqual(expected, actual, relative)

    def test_build_drift(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            names = {Path("coffee-0.glb")}
            with self.assertRaises(ValueError):
                compare(out, names)
            (out / "coffee-0.glb").write_bytes(b"bad")
            with self.assertRaises(ValueError):
                compare(out, names)
            with self.assertRaises(ValueError):
                compare(out, set())

    def test_round_trip(self):
        site = next(
            s
            for s in json.loads((DOCS / "report.json").read_text())["sites"]
            if s["model"] == "front-plaster"
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(pilot, "placements", return_value={"sites": [site]}),
        ):
            out = Path(tmp)
            report = pilot.stage(out)
            self.assertEqual(len(report["models"]), 9)
            for lod in range(3):
                name = f"front-980-{lod}.glb"
                a = report["models"]["apartments/" + name]
                b = report["models"][f"apartments/front-plaster-{lod}.glb"]
                self.assertLess(a["triangles"], b["triangles"])
                self.assertEqual(
                    (out / "apartments" / name).read_bytes(),
                    (out / "residential" / name).read_bytes(),
                )
            for path, stats in report["models"].items():
                self.assertEqual(stats["primitives"], 1)
                doc, _ = decode((out / path).read_bytes())
                self.assertEqual(len(doc["materials"]), 1)
                self.assertEqual(doc["materials"][0]["name"], "Shell")
                self.assertNotIn(
                    "KHR_texture_basisu", doc.get("extensionsRequired", [])
                )
                self.assertEqual(
                    {i["uri"] for i in doc["images"]},
                    {"paint.png", "paint.ktx2", "normal.png", "surface.png"},
                )
                for image in doc["images"]:
                    self.assertTrue((out / path).with_name(image["uri"]).is_file())
            with self.assertRaises(ValueError):
                pilot.stage(ROOT / "integration")

    @unittest.skipUnless(
        (ROOT.parents[2] / "web/public/models/buceo/solano/coffee-0.glb").is_file(),
        "Run web build first",
    )
    def test_reports(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            write(out)
            for file in ("report.json", "showcase.json", "maps.csv", "models.csv"):
                self.assertTrue(
                    (out / file).read_bytes() == (DOCS / file).read_bytes(), file
                )
