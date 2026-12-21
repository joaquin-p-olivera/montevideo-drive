"""Offline checks for batch membership, unsupported edits and independent survey errors."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

import regional_architecture_accuracy as accuracy
import regional_architecture_audit as audit
import regional_architecture_geometry as geometry
from regional_campaign import seal
from regional_world import GRID, read


class AccuracyTests(unittest.TestCase):
    def test_matches_are_single_use_and_include_boundary(self):
        reference = [0, 0, 2, 2]
        duplicate = [0, 0, 1, 2]
        result = accuracy.match([duplicate, reference], [reference])
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["iou"], .5)
        self.assertEqual(result[0]["width"], 1)
        self.assertEqual(result[0]["center"], .5)
        self.assertEqual(accuracy.summarize(2, 1, result, "m")["precision"], .5)
        self.assertIsNone(accuracy.summarize(0, 1, [], "m")["matchedMedian"]["center"])
        with self.assertRaises(ValueError):
            accuracy.error([0, 0, 1, float("nan")], reference)

    def test_image_controls_are_not_metres(self):
        result = accuracy.image_controls()
        self.assertEqual(result["annotatedPhotos"], 19)
        windows = result["scores"]["window"]
        self.assertEqual((windows["predicted"], windows["matched"], windows["references"]), (74, 64, 102))
        self.assertEqual(windows["unit"], "px")
        self.assertAlmostEqual(windows["matchedMedian"]["center"], 1.939, places=3)

    def setUp(self):
        self.wall = dict(buildingId="b", sizeM=[6., 10.], endpoints=[[0,0], [6,0]], reverseAlong=False,
                         openings=[dict(kind="window", rectM=[1.,2.,1.,2.], nearRectM=[2.,2.,1.,2.])])
        self.sample = dict(wallId="w", buildingId="b", endpoints=self.wall["endpoints"], complete=True,
                           windows=[[2.1,2.,1.,2.]])
        self.survey = dict(surveyId="synthetic-test", method="field-survey", frame="sorted-endpoints-up-m",
                           indexRevision="v", walls=[self.sample])

    def test_external_measurements_use_both_layouts(self):
        scores = accuracy.survey_scores({"w":self.wall}, self.survey, "v")["scores"]["w"]
        self.assertEqual(scores["before"]["recall"], 0)
        self.assertEqual(scores["after"]["matchedMedian"]["center"], .1)
        self.assertIsNone(accuracy.survey_scores({"w":self.wall}, None, "v"))

    def test_reject_mixed_survey_inputs(self):
        for change in (dict(indexRevision="old"), dict(method="detector"), dict(frame="street-facing"),
                       dict(walls=[self.sample]*2), dict(walls=[dict(self.sample, complete=False)]),
                       dict(walls=[dict(self.sample, windows=[[5.5,2.,1.,2.]])])):
            with self.assertRaises(ValueError):
                accuracy.survey_scores({"w":self.wall}, dict(self.survey, **change), "v")


class CampaignTests(unittest.TestCase):
    def test_historical_partition_and_retained_sectors(self):
        groups = audit.scope(read(audit.PARTITION))
        self.assertEqual((len(groups), len(set(groups.values()))), (200, 17))
        self.assertEqual(groups["x-24_y-14"], 17)
        reused = seal(dict(batches=[dict(batch=1, pending=["a"], retained=["a"])]))
        with self.assertRaises(ValueError):
            audit.scope(reused)

    def test_job_priority_is_deterministic(self):
        candidates = {"w":[dict(kind="window", imageIds=["1","2"])]}
        job = dict(frames=3, walls=[dict(wallId="w", buildingId="b", sources=dict.fromkeys("123"))])
        expanded = deepcopy(job)
        expanded["walls"][0]["sources"] = dict.fromkeys("134")
        self.assertGreater(audit.priority(2, expanded, candidates), audit.priority(1, job, candidates))
        self.assertGreater(audit.priority(1, job, candidates), audit.priority(2, job, candidates))

    def test_missing_receipts_are_not_zero_results(self):
        plan = seal(dict(kind="architecture-audit-plan", schemaVersion=1, crs=GRID["crs"],
                         batches=[dict(job=1)], queueRevision="q", indexRevision="i"))
        with tempfile.TemporaryDirectory() as root, self.assertRaisesRegex(ValueError, "Incomplete"):
            audit.collect(Path(root), plan, dict(revision="i"), dict(revision="q"))

    def test_centro_replay_is_fit_not_independent_accuracy(self):
        record = read(audit.PARTITION.with_name("architecture_observations_653.json"))
        row = record["walls"]["38f0e5d07700436a955afe5f"]
        cue, = row["details"]
        opening = dict(kind="window", status="procedural", feature="shutter", rectM=[.7198,7.41,1.65,1.39])
        wall = dict(buildingId=row["buildingId"], reverseAlong=True, sizeM=[6.179370697898922,10.95],
                    openings=[opening], finish=dict(fixtures=[]))
        wall["photoReview"] = [geometry.review(wall, cue, [cue])]
        check, = audit.inspect_wall(wall, row)["details"]
        self.assertAlmostEqual(check["change"]["center"], 1.239, places=3)
        self.assertLess(check["afterFit"]["center"], .001)
        self.assertLess(check["beforeFit"]["iou"], .13)
        opening["supportingImages"] = ["3","4"]
        with self.assertRaises(ValueError):
            audit.inspect_wall(wall, row)
