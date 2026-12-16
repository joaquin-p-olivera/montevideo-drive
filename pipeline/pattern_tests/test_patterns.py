import copy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from regional_patterns import candidates, repeated, validate
from regional_patterns_build import SURVEY, build
from regional_patterns_layout import clearance, layout
from regional_patterns_match import matches
from regional_patterns_survey import detect, inputs, panels, survey
from regional_world import digest, encoded, glb_json, read


def hit(x, y=15, kind="window", view="full"):
    return {"kind": kind, "view": view, "score": .81, "xyxy": [x, y, x+20, y+30]}


def windows():
    pixels = np.full((60, 120, 3), 195, dtype=np.uint8)
    for x in (10, 50, 90):
        pixels[15:45, x:x+20] = 55
        pixels[15:45, x+9:x+11] = 180
    return pixels


class Patterns(unittest.TestCase):
    def test_different_crops_are_one_camera(self):
        hits = [hit(10), hit(11), hit(12, view="crop")]
        self.assertEqual(candidates(hits), [{"rect": [11, 15, 20, 30], "views": ["full", "crop"],
                                             "score": .81, "kind": "window"}])
        self.assertEqual(matches(windows(), hits), [])

    def test_repeat_requires_pixels_and_two_exemplars(self):
        hits = [hit(10), hit(50)]
        rgb = windows()
        proposals = matches(rgb, hits)
        self.assertEqual(len(proposals), 1)
        self.assertEqual(proposals[0]["rect"], [90, 15, 20, 30])
        self.assertEqual(set(proposals[0]["seeds"]), {0, 1})
        rgb[:, 80:] = 195
        self.assertEqual(matches(rgb, hits), [])

    def test_missing_bay_is_review_only(self):
        hits = [hit(x, y) for x in (10, 50, 90) for y in (15, 75, 135) if (x, y) != (50, 75)]
        wall = layout({"file": "a", "sha256": "abc", "size": [120, 180], "detections": hits, "matches": [], "tintSRGB": None}, "a")
        self.assertEqual(len(wall["openings"]), 8)
        self.assertEqual(len(wall["reviewOnlyGapsM"]), 1)
        self.assertEqual(wall["scaleSource"], "assumed-floor-pitch")

    def test_ambiguous_entrance(self):
        hits = [hit(10), hit(50)]
        rec = {"matches": matches(windows(), hits), "detections": hits}
        self.assertEqual(len(repeated(rec)["windows"]), 3)
        for kind in ("door", "shopfront"):
            rec["detections"] = hits + [hit(90, kind=kind)]
            self.assertEqual(len(repeated(rec)["windows"]), 2)

    def test_single_guard_is_not_a_shared_balcony(self):
        hits = [hit(10), hit(50), hit(10, 35, kind="balcony")]
        rec = {"file": "a", "sha256": "abc", "size": [120, 75], "detections": hits, "matches": [], "tintSRGB": None}
        self.assertEqual(layout(rec, "a")["balconies"], [])
        hits[-1]["xyxy"][2] = 70
        self.assertEqual(layout(rec, "a")["balconies"][0]["openings"], [0, 1])

    def test_masked_color_and_source_check(self):
        sample = {"file": "a", "size": [120, 60], "sha256": "abc",
                  "corners": [[0, 0], [120, 0], [120, 60], [0, 60]]}
        rgb = windows()
        image = Image.fromarray(rgb)
        detector = lambda _: [("window", .9, hit(x)["xyxy"]) for x in (10, 50, 90)]
        obs = detect(sample, image, "abc", detector)
        self.assertEqual(obs["tintSRGB"], [.765]*3)
        self.assertEqual(len(candidates(obs["detections"])), 3)
        with self.assertRaisesRegex(ValueError, "Unexpected image"):
            survey([sample], detector, lambda _: (image, "changed"))


class Replay(unittest.TestCase):
    def test_stale_inputs_or_observations(self):
        report = read(SURVEY)
        samples = inputs()
        self.assertTrue(all("boxes" not in sample for sample in samples))
        validate(report, samples)
        samples[0]["corners"][0][0] += 1
        with self.assertRaisesRegex(ValueError, "Stale"):
            validate(report, samples)
        report["records"][0]["tintSRGB"] = [-1, 0, 0]
        with self.assertRaisesRegex(ValueError, "Stale"):
            validate(report, inputs())
        del report["revision"]
        report["revision"] = digest(encoded(report))
        with self.assertRaisesRegex(ValueError, "Invalid tint"):
            validate(report, inputs())

    def test_review_includes_skipped_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)/"preview"
            result = build(read(SURVEY), folder)
            page = (folder/"review.html").read_bytes()
            self.assertEqual(digest(page), result["reviewSHA256"])
            self.assertEqual(page.count(b"<article>"), 19)
            self.assertEqual(page.count(b'class="truth"'), 140)
            self.assertEqual(page.count(b'class="built"'), 86)
            self.assertEqual(page.count(b"Skipped"), len(result["skipped"]))
            self.assertNotIn(b"<script", page)
            self.assertNotIn(b"<img", page)

    def test_geometry_and_metrics(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)/"preview"
            result = build(read(SURVEY), folder)
            self.assertEqual(result, read(folder/"facades.json"))
            with self.assertRaisesRegex(ValueError, "new output"):
                build(read(SURVEY), folder)
            tile = result["tiles"][0]
            files = [w["source"] for w in tile["walls"]] + result["skipped"]
            self.assertCountEqual(files, [s["file"] for s in inputs()])
            for wall in tile["walls"]:
                slots = []
                for opening in wall["openings"]:
                    self.assertTrue(clearance(opening["rectM"], slots, *wall["sizeM"]))
                    slots.append(opening["rectM"])
                for rail in wall["balconies"]:
                    self.assertGreaterEqual(len(rail["openings"]), 2)
                    self.assertLessEqual(rail["x"] + rail["span"], wall["sizeM"][0])
                    self.assertTrue(all(wall["openings"][i]["kind"] == "window" for i in rail["openings"]))
            for lod in tile["lods"].values():
                blob = (folder/lod["path"]).read_bytes()
                self.assertEqual(lod["sha256"], digest(blob))
                model = glb_json(blob)
                self.assertTrue(all("bufferView" in im for im in model["images"]))
                for mat in model["materials"]:
                    self.assertIn("normalTexture", mat)
                    self.assertIn("metallicRoughnessTexture", mat["pbrMetallicRoughness"])
            dev, test = (result["scores"][k] for k in ("development", "test"))
            self.assertEqual((len(dev["files"]), len(test["files"])), (14, 5))
            self.assertFalse(set(dev["files"]) & set(test["files"]))
            self.assertEqual(dev["built"]["window"], dict(tp=52, fp=4, fn=23))
            self.assertEqual(test["built"]["window"], dict(tp=22, fp=0, fn=5))
            self.assertGreater(dev["built"]["window"]["tp"], dev["withoutTemplates"]["window"]["tp"])

    def test_labels_cannot_drive_mesh(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = read(SURVEY)
            a = build(report, Path(tmp)/"a")
            changed = copy.deepcopy(panels())
            for item in changed:
                item["boxes"] = {}
            with patch("regional_patterns_survey.panels", return_value=changed), \
                    patch("regional_patterns_build.panels", return_value=changed):
                b = build(report, Path(tmp)/"b")
            self.assertNotEqual(a["scores"], b["scores"])
            self.assertEqual(a["tiles"], b["tiles"])
