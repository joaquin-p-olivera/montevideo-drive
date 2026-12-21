"""Exercise both real samplers on the same pixels, without network access."""
from copy import deepcopy
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree, box

import regional_adaptive as job
import regional_adaptive_comparison as paired
import regional_adaptive_review as review
from regional_adaptive_views import survey, visibility
from regional_world import GRID, encoded, read
from test_photometry import camera, render, scene, tree


class PairedSampling(unittest.TestCase):
    def scan(self, backgrounds=None, objects=(), empty=False, marginal=(), spacing=3, controls=None, rescue=False):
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
            cam.c[0] = i*spacing-1.5
            if marginal:
                image = np.full((512,512,3), 105, np.uint8)
                uv, _ = cam.project(paired.photometry.sample_points(1, cam, world))
                for x,y in uv[21 if i in marginal else 48:].astype(int):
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

        policy = {"pages": 48, "depth": 4}
        if rescue:
            policy.update(preflight=True, recovery="noVisibleTarget", retry=True)
            plan.update(initialLimit=2, search={"s":policy})
            for meta, _ in frames:
                meta["captured_at"] = 1680000000000
        if controls is not None:
            # Equal preview position, higher tie-break ID. Only the original
            # fails the preview. Its actual frame has no usable exposure.
            cameras["9"] = cameras["0"]
            frames.append((dict(frames[0][0], id="9"), np.zeros_like(frames[0][1])))
            policy.update(preflight=True, controlLimit=controls)
            plan["search"] = {"s": policy}
            setup(job.views.selection, "viable", side_effect=lambda item, *_: item["id"] != "9")
        by_id = {meta["id"]: (meta, image) for meta, image in frames}
        setup(survey, "context", return_value=(ids,segments,world))
        setup(survey, "Terrain", return_value=None)
        setup(survey, "fetch", return_value={"data":[meta for meta,img in frames]})
        setup(survey, "location", side_effect=lambda item: ((3. if item["id"] == "1" else 0.), -16.))
        setup(job.views.revisit.world_grid, "tile_id", return_value="s")
        setup(survey, "visible_candidates", return_value=set() if rescue else set(range(len(ids))))
        self.tile, self.owners = tile, owners
        stream = setup(survey, "stream_images", side_effect=lambda items, token: (by_id[item["id"]] for item in items))
        setup(survey.photos, "Camera", side_effect=lambda meta,*args: cameras[meta["id"]])
        setup(survey, "road_index", return_value=None)
        setup(survey, "frontage", return_value="likely-street")
        setup(visibility, "inventory", return_value=blockers)
        legacy = setup(survey, "measure", wraps=survey.measure)
        adaptive = setup(paired.photometry, "measure", wraps=paired.photometry.measure)
        part = job.views.scan(None, {"s":tile}, owners, "s", plan, "test", [], set(self.walls), set(), {}, None)
        expected = [] if empty else ["0", "1"]
        self.assertEqual([[m["id"] for m in call.args[0]] for call in stream.call_args_list],
                         [expected, ["9"]] if controls else [expected])
        self.assertEqual(legacy.call_count, len(expected))
        self.assertEqual(adaptive.call_count, len(expected) + bool(controls))
        for old,new in zip(legacy.call_args_list, adaptive.call_args_list):
            self.assertIs(old.args[1], new.args[1])
            self.assertIs(old.args[2], new.args[2])
        job.validate_diagnostics(part, set(), set(self.walls), policy, 2)
        self.assertNotIn(b"private-url", encoded(part))
        return part

    def test_rescue_uses_the_same_samplers_and_validates_replayed_frames(self):
        part = self.scan(rescue=True)
        stats = part["report"]["diagnostics"]["rescue"]
        self.assertEqual(stats["analyzedIds"], ["0", "1"])
        self.assertEqual(part["report"]["newSegments"], 3)
        self.assertEqual(part["report"]["diagnostics"]["photos"]["noVisibleTarget"], 0)
        policy = dict(preflight=True, recovery="noVisibleTarget", retry=True)
        for change in (dict(tested=97), dict(selected=3), dict(extraPairs=3), dict(analyzedIds=["0","9"])):
            altered = deepcopy(part)
            altered["report"]["diagnostics"]["rescue"].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                job.validate_diagnostics(altered, set(), set(self.walls), policy, 2)

    def test_no_anchor_skips_the_dense_grid_entirely(self):
        with patch.object(job.resampling.Frame, "run") as run:
            part = self.scan(marginal=(0,1))
        run.assert_not_called()
        self.assertEqual(part["resampling"], {})
        self.assertEqual(part["report"]["newSegments"], 3)
        self.assertNotIn(self.walls[1], part["details"])

    def test_retry_before_or_after_anchor_replays_and_publishes_once(self):
        for index in (0, 1):
            with self.subTest(index=index):
                part = self.scan(marginal=(index,))
                wid, key = self.walls[1], str(index)
                self.assertEqual(set(part["resampling"]), {wid})
                trial = part["resampling"][wid]
                self.assertEqual(trial["decision"], "measured")
                self.assertEqual(set(trial["views"]), {key})
                original = part["comparison"]["walls"][wid]
                self.assertEqual(original["adaptive"], "singleView")
                self.assertEqual(part["report"]["newSegments"], 4)
                self.assertIn(wid, part["details"])
                wall = next(w for w in part["walls"] if w["wallId"] == wid)
                self.assertEqual(wall["photos"], 2)
                self.assertEqual(wall["samples"], 48 + 41)
                self.assertEqual(wall["rgb"], [.78]*3)
                self.assertEqual(original["views"][key]["sites"]["retained"], 21)
                self.assertEqual(trial["views"][key]["sites"]["projected"], 165)
                self.assertEqual(trial["views"][key]["sites"]["retained"], 138)
                job.validate_diagnostics(json.loads(encoded(part)), set(), set(self.walls), {}, 2)
                self.doCleanups()
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"resampling.csv"
            sectors, retries = {"s":part["comparison"]}, {"s":part["resampling"]}
            totals = job.resampling.report(path, sectors, retries)
            with path.open() as stream:
                rows = list(csv.DictReader(stream))
            paired.write_csv(path, sectors, retries)
            with path.open() as stream:
                target = next(r for r in csv.DictReader(stream) if r["wallId"] == wid)
        self.assertEqual(totals["views"]["usable"], 1)
        self.assertEqual(totals["missing"]["gained"], 1)
        self.assertEqual([r["deficit"] for r in rows], ["1"])
        for row in (target, rows[0]):
            self.assertEqual((row["adaptive"], row["published"]), ("singleView", "measured"))

    def test_control_images_do_not_change_production_or_retry_evidence(self):
        base = self.scan(marginal=(0,), controls=0)
        self.doCleanups()
        part = self.scan(marginal=(0,), controls=1)
        pairs = part.pop("controls")
        self.assertEqual(encoded(base), encoded(part))
        self.assertEqual(len(pairs), 1)
        pair = pairs[0]
        self.assertEqual((pair["original"], pair["replacement"]), ("9", "0"))
        self.assertEqual(pair["targets"], sorted(self.walls))
        self.assertEqual(pair["frame"]["balance"], "poorReference")

    def test_recovered_color_survives_offline_publication(self):
        part = self.scan(marginal=(0,), controls=1)
        bounds = job.regional_fronts.tile_bounds(0,0)
        tile = dict(id="s", index=[0,0], bounds=bounds, origin=[*bounds[:2], 0])
        scene = SimpleNamespace(tiles=[tile], buildings=self.owners)
        geometry = [dict(id=w["buildingId"], excluded={}, fronts=[
            dict(wallId=w["wallId"], endpoints=w["endpoints"])]) for w in part["walls"]]
        prior = job.campaign.seal(dict(kind="regional-wall-observations", schemaVersion=1, crs=GRID["crs"],
                                       worldRevision="w", tiles=[{"tile":"s"}], buildings=[], walls=[]))
        plan = dict(batches=[["s"]], passes={"s":0}, search={"s":{"pages":48, "depth":4, "preflight":True, "controlLimit":1}}, aiFrames=0, pageLimit=48,
                    photoLimit=2, revision="p", historicalClippingReview=[])
        before = dict(tiles=[dict(id="s", fronts=4, measuredTints=0)], totals={"measuredTints":0})

        def build(world, revision, cache, output, observations):
            output.mkdir()
            with patch.object(job.regional_fronts, "cached", return_value=(deepcopy(geometry), True)):
                return job.regional_fronts.inventory(scene, revision, cache, output, observations)

        with TemporaryDirectory() as tmp, patch.object(job.regional_fronts, "build", side_effect=build):
            root = Path(tmp)
            args = SimpleNamespace(out=root/"out", world=None, index=root/"index", cache=root/"cache", revision="w")
            job.publish(args, plan, before, prior, self.owners, {"s":json.loads(encoded(part))}, {"s":set(self.walls)})
            self.assertEqual(read(args.out/"index/index.json")["totals"]["measuredTints"], 4)
            progress = review.sealed(args.out/"campaign.json")
            self.assertEqual(progress["totals"]["new"], 4)
            self.assertEqual(progress["pending"], [])
            self.assertEqual(progress["revision"], read(args.out/"details.json")["review"]["campaign"])
            audit = review.sealed(args.out/"controls.json")
            self.assertEqual(audit["comparison"], review.sealed(args.out/"comparison.json")["revision"])
            self.assertEqual(audit["summary"], read(args.out/"details.json")["review"]["controls"])
            self.assertEqual(audit["summary"]["missing"]["replacementOnly"], 3)
            self.assertEqual(audit["summary"]["missing"]["neither"], 1)
            with (args.out/"controls.csv").open() as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual(len(rows), 4)
            target = next(r for r in rows if r["wallId"] == self.walls[1])
            self.assertEqual(target["replacementDecision"], "singleView")
            self.assertEqual(target["originalStage"], "poorReference")
            saved = read(args.out/"resampling.json")
            self.assertEqual(saved["schemaVersion"], 2)
            self.assertEqual(saved["summary"]["missing"]["gained"], 1)
            self.assertEqual(saved["sectors"]["s"], part["resampling"])
            self.assertEqual(read(args.out/"observations.json")["walls"], part["walls"])

    def test_read_only_review_of_old_support_and_new_color_receipts(self):
        part = self.scan(marginal=(0,))
        wid = self.walls[1]
        paired = {"revision": "p", "sectors": {"s": part["comparison"]}}
        trials = {"schemaVersion": 2, "comparison": "p", "sectors": {"s": part["resampling"]}}
        targets = review.gains(paired, trials)
        self.assertEqual(targets, {"s": {wid: {"0", "1"}}})

        def recheck():
            return review.review_sector(None, {"s":self.tile}, self.owners, "s", targets["s"],
                                        part["comparison"], part["resampling"], "test")[wid]

        with patch.object(review, "metadata", side_effect=lambda key, token: {"id":key}):
            self.assertEqual(recheck(), "measured")
            trial = part["resampling"][wid]
            trial["votes"][0]["rel"] += .1
            self.assertEqual(recheck(), "changedVotes")
            trials["schemaVersion"] = 1
            del trial["votes"]
            self.assertEqual(review.gains(paired, trials), targets)
            self.assertEqual(recheck(), "measured")
            trial["views"]["0"]["duplicates"] += 1
            self.assertEqual(recheck(), "changedSupport")
            with patch.object(survey, "stream_images", return_value=["unavailable"]), self.assertRaises(ValueError):
                recheck()
        with self.assertRaises(ValueError):
            review.gains(paired, dict(trials, comparison="other"))

    def test_close_camera_stays_unpublished(self):
        part = self.scan(marginal=(0,), spacing=1)
        self.assertEqual(part["resampling"][self.walls[1]]["decision"], "cameraSpacing")
        self.assertFalse(part["details"])
        self.assertFalse(part["walls"])

    def test_reject_tampered_retry_votes_sources_and_output(self):
        part = self.scan(marginal=(0,))
        wid = self.walls[1]
        for change in ({"duplicates":100}, {"sites":{"projected":165,"retained":165}},
                       {"duplicates":False}):
            bad = deepcopy(part)
            bad["resampling"][wid]["views"]["0"].update(change)
            with self.assertRaises(ValueError):
                job.validate_diagnostics(bad, set(), set(self.walls), {}, 2)
        for change in ({"samples": 138}, {"chroma": [1,2,3]}, {"brick": float("nan")},
                       {"rel": 0.5}, {"xy": [0,0]}, {"id": "1"}, {"url": "private"}):
            bad = deepcopy(part)
            bad["resampling"][wid]["votes"][1].update(change)
            with self.assertRaises(ValueError):
                job.validate_diagnostics(bad, set(), set(self.walls), {}, 2)
        for field in ("rgb", "tintSRGB", "confidence", "sources", "samples"):
            bad = deepcopy(part)
            next(w for w in bad["walls"] if w["wallId"] == wid)[field] = None
            with self.assertRaises(ValueError):
                job.validate_diagnostics(bad, set(), set(self.walls), {}, 2)
        del part["resampling"][wid]["views"]["0"]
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
