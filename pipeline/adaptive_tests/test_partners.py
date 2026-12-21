"""Offline acquisition, attribution and replay of complementary cameras."""
from copy import deepcopy
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

import regional_adaptive as job
import regional_adaptive_partners as partners
from regional_adaptive_views import survey, visibility
from regional_world import GRID, encoded, read
from test_photometry import camera, render, scene
from test_recovery import DAY, STAMP


class SecondCamera(unittest.TestCase):
    def scan(self, mode="normal"):
        world = scene()
        ids = ["left", "center", "right"]
        self.owners = {bid: (dict(owner="s", parcel="1"), poly) for bid,poly in zip(ids, world[1])}
        self.walls = [survey.wall_key(bid, seg) for bid,seg in zip(ids, zip(*world[0]))]
        tile = {"bounds": (-20,-30,20,20), "buildingIds": ids}
        policy = {"pages":48, "depth":4, "preflight":True, "controlLimit":1, "partnerLimit":1}
        self.plan = dict(batches=[["s"]], passes={"s":0}, search={"s":policy}, aiFrames=0, pageLimit=48,
                         initialLimit=2, photoLimit=3, revision="p", historicalClippingReview=[])
        cams, frames = {}, {}
        # The ordinary allocator prefers 9 and 1. Preflight swaps 9 for 0.
        # The calibrated frame 0 has no reference. Only 2 can rescue camera 1.
        for key,x in [("0",-1.5), ("1",1.5), ("2",-1.25), ("9",-1.5), ("8",-3.)]:
            cam = camera()
            cam.c[0] = x
            cams[key] = cam
            meta = dict(id=key, computed_compass_angle=0, captured_at=STAMP, thumb_1024_url="private")
            image = render(cam, world)
            if key == "0" or (key == "2" and mode == "blank"):
                image.fill(0)
            frames[key] = meta, image

        def setup(obj, name, **kwargs):
            mock = patch.object(obj, name, **kwargs)
            self.addCleanup(mock.stop)
            return mock.start()

        def stream(items, token):
            for item in items:
                key = item["id"]
                if key == "2" and mode == "unavailable":
                    yield "network"
                else:
                    yield frames[key]

        def preview(item, *args):
            # Camera 2 passes the single-wall tests, but not the first swap.
            return item["id"] != "9" and (item["id"] != "2" or len(args[-1]) == 1)

        setup(survey, "context", return_value=(ids,list(zip(*world[0])),world))
        setup(survey, "Terrain", return_value=None)
        setup(survey, "fetch", return_value={"data":[v[0] for v in frames.values()]})
        setup(survey, "location", side_effect=lambda m: tuple(cams[m["id"]].c[:2]))
        setup(job.views.revisit.world_grid, "tile_id", return_value="s")
        setup(job.views.revisit, "pair_support", return_value={})
        setup(survey, "visible_candidates", return_value=set(range(3)))
        setup(job.views.selection, "viable", side_effect=preview)
        calls = setup(survey, "stream_images", side_effect=stream)
        setup(survey.photos, "Camera", side_effect=lambda meta,*args: cams[meta["id"]])
        setup(survey, "road_index", return_value=None)
        setup(survey, "frontage", return_value="likely-street")
        setup(visibility, "inventory", return_value=visibility.Obstacles([]))
        part = job.views.scan(None, {"s":tile}, self.owners, "s", self.plan, "test", [],
                              set(self.walls), {"8"}, {}, None)
        self.assertEqual([[m["id"] for m in c.args[0]] for c in calls.call_args_list], [["0","1"],["9"],["2"]])
        self.assertNotIn(b"private", encoded(part))
        saved = job.campaign.seal(dict(campaign="p", **json.loads(encoded(part))))
        job.campaign.validate_part(saved, self.plan, "s", self.owners)
        job.validate_diagnostics(saved, set(), set(self.walls), policy, 3, {"8"})
        return saved

    def test_shared_view_recovers_three_walls_without_changing_control(self):
        part = self.scan()
        self.assertEqual(set(part["details"]), set(self.walls))
        self.assertEqual(part["report"]["analyzedIds"], ["0","1","2"])
        self.assertEqual(part["report"]["newSegments"], 3)
        self.assertEqual(set(part["comparison"]["frames"]), {"0","1"})
        self.assertEqual({w["adaptive"] for w in part["comparison"]["walls"].values()}, {"singleView"})
        self.assertEqual(part["controls"][0]["original"], "9")
        for wall in part["walls"]:
            self.assertEqual([s["imageId"] for s in wall["sources"]], ["1","2"])
            self.assertEqual(wall["confidence"], "limited")
        bounds = job.regional_fronts.tile_bounds(0,0)
        tile = dict(id="s", index=[0,0], bounds=bounds, origin=[*bounds[:2], 0])
        scene_data = SimpleNamespace(tiles=[tile], buildings=self.owners)
        geometry = [dict(id=w["buildingId"], excluded={}, fronts=[
            dict(wallId=w["wallId"], endpoints=w["endpoints"])]) for w in part["walls"]]
        prior = job.campaign.seal(dict(kind="regional-wall-observations", schemaVersion=1, crs=GRID["crs"],
                                       worldRevision="w", tiles=[{"tile":"s"}], buildings=[], walls=[],
                                       revisitHistory=["8"]))
        before = dict(tiles=[dict(id="s", fronts=3, measuredTints=0)], totals={"measuredTints":0})

        def build(world, revision, cache, output, observations):
            output.mkdir()
            with patch.object(job.regional_fronts, "cached", return_value=(deepcopy(geometry), True)):
                return job.regional_fronts.inventory(scene_data, revision, cache, output, observations)

        with TemporaryDirectory() as tmp, patch.object(job.regional_fronts, "build", side_effect=build):
            root = Path(tmp)
            args = SimpleNamespace(out=root/"out", world=None, index=root/"index", cache=root/"cache", revision="w")
            job.publish(args, self.plan, before, prior, self.owners, {"s":part}, {"s":set(self.walls)})
            audit = job.series.sealed(args.out/"partners.json")
            self.assertEqual(audit["resampling"], job.series.sealed(args.out/"resampling.json")["revision"])
            self.assertEqual(audit["summary"], dict(eligible=3, attempted=1, analyzed=1, recovered=3, outcomes={"measured":3}))
            self.assertEqual(job.revisit.excluded_images(read(args.out/"observations.json")), set("0128"))
            with (args.out/"comparison.csv").open() as stream:
                self.assertEqual({r["published"] for r in csv.DictReader(stream)}, {"measured"})
            with (args.out/"partners.csv").open() as stream:
                self.assertEqual([float(r["baselineM"]) for r in csv.DictReader(stream)], [2.75]*3)

    def test_dense_retry_keeps_its_own_verdict_before_recovery(self):
        part = self.scan()
        wid = self.walls[0]
        # Replay an unsuccessful dense retry at the same grid resolution.
        base = part["comparison"]
        base["frames"]["0"]["balance"] = "neutralFallback"
        sites = dict(projected=48, retained=21, shadow=27)
        base["walls"][wid]["views"]["0"] = dict(legacy=0, adaptive=0, sites=sites)
        stats = part["report"]["diagnostics"]["photometry"]
        stats["poorReference"] -= 1
        stats["neutralFallback"] = stats.get("neutralFallback", 0) + 1
        for k,v in sites.items():
            stats[k] = stats.get(k, 0) + v
        votes = part["partners"]["walls"][wid]["votes"]
        part["resampling"][wid] = dict(views={"0":dict(duplicates=0,sites=dict(projected=48))},
                                       decision="singleView", votes=deepcopy(votes[:1]))
        job.validate_diagnostics(part, set(), set(self.walls), self.plan["search"]["s"], 3)
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"retry.csv"
            summary = job.resampling.report(path, {"s":base}, {"s":part["resampling"]},
                                            {"s":partners.decisions(part["partners"])})
            with path.open() as stream:
                row = next(csv.DictReader(stream))
        self.assertEqual(summary["missing"]["gained"], 0)
        self.assertEqual((row["afterRetry"], row["published"]), ("singleView", "measured"))
        part["resampling"][wid]["votes"][0]["rel"] += 0.1
        with self.assertRaisesRegex(ValueError, "retry anchor"):
            job.validate_diagnostics(part, set(), set(self.walls), self.plan["search"]["s"], 3)

    def test_no_support_and_failed_transfer_are_distinct(self):
        for mode, reason, n in [("unavailable","unavailable",2), ("blank","noSupport",3)]:
            part = self.scan(mode)
            self.assertEqual(part["report"]["selected"], 3)
            self.assertEqual(part["report"]["analyzed"], n)
            self.assertEqual(part["report"]["newSegments"], 0)
            self.assertEqual({r["status"] for r in part["partners"]["walls"].values()}, {reason})
            self.doCleanups()

    def test_reject_tampering_and_history_on_resume(self):
        saved = self.scan()
        for change in ("history", "vote", "baseline", "targets", "anchor", "status", "color", "extra"):
            part = deepcopy(saved)
            data = part["partners"]
            row = data["walls"][self.walls[0]]
            if change == "vote":
                row["votes"][1]["samples"] += 1
            elif change == "baseline":
                row["votes"][1]["xy"] = [0,0]
            elif change == "targets":
                data["walls"].pop(self.walls[0])
            elif change == "anchor":
                row["anchor"] = "0"
            elif change == "status":
                row["status"] = "colorRejected"
            elif change == "color":
                part["walls"][0]["rgb"][0] = 0.
            elif change == "extra":
                data["frames"]["7"] = None
            with self.subTest(change=change), self.assertRaises(ValueError):
                job.validate_diagnostics(part, set(), set(self.walls), self.plan["search"]["s"], 3,
                                         {"2"} if change == "history" else set())


class PartnerSelection(unittest.TestCase):
    def test_limits_and_empty_search(self):
        for limit in (-1, 9, True):
            with self.subTest(limit=limit), self.assertRaisesRegex(ValueError, "partner budget"):
                job.queue(None, None, None, None, 24, 96, 12, 4, limit)
        with patch.object(survey, "stream_images") as stream:
            data = partners.acquire({0:"a", 1:"b"}, {0:[{}], 1:[{},{}]},
                                    {"a":{"decision":"colorRejected"}}, {}, None, {}, (None,None,None),
                                    set(), 4, "test", None, None)
        stream.assert_not_called()
        self.assertEqual(data, {"frames":{}, "walls":{}})

    def test_independence_obstacles_order_and_hard_cap(self):
        day = partners.recovery.capture_day(STAMP)
        anchors = {i:dict(date=day, xy=(0,0)) for i in range(3)}
        positions = {"1":(1.99,0), "2":(2,0), "3":(9,0), "4":(6,0), "5":(3,0), "6":(5,0)}
        trace = SimpleNamespace(positions=positions, dates=dict.fromkeys(positions,day))
        trace.dates["2"] = partners.recovery.capture_day(STAMP+90*DAY)
        trace.dates["3"] = partners.recovery.capture_day(STAMP+91*DAY)
        trace.dates["4"] = None
        visible = {k:{0,1,2} for k in positions}
        visible["5"] = {0}
        for order in (visible, dict(reversed(visible.items()))):
            rows = {k:{} for k in anchors}
            with patch.object(job.views.selection, "viable", side_effect=lambda key,*args: args[-1] != {1}) as test:
                chosen = partners.choose(anchors, order, trace, {k:k for k in positions},
                                         (None,None,None), {"6"}, 1, rows)
            self.assertEqual(chosen, {"2":[0,2]})
            self.assertEqual(rows[1]["status"], "previewFailed")
            self.assertEqual({call.args[0] for call in test.call_args_list}, {"2"})
        with patch.object(job.views.selection, "viable", return_value=False) as test:
            dense = dict.fromkeys(map(str,range(100)), {0})
            trace = SimpleNamespace(positions=dict.fromkeys(dense,(3,0)), dates=dict.fromkeys(dense,day))
            self.assertFalse(partners.choose(anchors, dense, trace, dense, (None,None,None), set(), 1, rows))
            self.assertEqual(test.call_count, 16)

    def test_bad_spacing_date_and_color_never_relax_the_estimator(self):
        vote = dict(id="1", xy=[0,0], chroma=[1.,1.,1.], rel=1., captured_at=STAMP,
                    brick=.01, samples=40, rotation=True)
        other = dict(vote, id="2", xy=[2,0])
        self.assertEqual(partners.verdict([vote,other])[0], "measured")
        for change in (dict(xy=[1.99,0]), dict(captured_at=None), dict(captured_at=STAMP-91*DAY)):
            self.assertEqual(partners.verdict([vote,dict(other,**change)]), ("incompatible",None))
        self.assertEqual(partners.verdict([vote,dict(other,chroma=[1.2,1.,.8])]), ("colorRejected",None))
