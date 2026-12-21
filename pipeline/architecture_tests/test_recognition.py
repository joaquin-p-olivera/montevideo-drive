from copy import deepcopy
from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest

import numpy as np

import regional_architecture_benchmark as benchmark
import regional_architecture_model as clip
import regional_architecture_preview as preview
import regional_architecture_survey as survey
from regional_campaign import seal
from regional_world import GRID, read

DAY = date(2022, 2, 8)


def prediction(label="modern", gap=.04):
    scores = dict.fromkeys(clip.PROMPTS, .20)
    scores[label] += gap
    return clip.rank(scores)


def view(key, x, age=0):
    return dict(id=str(key), xy=(x,0), date=DAY+timedelta(days=age),
                mask=np.ones((96,120), bool), rgb=np.full((96,120,3), key, dtype=np.uint8))


def recognize(group, labels=None):
    def classify(rgb):
        return prediction(labels[rgb[0,0,0]] if labels else "modern")

    return survey.fuse(group, classify, lambda _: [("window", .71, (24, 24, 48, 72))])


class Benchmark(unittest.TestCase):
    def test_real_photographs(self):
        report = benchmark.evaluate(read(benchmark.REPLAY))
        self.assertEqual(report["families"]["holdout"]["photos"], 17)
        self.assertEqual(report["families"]["holdout"]["proposals"], 10)
        self.assertEqual(report["families"]["holdout"]["firstCorrect"], 15)
        self.assertEqual(report["details"]["window"], dict(tp=64, fp=10, fn=38))
        self.assertFalse(any({"family","boxes","split"} & row.keys() for row in benchmark.unlabeled()))

    def test_reject_tampering(self):
        receipt = read(benchmark.REPLAY)
        receipt["records"][0]["file"] = "wrong"
        with self.assertRaises(ValueError):
            benchmark.evaluate(receipt)
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder)/"tokenizer.json").write_bytes(b"{}")
            with self.assertRaises(ValueError):
                clip.verify_weights(Path(folder))

    def test_abstain_and_invalid_scores(self):
        self.assertIsNone(prediction("modern", .0119)["family"])
        self.assertIsNone(prediction("obstructed")["family"])
        self.assertEqual(prediction("modern", .012)["family"], "modern")
        with self.assertRaises(ValueError):
            clip.rank({"modern": 1.})
        with self.assertRaises(ValueError):
            clip.normalize(np.zeros(3))


class Pairing(unittest.TestCase):
    def test_schedule_never_counts_same_image_twice(self):
        sources = [dict(imageId=str(i), capturedDateUTC=(DAY+timedelta(days=d)).isoformat())
                   for i,d in enumerate([0,100,102,114,130])]
        self.assertEqual(survey.dated_sources(dict(sources=sources[:2])), {})
        self.assertEqual(survey.dated_sources(dict(sources=[sources[0]]*2)), {})
        result = survey.dated_sources(dict(sources=sources))
        self.assertEqual(len(result), 3)
        self.assertEqual(result, survey.dated_sources(dict(sources=sources[::-1])))
        self.assertNotIn("0", result)

    def test_independence(self):
        for group in ([view(1,0)], [view(1,0), view(1,4)], [view(1,0), view(2,1.99)],
                      [view(1,0), view(2,2,91)]):
            self.assertEqual(recognize(group)["status"], "insufficient-views")

    def test_same_pixels_under_different_ids(self):
        a, b = view(1,0), view(2,3)
        b["rgb"] = a["rgb"].copy()
        self.assertEqual(recognize([a,b])["details"], [])
        self.assertNotIn("family", recognize([a,b]))

    def test_masks_and_shared_area(self):
        a,b = view(1,0), view(2,3)
        a["mask"][:,:43] = False
        b["mask"][:,77:] = False
        self.assertEqual(recognize([a,b])["status"], "insufficient-overlap")
        b["mask"][:] = True
        result = recognize([a,b])
        self.assertEqual(result["status"], "uncertain")
        self.assertEqual(result["details"], [])

    def test_corroborated_box_and_type(self):
        a,b = view(1,0), view(2,2,90)
        result = recognize([b,a])
        self.assertEqual(result, recognize([a,b]))
        self.assertEqual(result["family"], "modern")
        self.assertEqual(result["baselineM"], 2)
        self.assertEqual(result["details"][0]["rectM"], [1.,1.,1.,2.])
        self.assertEqual(result["details"][0]["imageIds"], result["imageIds"])

    def test_conflicting_third_view(self):
        group = [view(1,0), view(2,3), view(3,8)]
        result = recognize(group, {1:"modern", 2:"modern", 3:"ornamented"})
        self.assertEqual(result["status"], "conflict")
        self.assertEqual(len(result["details"]), 1)


class Inspection(unittest.TestCase):
    def test_scope_and_provenance(self):
        evidence = dict(recognize([view(1,0), view(2,3)]), buildingId="b")
        job = dict(tile="x0_y0", walls=[dict(wallId="w", buildingId="b", sources=dict.fromkeys(["1","2"],str(DAY)))])
        index = dict(revision="i", observationRevision="o", worldRevision="world")
        queue = seal(dict(kind="architecture-queue", schemaVersion=1, crs=GRID["crs"], jobs=[job],
                          indexRevision="i", observationRevision="o", worldRevision="world"))
        data = dict(kind="architecture-observations", schemaVersion=1, crs=GRID["crs"], batch=1,
                    queueRevision=queue["revision"], tile="x0_y0", inspectionOnly=True,
                    configuration=benchmark.configuration(), walls={"w":evidence})
        preview.validate(seal(data), queue, index)
        with self.assertRaises(ValueError):
            preview.validate(seal(data), queue, dict(index, revision="other"))
        evidence["details"][0]["imageIds"][0] = "3"
        with self.assertRaises(ValueError):
            preview.validate(seal(data), queue, index)

    def test_family_requires_compatible_geometry_and_matching_window(self):
        plan = dict(typology="deco-block", context="coastal")
        result = recognize([view(1,0), view(2,3)])
        self.assertEqual(preview.treatment(plan, 12, [result])["proposed"], "coastal-block")
        self.assertEqual(preview.treatment(plan, 35, [result])["action"], "review")
        self.assertEqual(preview.treatment(plan, 12, [result,dict(result,family="ornamented")])["action"], "conflict")
        self.assertEqual(preview.treatment(plan, 12, [dict(result,details=[])])["action"], "review")
        self.assertEqual(preview.treatment(plan, 12, [dict(result,family="shopfront")])["action"], "review")

    def test_only_procedural_window_moves(self):
        entry = dict(recognize([view(1,0),view(2,3)]),buildingId="b")
        entry["details"].append(dict(entry["details"][0], kind="door"))
        plan = {"b": dict(typology="terrace-house", context="mixed")}
        for status in ("procedural","candidate"):
            window = dict(kind="window", status=status, rectM=[1.,.91,1.1,1.4])
            original = deepcopy(window)
            wall = dict(buildingId="b", wallId="w", sizeM=[5.,5.], baseLocal=[0.,0.,0.],
                        right=[1.,0.,0.], reverseAlong=False, material="plaster", appearanceSource="mapillary",
                        openings=[window])
            report = preview.decorate([dict(id="x0_y0", walls=[wall])],plan,dict(walls={"w":entry}))
            self.assertEqual(report["detailActions"]["door-review"], 1)
            if status == "candidate":
                self.assertEqual(window, original)
            else:
                self.assertEqual(window["nearRectM"], [1.,1.,1.,2.])
                self.assertEqual(window["rectM"], original["rectM"])
