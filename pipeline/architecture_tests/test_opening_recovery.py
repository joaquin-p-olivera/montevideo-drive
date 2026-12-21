"""Offline camera, provenance and displacement controls, including the actual Centro C1 receipt."""
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
import unittest
from unittest.mock import patch

from shapely import STRtree

import regional_architecture_geometry as geometry
import regional_architecture_preview as preview
import regional_architecture_survey as survey
import regional_architecture_views as recovery
from regional_campaign import seal
from regional_pbr_context import verify
from regional_world import GRID, read
from architecture_tests.test_recognition import DAY, prediction, view


class ComplementaryViews(unittest.TestCase):
    def test_camera_budget_visibility_dates_and_inventory_failure(self):
        walls = {"w": dict(endpoints=[[574000., 6137000.], [574006., 6137000.]], reverseAlong=False)}
        stamp = datetime(2022, 2, 8, tzinfo=timezone.utc).timestamp()*1000

        def camera(x, y=-10, age=0):
            xy = recovery.m.INVERSE.transform(574000+x, 6137000+y)
            return dict(computed_geometry=dict(coordinates=xy), computed_compass_angle=0,
                        captured_at=stamp+age*86400000)

        images = {"1":camera(0), "2":camera(2.2), "3":camera(2.3), "4":camera(6),
                  "5":camera(4, age=91), "6":camera(3, y=7), "7":camera(3, age=-91), "8":camera(.5)}
        stats = Counter()

        def select(limit):
            return recovery.search(walls, STRtree([]), {"1"}, None, stats, {"w":{"1":str(DAY)}}, limit)

        with patch.object(recovery.m, "inventory", return_value=(images, True)):
            self.assertEqual(len(select(1)), 1)
            selected = select(16)
            self.assertEqual(len(selected), 2)
            self.assertIn("4", selected)
            self.assertTrue(selected.keys() <= {"2", "3", "4"})
            self.assertEqual(set(selected.values()), {str(DAY)})
        with patch.object(recovery.m, "inventory", side_effect=RuntimeError):
            self.assertEqual(select(16), {})
            self.assertEqual(stats["inventoryUnavailable"], 1)

    def test_recover_details_without_promoting_a_family(self):
        def detect(_):
            return [("window", .8, (2, 20, 26, 68)), ("door", .7, (35, 42, 59, 96)),
                    ("balcony", .72, (65, 12, 115, 40))]

        def fuse(group):
            return survey.fuse(group, lambda _: prediction(), detect, {"1": str(DAY)})

        group = [view(i, i*3) for i in range(1, 9)]
        result = fuse(group)
        self.assertEqual(result, fuse(group[::-1]))
        self.assertEqual(len(result["views"]), recovery.MAX_VIEWS)
        self.assertEqual(result["status"], "uncertain")
        self.assertEqual({d["kind"] for d in result["details"]}, {"window","door","balcony"})
        self.assertTrue(all("1" in d["imageIds"] for d in result["details"]))
        self.assertFalse(fuse(group[1:])["details"])
        for partner in (view(2, 3.5), view(2, 8, 91), dict(view(2, 7), rgb=group[0]["rgb"])):
            self.assertFalse(fuse([group[0], partner])["details"])

    def test_supplement_preserves_existing_match_and_adds_a_missing_door(self):
        def detect(rgb):
            source = rgb[0,0,0]
            hits = [("window", .41 if source == 2 else .85, (2, 20, 26, 68))]
            if source != 2:
                hits.append(("door", .72, (35, 42, 59, 96)))
            return hits

        group = [view(1, 0), view(2, 4), view(3, 8)]
        result = survey.fuse(group, lambda _: prediction(), detect, {"1": str(DAY), "2": str(DAY)})
        self.assertEqual(result["imageIds"], ["1","2"])
        self.assertEqual([(h["kind"], h["imageIds"]) for h in result["details"]],
                         [("window", ["1","2"]), ("door", ["1","3"])])

    def test_expanded_stream_and_receipt(self):
        job = dict(tile="x0_y0", walls=[dict(wallId="w", buildingId="b", sources={"1":str(DAY),"2":str(DAY)})])
        index = dict(revision="i", observationRevision="o", worldRevision="world")
        queue = seal(dict(kind="architecture-queue", schemaVersion=1, crs=GRID["crs"], jobs=[job],
                          indexRevision="i", observationRevision="o", worldRevision="world"))

        def frames(root, lab, sources, token, counts, expand):
            if expand:
                self.assertEqual(list(expand(lab, {}, None, {"1","2"}, token, counts)), ["3"])
            for i in ([1, 3] if expand else [1]):
                yield str(i), None, None, {"w":DAY}, {}, None

        def collect(stream, counts):
            return {"w":[view(int(key), int(key)*3) for key, *_ in stream]}

        with patch.object(survey, "scope", return_value=({}, {})), patch.object(survey, "frames", frames), \
             patch.object(survey.rectified, "collect", collect), \
             patch.object(recovery, "search", return_value={"3": str(DAY)}):
            args = (None, None, queue, 1, None, lambda _: prediction(), lambda _: [("window", .6, (24,24,48,72))])
            result = survey.run(*args, extra=1)
            preview.validate(result, queue, index)
            self.assertEqual(result["counts"]["complementary-window"], 1)
            self.assertEqual(survey.run(*args, extra=0)["walls"]["w"]["details"], [])
            with self.assertRaises(ValueError):
                survey.run(*args, extra=17)
        del result["revision"]
        for invalid in ({}, {"3":"2021-01-01"}, {"1":str(DAY)}, {"3":str(DAY),"4":str(DAY)}):
            result["recovery"]["inventory"] = invalid
            with self.assertRaises(ValueError):
                preview.validate(seal(result), queue, index)


class DisplacedWindows(unittest.TestCase):
    def setUp(self):
        receipt = read(Path(__file__).resolve().parents[1]/"reference/architecture_observations_653.json")
        verify(receipt, "architecture-observations")
        self.cue, = receipt["walls"]["38f0e5d07700436a955afe5f"]["details"]
        self.opening = dict(kind="window", status="procedural", feature="shutter",
                            rectM=[.7198, 7.41, 1.65, 1.39])
        self.wall = dict(reverseAlong=True, sizeM=[6.179370697898922, 10.95],
                         openings=[self.opening], finish=dict(fixtures=[]))

    def test_centro_replay_and_reversed_axis(self):
        old = deepcopy(self.opening)
        result = geometry.review(self.wall, self.cue, [self.cue])
        self.assertEqual(result["action"], "repositioned")
        self.assertEqual(result["centerShiftM"], 1.239)
        self.assertEqual(result["priorIoU"], .1296)
        self.assertEqual(self.opening["nearRectM"], [1.692, 7.841, 1.754, 1.921])
        self.assertEqual(self.opening["rectM"], old["rectM"])
        self.assertEqual(self.opening["supportingImages"], self.cue["imageIds"])
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue])["action"], "protected")
        old["rectM"][0] = self.wall["sizeM"][0]-old["rectM"][0]-old["rectM"][2]
        self.wall.update(reverseAlong=False, openings=[old])
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue])["nearRectM"], self.cue["rectM"])

    def test_weak_pair_or_wrong_bay(self):
        for change in (dict(baselineM=3.99), dict(minScore=.29), dict(iou=.59),
                       dict(sharedCoverage=.79), dict(dates=["2025-05-06","2025-06-06"]),
                       dict(rectM=[1.,7.841,1.754,1.921])):
            cue = dict(self.cue, **change)
            self.assertEqual(geometry.review(self.wall, cue, [cue])["action"], "unmatched")
            self.assertNotIn("nearRectM", self.opening)

    def test_protection_ambiguity_and_rollback(self):
        for change in (dict(status="candidate"), dict(feature="balcony"), dict(feature="shopfront"),
                       dict(placement="surveyed"), dict(nearRectM=self.opening["rectM"])):
            wall = dict(self.wall, openings=[dict(self.opening, **change)])
            original = deepcopy(wall)
            self.assertEqual(geometry.review(wall, self.cue, [self.cue])["action"], "protected")
            self.assertEqual(wall, original)
        other = dict(self.cue, rectM=[4.0,7.5,1.65,1.39])
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue,other])["reason"], "competing-window")
        self.wall["openings"].append(deepcopy(self.opening))
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue])["reason"], "ambiguous-bay")
        self.wall["openings"].pop()
        self.wall["finish"]["fixtures"].append(dict(rectM=[2.8,8.,.2,.3]))
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue])["action"], "clearance")
        self.assertNotIn("nearRectM", self.opening)
        self.wall["finish"]["fixtures"].clear()
        self.wall["openings"].append(dict(kind="door", rectM=[2.8,7.,.7,2.]))
        self.assertEqual(geometry.review(self.wall, self.cue, [self.cue])["action"], "clearance")
        self.assertNotIn("nearRectM", self.opening)
