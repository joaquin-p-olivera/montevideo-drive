from datetime import date
import unittest
from unittest.mock import patch

import numpy as np
import regional_adaptive as job
import regional_adaptive_views as views


BOUNDS = (574000, 6139000, 574346, 6139346)


def page(first=0, size=200):
    return {"data": [{"id": str(first+i)} for i in range(size)]}


class Inventory(unittest.TestCase):
    def test_only_saturated_branches_split(self):
        # Root and one quadrant are saturated. Each of four leaves returns
        # one old and one new ID. Adjacent boxes may return the same frame.
        pages = [page(), page(), page(0, 1), page(0, 1), page(0, 1)] + [page(199, 2)]*4
        with patch.object(views.survey, "fetch", side_effect=pages) as fetch:
            images, stats = views.inventory(BOUNDS, "test", 12)
        self.assertEqual(len(images), 201)
        self.assertEqual((fetch.call_count, stats["subdivisions"], stats["maxDepth"]), (9, 2, 2))
        self.assertEqual((stats["unresolved"], stats["duplicates"]), (0, 210))
        self.assertEqual(len({r.args[0] for r in fetch.call_args_list}), 9)

    def test_exhaustion_is_explicit_and_preserves_parent(self):
        with patch.object(views.survey, "fetch", return_value=page()):
            images, report = views.inventory(BOUNDS, "test", 3)
        self.assertEqual((len(images), report["pages"], report["unresolved"]), (200, 3, 10))
        with patch.object(views.survey, "fetch", return_value=page()):
            _, report = views.inventory(BOUNDS, "test", 30, depth=1)
        self.assertEqual((report["unresolved"], report["pages"]), (4, 5))

    def test_cursor_loop_is_bounded_and_not_exported(self):
        first = {**page(1, 1), "paging": {"next": "cursor"}}
        with patch.object(views.survey, "fetch", return_value=first):
            images, report = views.inventory(BOUNDS, "test", 8, depth=0)
        self.assertEqual((len(images), report["pages"], report["unresolved"]), (1, 2, 1))
        self.assertNotIn("cursor", str(report))

    def test_page_and_budget(self):
        with patch.object(views.survey, "fetch", side_effect=[{**page(), "paging": {"next": "cursor"}},
                                                             page(200, 4)]):
            images, report = views.inventory(BOUNDS, "test", 2)
        self.assertEqual((len(images), report["unresolved"]), (204, 0))
        with self.assertRaises(ValueError):
            views.inventory(BOUNDS, "test", 0)
        with patch.object(views.survey, "fetch", return_value={"data": [{"id":"invalid"}]}):
            with self.assertRaises(ValueError):
                views.inventory(BOUNDS, "test", 2)


def sample(k, x, day=date(2023, 1, 1)):
    return dict(id=str(k), xy=(x, 0), date=day, rotation=True, chroma=np.ones(3), rel=1., brick=.01)


class Recognition(unittest.TestCase):
    def test_material_requires_separate_consistent_positions(self):
        a, b = sample(1, 0), sample(2, 3)
        self.assertEqual(views.material([a,b], "plaster")["imageIds"], ["1", "2"])
        for other in (a, sample(2, 1), dict(b, rotation=False), dict(b, date=None),
                      dict(b, date=date(2024,1,1)), dict(b, brick=.8)):
            self.assertEqual(views.material([a,other], "plaster")["status"], "review")
        self.assertEqual(views.material([dict(a,brick=.4),dict(b,brick=.5)], "brick")["kind"], "brick")

    def test_independent_neural_votes_and_masks(self):
        y, x = np.indices((192,144))
        patch = np.stack((x, 192-y), axis=2), np.ones(x.shape, dtype=bool)
        image = np.zeros((192,144,3), np.uint8)
        def detect(frame):
            self.assertIs(frame, image)
            return [("window", .8, (8,20,35,51)), ("door", .8, (9,139,33,191)),
                    ("balcony", .8, (47,70,120,94))]
        hits = views.recognize({"wall":patch}, image, detect)["wall"]
        self.assertEqual({r["kind"] for r in hits}, {"door","window","balcony"})
        first = dict(sample(1,0), hits=hits)
        self.assertEqual(len(views.ai.consensus([first, dict(sample(2,3), hits=hits)])), 3)
        for other in (sample(2,.5), sample(1,3), sample(2,4,date(2024,1,1))):
            self.assertFalse(views.ai.consensus([first,dict(other,hits=hits)]))
        self.assertFalse(views.recognize({"a":patch,"b":patch}, image, detect))
        self.assertFalse(views.recognize({"a":(patch[0],~patch[1])}, image, detect))

    def test_detail_provenance(self):
        report = {"report": {"pairedWalls":0,"wallsWithHits":0,"inferences":0, "analyzed":2, "search": {"pages":2, "unresolved":1}, "truncated":True, "newSegments":1},
                  "walls":[{"wallId":"w","estimatedMaterial":"brick","sources":[{"imageId":"1"},{"imageId":"2"}]}],
                  "details":{"w":{"material":{"status":"candidate","kind":"brick","imageIds":["1","2"]}}}}
        job.validate_details(report, {"pageLimit":4, "aiFrames":0}, set())
        report["details"]["w"]["material"]["imageIds"][1] = "3"
        with self.assertRaises(ValueError):
            job.validate_details(report, {"pageLimit":4, "aiFrames":0}, set())

    def test_batch_boundaries(self):
        plan = {"batches": [["a","b"],["c"]]}
        self.assertEqual(job.select(plan,1,2), ["a","b","c"])
        for start, count in ((2,2), (0,1), (1,0)):
            with self.assertRaises(ValueError):
                job.select(plan,start,count)


class RevisitPipeline(unittest.TestCase):
    def test_two_calibrated_frames_to_sealed_receipt(self):
        survey = views.survey
        ends = np.array([[0.,0.], [5.,0.]])
        idx = np.array([0])
        segment = (0, *ends, np.array([0.,-1.]))
        scene = ((idx, ends[:1], ends[1:], np.array([[0.,-1.]])), [], [9], [0], None)
        sid, bid = "x0_y0", "building"
        tiles = {sid: {"bounds":BOUNDS,"buildingIds":[bid]}}
        owners = {bid: ({"owner":sid, "parcel":"1"}, views.box(0,0,5,5))}
        wid = survey.wall_key(bid, segment)
        plan = job.campaign.seal(dict(photoLimit=2, pageLimit=3, aiFrames=2, passes={sid:0}))
        front = dict(baseM=0, heightM=9, endpoints=ends.tolist(), reverseAlong=False)
        data = [{"id":i,"computed_compass_angle":0,"captured_at":1680000000000,"computed_rotation":[0,0,1]} for i in ("1","2")]
        image = np.ones((256,256,3), np.uint8)*150
        y, x = np.indices((192,144))
        mapped = np.stack((x,192-y),axis=2),np.ones_like(y,dtype=bool)
        def setup(obj, name, value):
            mock = patch.object(obj, name, return_value=value)
            mock.start()
            self.addCleanup(mock.stop)
        setup(survey, "context", ([bid], [segment], scene))
        setup(survey, "Terrain", None)
        setup(survey, "fetch", {"data":data})
        setup(views.revisit.world_grid, "tile_id", sid)
        setup(survey, "visible_candidates", {0})
        setup(survey, "stream_images", [(r,image) for r in data])
        setup(survey, "measure", [(0,np.ones(3),1.,50,.01)])
        def measure(cam, image, scene, blockers, stats, sites, *, retry):
            sites[0] = dict(projected=50, retained=50)
            stats.update(neutralFallback=1, projected=50, retained=50)
            return [(0,np.ones(3),1.,50,.01)]
        setup(views.visibility, "inventory", None)
        mock = patch.object(views.comparison.photometry, "measure", side_effect=measure)
        mock.start()
        self.addCleanup(mock.stop)
        setup(survey, "road_index", None)
        setup(survey, "frontage", "likely-street")
        setup(views, "projection", mapped)
        class Camera:
            def __init__(self, meta, *args):
                self.c = np.array([float(meta["id"])*3, -2., 2.])
        with patch.object(survey.photos, "Camera", Camera), \
             patch.object(survey, "location", side_effect=lambda item: (float(item["id"])*3, 0.)):
            part = views.scan(None, tiles, owners, sid, plan, "test", [], {wid}, set(), {wid:front},
                              lambda frame:[("balcony",.8,(47,70,120,94))])
        part = job.campaign.seal({"campaign":plan["revision"], **part})
        job.campaign.validate_part(part, plan, sid, owners)
        job.validate_details(part, plan, set())
        job.diagnostics.validate(part, set(), 1)
        self.assertEqual(part["report"]["diagnostics"]["photos"]["missingOnly"],2)
        self.assertEqual(part["details"][wid]["streetFacingCandidates"][0]["kind"], "balcony")
        self.assertEqual(part["details"][wid]["material"]["kind"], "plaster")
        self.assertEqual(part["report"]["newSegments"], 1)

    def test_action_command_line(self):
        import os
        from pathlib import Path
        import subprocess
        import tempfile
        root = Path(job.__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as tmp:
            shim = Path(tmp)/"python"
            shim.write_text('#!/bin/bash\nprintf "%s\\n" "$@"\n')
            shim.chmod(0o755)
            env = dict(os.environ, PATH=tmp+":"+os.environ["PATH"], REVISION="a"*64, LIMIT="24",
                       PAGES="48", FRAMES="12", FIRST="1", COUNT="2", OUT="data/out")
            for cmd in (["plan"], ["scan","--shard","3","--shards","4","--model","data/model","--resume"],
                        ["collect","--expected","revision"]):
                output = subprocess.check_output(["bash","pipeline/adaptive_survey.sh",*cmd],
                                                 env=env,cwd=root,text=True).splitlines()
                args = job.arguments(output[1:])
                self.assertEqual((args.action, args.cache, args.ai_frames), (cmd[0],Path("data/cache"),12))

    def test_budget_targets_shared_area_and_date(self):
        def vote(k, x, day=date(2023, 1, 1)):
            return dict(sample(k, x, day), mask=np.ones((48,48), dtype=bool))
        views_a = [vote(1,0), vote(2,4)]
        groups = {"one": views_a, "two":list(reversed(views_a)), "three":[vote(3,0),vote(4,3)],
                  "old":[vote(1,0), vote(5,7,date(2018,2,4))],
                  "same":[vote(1,0), vote(6,1)],
                  "small":[vote(1,0), dict(vote(7,4), mask=np.eye(48,dtype=bool))]}
        self.assertEqual(views.paired_frames(groups, 2), (["1","2"], {"one","two"}))
        self.assertEqual(views.paired_frames(groups, 4)[1], {"one","two","three"})
        self.assertEqual(views.paired_frames(groups, 0), ([],set()))
