import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

import regional_adaptive as job
import regional_adaptive_campaign as series
import regional_revisit_views as views


def plan(batches, passes):
    return job.campaign.seal(dict(kind="adaptive-revisit", worldRevision="world", batches=batches,
                                  passes=passes, owners=[dict(id=s) for group in batches for s in group],
                                  search={s: {} for s in passes}, photoLimit=24))


class Campaign(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.old = plan([["a","b"], ["c"], ["d"]], dict.fromkeys("abcd", 2))
        self.index = dict(revision="i", totals=dict(fronts=15, measuredTints=5))
        self.publish(self.old, "ab", 2, legacy=True)

    def publish(self, previous, done, count, legacy=False):
        passes = {s: 3 if s in done else 2 for s in "abcd"}
        self.current = plan([["a","d"], ["c","b"]], passes)
        self.prior = dict(revision="p", tiles=[
            dict(tile=s, adaptivePass=n, analyzedIds=["1", s], analyzed=2, newSegments=1,
                 confirmedColors=0, truncated=False, diagnostics={"photos":{"noTargetSamples":1}, "missing":{}})
            for s,n in passes.items()])
        review = dict(plan=previous["revision"], index="i", processed=count)
        if not legacy:
            progress = series.report(previous, self.prior, self.index)
            job.campaign.atomic(self.folder/"campaign.json", progress)
            review["campaign"] = progress["revision"]
        job.campaign.atomic(self.folder/"queue.json", previous)
        job.campaign.atomic(self.folder/"details.json", job.campaign.seal(dict(review=review)))

    def resume(self):
        return series.resume(self.folder, self.current, self.prior, self.index)

    def test_migrate_then_continue_without_reordering_or_repeating(self):
        second = self.resume()
        self.assertEqual(second["batchNumbers"], [2,3])
        self.assertEqual(job.select(second, 1, "all"), ["c","d"])
        self.assertEqual(second["search"], {"c":{}, "d":{}})
        self.publish(second, "abc", 1)
        third = self.resume()
        self.assertEqual(third["batchNumbers"], [3])
        self.assertEqual(job.select(third, 1, 1), ["d"])
        self.publish(third, "abcd", 1)
        progress = series.report(third, self.prior, self.index)
        self.assertEqual(progress["totals"]["analyzed"], 8)
        self.assertEqual(progress["totals"]["noSamples"], 4)
        self.assertEqual(progress["distinctImages"], 5)
        self.assertIn("0 lotes pendientes", series.markdown(progress))
        with self.assertRaisesRegex(ValueError, "complete"):
            self.resume()

    def test_out_of_order_whole_batches_keep_original_numbers(self):
        self.publish(self.old, "c", 1)
        self.assertEqual(self.resume()["batchNumbers"], [1,3])

    def test_partial_repeated_duplicate_and_unrelated_sectors_are_rejected(self):
        cycle = series.origin(self.old)
        for passes in (dict(a=3,b=2,c=2,d=2), dict(a=4,b=4,c=2,d=2), dict(a=2,b=2,c=2,d=2,e=3)):
            with self.assertRaises(ValueError):
                series.split(cycle, passes)
        with self.assertRaises(ValueError):
            series.split(dict(cycle, batches=[["a"],["a"]]), self.old["passes"])

    def test_invalid_report_and_wrong_world_are_rejected(self):
        with self.assertRaises(ValueError):
            series.resume(self.folder, dict(self.current, worldRevision="bad"), self.prior, self.index)
        self.publish(self.resume(), "abc", 1)
        job.campaign.atomic(self.folder/"campaign.json", job.campaign.seal({}))
        with self.assertRaises(ValueError):
            self.resume()

    def test_scan_interruption_preserves_saved_sectors_and_blocks_partial_collect(self):
        root = self.folder
        args = job.arguments(["scan", "--count","all","--revision","world"] +
                             [v for key in ("world","state","cache","out","observations","index")
                              for v in ("--"+key, str(root/key))])
        job.campaign.atomic(args.world/"world.json", {"tiles":[]})
        job.campaign.atomic(args.observations, {"walls":[],"tiles":[]})
        targets = dict.fromkeys("abcd", set())
        for obj, key, result in [(job.regional_archive,"verify_world",None), (job.regional_facades,"owned",{}),
                                 (job.survey,"previous",{}), (job,"queue",(self.index,self.old,targets)),
                                 (job,"load_fronts",{}), (job,"validate_details",None),
                                 (job,"validate_diagnostics",None)]:
            mock = patch.object(obj, key, return_value=result)
            mock.start()
            self.addCleanup(mock.stop)
        attempts = []

        def measure(root, tiles, owners, sid, *args):
            attempts.append(sid)
            if sid=="b" and attempts.count(sid)==1:
                raise OSError("interrupted")
            return dict(walls=[], buildings=[], report=dict(tile=sid, analyzed=0, selected=0, skipped={},
                                                           acceptedSegments=0, matchedBuildings=0, newSegments=0))

        with patch.object(job.views, "scan", side_effect=measure), patch.dict(os.environ, MAPILLARY_ACCESS_TOKEN="test"):
            with self.assertRaisesRegex(ValueError, "Incomplete owners"):
                job.run(args)
            args.action = "collect"
            with self.assertRaisesRegex(ValueError, "Incomplete checkpoints"):
                job.run(args)
            args.action, args.resume = "scan", True
            os.environ["MAPILLARY_ACCESS_TOKEN"] = "test"
            job.run(args)
            self.assertEqual(attempts, list("abcdb"))
            args.action = "collect"
            with patch.object(job, "publish") as publish:
                job.run(args)
                self.assertEqual(set(publish.call_args.args[-2]), set("abcd"))


class Support(unittest.TestCase):
    def test_geometry_and_date_break_ties_without_defeating_pair_coverage(self):
        xy = dict(a=(-2,-10), b=(2,-10), c=(20,-30), d=(2,-10))
        images = {k:dict(computed_compass_angle=0, captured_at=1000) for k in xy}
        images["d"]["captured_at"] = 1680000000000
        targets = (np.array([7]),np.array([[-2,0]]),np.array([[2,0]]),np.array([[0,-1]]))
        walls = {k:{7} for k in xy}
        pairs = views.pair_options(xy, walls)
        scores = views.pair_support(xy, images, pairs, targets, walls)
        self.assertEqual(views.choose_pairs(xy,pairs,2,support=scores), (["a","d"],1))
        pairs["a","c"].add(8)
        self.assertEqual(views.choose_pairs(xy,pairs,2,support=scores), (["a","c"],2))

    def test_tie_break_keeps_the_control_if_later_pairs_would_be_lost(self):
        # The distant cameras share a view with a third camera. Under a three
        # frame cap the two near cameras alone would strand the second wall.
        xy = dict(a=(-2,-10), b=(2,-10), c=(-8,-25), d=(8,-25))
        hits = dict(a={7}, b={7}, c={7,8}, d={8})
        targets = (np.array([7,8]), np.array([[-2.,0], [2.,0]]),
                   np.array([[2.,0],[6.,0]]), np.array([[0.,-1],[0.,-1]]))
        images = {k:dict(key=k, computed_compass_angle=0) for k in xy}
        with patch.object(views.survey, "location", side_effect=lambda i:xy[i["key"]]), \
             patch.object(views.world_grid, "tile_id", return_value="s"), \
             patch.object(views.survey, "visible_candidates", side_effect=lambda i,*_:hits[i["key"]]):
            def pick(limit, prefer):
                return views.select(images, set(), {"s"}, targets, None, limit, prefer_support=prefer)
            self.assertEqual(pick(2, True), (["a","b"],1))
            self.assertNotEqual(pick(2, False), pick(2, True))
            self.assertEqual(pick(3, True), pick(3, False))
            self.assertEqual(pick(3, True)[1], 2)
