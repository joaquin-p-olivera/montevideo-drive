"""Exercise both real samplers on the same pixels, without network access."""
from copy import deepcopy
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree, box

import regional_adaptive as job
import regional_adaptive_comparison as paired
from regional_adaptive_views import survey, visibility
from regional_world import encoded
from test_photometry import camera, render, scene, tree


class PairedSampling(unittest.TestCase):
    def scan(self, backgrounds=None, objects=(), empty=False, marginal=False):
        world = scene()
        ids = ["left", "center", "right"]
        if marginal:
            # Three reference walls remain usable when the fourth misses by one site.
            ids.append("extra")
            starts = np.array([[-12.,0.],[-6.,0.],[0.,0.],[6.,0.]])
            walls = (np.arange(4), starts, starts+[6.,0.], np.tile([0.,-1.],(4,1)))
            buildings = [box(x,0,x+6,8) for x,y in starts]
            world = (walls, buildings, [10]*4, [0]*4, STRtree(buildings))
        segments = list(zip(*world[0]))
        owners = {bid: (dict(owner="s", parcel="1"), poly) for bid,poly in zip(ids, world[1])}
        self.walls = [survey.wall_key(bid, segment) for bid,segment in zip(ids, segments)]
        tile = {"bounds": (-20,-30,20,20), "buildingIds": ids}
        plan = dict(passes={"s":0}, aiFrames=0, pageLimit=48, photoLimit=2)
        blockers = visibility.Obstacles(objects)
        cameras, frames = {}, []
        for i in range(0 if empty else 2):
            cam = camera()
            cam.c[0] = i*3-1.5
            if marginal:
                image = np.full((512,512,3), 105, np.uint8)
                uv, _ = cam.project(paired.photometry.sample_points(1, cam, world))
                for x,y in uv[21:].astype(int):
                    image[y-1:y+2, x-1:x+2] = 255
            else:
                image = render(cam, world, obstruction=blockers)
            if backgrounds:
                image[305:] = backgrounds[i]
            cameras[str(i)] = cam
            frames.append((dict(id=str(i), computed_compass_angle=0, thumb_1024_url="private-url"), image))

        def setup(obj, name, **kwargs):
            mock = patch.object(obj, name, **kwargs)
            self.addCleanup(mock.stop)
            return mock.start()

        setup(survey, "context", return_value=(ids,segments,world))
        setup(survey, "Terrain", return_value=None)
        setup(survey, "fetch", return_value={"data":[meta for meta,img in frames]})
        setup(survey, "location", side_effect=lambda item: tuple(cameras[item["id"]].c[:2]))
        setup(job.views.revisit.world_grid, "tile_id", return_value="s")
        setup(survey, "visible_candidates", return_value=set(range(len(ids))))
        stream = setup(survey, "stream_images", return_value=iter(frames))
        setup(survey.photos, "Camera", side_effect=lambda meta,*args: cameras[meta["id"]])
        setup(survey, "road_index", return_value=None)
        setup(survey, "frontage", return_value="likely-street")
        setup(visibility, "inventory", return_value=blockers)
        legacy = setup(survey, "measure", wraps=survey.measure)
        adaptive = setup(paired.photometry, "measure", wraps=paired.photometry.measure)
        part = job.views.scan(None, {"s":tile}, owners, "s", plan, "test", [], set(self.walls), set(), {}, None)
        stream.assert_called_once()
        self.assertEqual(len(stream.call_args.args[0]), len(frames))
        self.assertEqual(legacy.call_count, len(frames))
        self.assertEqual(adaptive.call_count, len(frames))
        for old,new in zip(legacy.call_args_list, adaptive.call_args_list):
            self.assertIs(old.args[1], new.args[1])
            self.assertIs(old.args[2], new.args[2])
        job.validate_diagnostics(part, set(), set(self.walls), {}, 2)
        self.assertNotIn(b"private-url", encoded(part))
        return part

    def test_dense_trial_only_measures_borderline_wall_without_publishing_it(self):
        part = self.scan(marginal=True)
        wid = self.walls[1]
        self.assertEqual(set(part["resampling"]), {wid})
        trial = part["resampling"][wid]
        self.assertEqual(trial["decision"], "measured")
        original = part["comparison"]["walls"][wid]
        self.assertEqual(original["adaptive"], "noSamples")
        self.assertEqual(part["report"]["newSegments"], 3)
        self.assertNotIn(wid, part["details"])
        self.assertNotIn(wid, {w["wallId"] for w in part["walls"]})
        for key in ("0","1"):
            self.assertEqual(original["views"][key]["sites"]["retained"], 21)
            self.assertEqual(original["views"][key]["sites"]["projected"], 48)
            self.assertEqual(trial["views"][key]["sites"]["projected"], 165)
            self.assertEqual(trial["views"][key]["sites"]["retained"], 138)
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"resampling.csv"
            totals = job.resampling.report(path, {"s":part["comparison"]}, {"s":part["resampling"]})
            with path.open() as stream:
                rows = list(csv.DictReader(stream))
        self.assertEqual(totals["views"]["usable"], 2)
        self.assertEqual(totals["missing"]["gained"], 1)
        self.assertEqual([r["deficit"] for r in rows], ["1","1"])
        for change in ({"duplicates":100}, {"sites":{"projected":165,"retained":165}},
                       {"duplicates":False}):
            bad = deepcopy(part)
            bad["resampling"][wid]["views"]["0"].update(change)
            with self.assertRaises(ValueError):
                job.validate_diagnostics(bad, set(), set(self.walls), {}, 2)
        del trial["views"]["0"]
        with self.assertRaises(ValueError):
            job.validate_diagnostics(part, set(), set(self.walls), {}, 2)

    def test_both_and_deltas(self):
        part = self.scan()
        summary = paired.summarize({"s":part["comparison"]})
        self.assertEqual(summary["missing"]["both"], 3)
        self.assertEqual(summary["views"]["both"], 6)
        self.assertIn("chromaDelta", summary["medianAbsoluteDelta"])

    def test_changing_background_only_adaptive_passes(self):
        part = self.scan(backgrounds=([200,118,90], [93,105,118]))
        self.assertEqual(len(part["walls"]), 3)
        summary = paired.summarize({"s":part["comparison"]})
        self.assertEqual(summary["missing"]["adaptiveOnly"], 3)
        self.assertEqual(summary["views"]["both"], 6)
        for row in part["comparison"]["walls"].values():
            self.assertEqual((row["legacy"], row["adaptive"]), ("colorRejected","measured"))

    def test_legacy_only_cannot_publish_and_losses_are_explained(self):
        part = self.scan(objects=[tree(0,-8,heightM=6,radiusM=4)])
        self.assertEqual((part["walls"], part["details"], part["colorChecks"]), ([],{},{}))
        sectors = {"s":part["comparison"]}
        summary = paired.summarize(sectors)
        self.assertEqual(summary["missing"]["legacyOnly"], 2)
        self.assertEqual(summary["medianAbsoluteDelta"], {})
        self.assertEqual(summary["views"]["legacyOnly"], 6)
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"comparison.csv"
            paired.write_csv(path, sectors)
            with path.open() as stream:
                rows = {r["wallId"]:r for r in csv.DictReader(stream)}
        left, center, right = [rows[w] for w in self.walls]
        self.assertEqual(center["lowSupport"], "2")
        self.assertGreater(int(center["obstructed"]), 0)
        self.assertEqual(left["fewWalls"], "2")
        self.assertEqual(right["medianChromaDelta"], "")

    def test_no_selection_still_reports_every_wall(self):
        part = self.scan(empty=True)
        self.assertEqual(paired.summarize({"s":part["comparison"]})["missing"]["neither"], 3)
        self.assertEqual(part["comparison"]["frames"], {})

    def test_malformed_comparisons_are_rejected(self):
        part = self.scan()
        for field, value in (("legacy", True), ("adaptive", 0), ("sites", {"projected": 64}),
                             ("chromaDelta", float("nan")), ("exposureDelta", -1), ("url", "private")):
            bad = deepcopy(part)
            bad["comparison"]["walls"][self.walls[0]]["views"]["0"][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                paired.validate(bad, set(self.walls), {})
        for field, key in (("walls",self.walls[0]), ("frames","0")):
            bad = deepcopy(part)
            bad["comparison"][field]["unknown"] = bad["comparison"][field].pop(key)
            with self.assertRaises(ValueError):
                paired.validate(bad, set(self.walls), {})

    def test_panorama_heading_is_preserved(self):
        cam = survey.Panorama.__new__(survey.Panorama)
        cam.__dict__.update(vars(camera()))
        cam.w = 1024
        heading = cam.fwd.copy()
        image = np.full((512,1024,3), 100, np.uint8)
        test = paired.Comparison({0:"a",1:"b",2:"c"})
        test.measure({"id":"1"}, cam, image, scene(), visibility.Obstacles([]))
        np.testing.assert_array_equal(cam.fwd, heading)
        self.assertEqual([len(group) for group in test.legacy.values()], [1,1,1])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            test.measure({"id":"1"}, cam, image, scene(), visibility.Obstacles([]))
