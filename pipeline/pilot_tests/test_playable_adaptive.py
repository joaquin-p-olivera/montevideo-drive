"""Adaptive street follow-ups, source triage and immutable evidence."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from regional_campaign import atomic, seal
from regional_mapillary import summarize
import regional_playable_adaptive as adaptive
from regional_playable_survey import apply_sector, archive, completed_survey, load, run
from regional_world import digest, encoded


def sample(k):
    return dict(id=str(k), rotation=True, captured_at=1690000000000, samples=40, xy=(k*3., 0.),
                chroma=np.ones(3), rel=1., brick=.01)


class Adaptive(TestCase):
    def setUp(self):
        self.key = "x0_y0"
        self.tile = dict(id=self.key, bounds=[570000, 6130000, 570256, 6130256], buildingIds=["b"],
                         assets={k: {"path": k} for k in ("buildings", "streets", "terrain")})
        self.tiles = {self.key: self.tile}
        ends = [[0., 0.], [5., 0.]]
        self.wid = digest(encoded(["b", ends]))[:24]
        self.wall = dict(summarize([sample(1), sample(2)]), buildingId="b", wallId=self.wid,
                         endpoints=ends, frontage="likely-street")
        self.history = dict(walls={self.key: [self.wall]}, used=["1", "2"], revision="first")
        self.rows = [dict(wall=self.wid, building="b", source="procedural")]

    def select(self, follow, limit, labels, hits, pages):
        n = len(labels)
        focus = np.arange(n), np.zeros((n, 2)), np.ones((n, 2)), np.ones((n, 2))
        with patch("regional_mapillary.fetch", side_effect=pages) as fetch, \
             patch("regional_mapillary.location", side_effect=lambda item: (3*int(item["id"]), 0)), \
             patch("regional_revisit_views.world_grid.tile_id", return_value=self.key), \
             patch("regional_mapillary.visible_candidates", side_effect=lambda item, *_: hits.get(item["id"], set())):
            result = follow.select(self.tile["bounds"], "stub", {"1", "2"}, self.tiles, focus, None, limit, labels)
        self.assertEqual(follow.search["pages"], fetch.call_count)
        return result

    def evidence(self, *, shift=0, limit=3):
        f = adaptive.FollowUp(self.history, self.key)
        page = dict(data=[dict(id=str(k), computed_compass_angle=0, captured_at=1690000000000) for k in range(1, 6)])
        images, full, keys, _ = self.select(f, limit, {0: self.wid}, {str(k): {0} for k in range(1, 6)}, [page])
        self.assertEqual(keys, ["3", "4", "5"] if limit == 3 else [])
        observations = {0: [sample(int(i)) for i in keys]}
        if shift:
            observations[0][0]["chroma"][1] += shift
        f.assess(observations, keys, keys)
        self.assertFalse(observations)
        return dict(tile=self.key, selected=len(keys), selectedIds=keys, analyzed=len(keys), analyzedIds=keys,
                    truncated=full, inventory=len(images), newSegments=0, **f.report(observations, []))

    def test_duplicate_pages_subdivide_and_keep_parents_under_a_hard_limit(self):
        page = dict(data=[dict(id=str(k), computed_compass_angle=0) for k in range(200)])
        f = adaptive.FollowUp({}, self.key)
        images, full, keys, _ = self.select(f, 4, {0: "wall"}, {}, [page]*24)
        self.assertTrue(full)
        self.assertEqual((len(images), keys, f.search["pages"], f.search["duplicates"]), (200, [], 24, 4600))
        self.assertGreater(f.search["maxDepth"], 1)
        f.assess({}, keys, keys)
        reasons = f.report({}, [])["reasons"]
        self.assertEqual(adaptive.action(reasons["wall"], f.search), "continueSearch")
        paths = ["01", "22"]
        follow = adaptive.FollowUp(dict(frontiers={self.key: paths}), self.key)
        self.select(follow, 4, {0: "wall"}, {}, [dict(data=[])]*2)
        self.assertEqual(follow.search["frontier"], [])
        self.assertEqual(adaptive.action("emptyInventory", follow.search), "continueSearch")

    def test_shared_views_cover_more_pending_walls_and_isolate_budget_deferrals(self):
        f = adaptive.FollowUp({}, self.key)
        labels = dict(enumerate(["a", "b", "c", "d"]))
        hits = {"3": {0, 1}, "4": {0, 1}, "5": {2}, "6": {2}}
        page = dict(data=[dict(id=k, computed_compass_angle=0) for k in hits])
        _, _, keys, n = self.select(f, 2, labels, hits, [page])
        self.assertEqual((keys, n), (["3", "4"], 2))
        f.assess({}, keys, keys)
        stats = f.report({}, [])
        self.assertEqual(stats["reasons"], dict(a="noSamples", b="noSamples", c="notSelected", d="noVisibleView"))
        result = adaptive.review({self.key: dict(stats, truncated=False)}, self.tiles)
        self.assertEqual(result["zones"][0]["walls"], {"noVisibleView": ["d"]})
        feature, = adaptive.source_map(result["zones"], self.tiles)["features"]
        self.assertEqual(feature["properties"]["candidates"], 1)
        self.assertEqual(feature["properties"]["noVisibleView"], 1)
        ring, = feature["geometry"]["coordinates"]
        self.assertEqual(ring[0], ring[-1])
        self.assertTrue(all(-57 < lon < -55 and -36 < lat < -34 for lon, lat in ring))
        self.assertEqual(result["totals"]["decisions"], dict(retry=1, review=2, complementary=1))

    def test_confirm_only_new_consistent_triples_and_revalidate_after_resume(self):
        good = self.evidence()
        adaptive.validate(good, {}, self.history, [])
        self.assertEqual(good["reasons"], {self.wid: "confirmed"})
        for change in (dict(analyzedIds=["3", "4"]), dict(reasons={}), dict(truncated=True),
                       dict(search=dict(good["search"], pages=25))):
            with self.assertRaises(ValueError):
                adaptive.validate(dict(good, **change), {}, self.history, [])
        for args, reason in [(dict(shift=.1), "chromaRange"), (dict(limit=2), "notSelected")]:
            rejected = self.evidence(**args)
            adaptive.validate(rejected, {}, self.history, [])
            self.assertEqual(rejected["reasons"][self.wid], reason)
            self.assertFalse(rejected["checks"])
        history = dict(self.history, checks=good["checks"], used=["1", "2", "3", "4", "5"])
        adaptive.validate_history(history, self.tiles)
        self.assertFalse(adaptive.pending(history, self.key))
        with self.assertRaises(ValueError):
            adaptive.validate_history(dict(history, used=["1", "2"]), self.tiles)
        bad = deepcopy(history)
        bad["checks"][self.wid][0]["id"] = "1"
        with self.assertRaises(ValueError):
            adaptive.validate_history(bad, self.tiles)

    def test_check_only_sector_replay_keeps_the_original_color_and_no_second_charge(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            manifest = seal(dict(kind="regional-integration"))
            rev = manifest["revision"]
            atomic(p/"integration.json", manifest)
            atomic(p/"report.json", seal(dict(kind="street-visibility", integration=rev, batches=[],
                   sectors=[dict(id=self.key, targets=0)], totals=dict(targets=0), surveyHistory=self.history)))
            atomic(p/"simulation"/(self.key+".json"), dict(buildings=[]))
            world = dict(tiles=[self.tile])
            with patch("regional_playable_survey.catalog", return_value=(world, {}, world)), \
                 patch("regional_playable_survey.checked", side_effect=lambda root, manifest, name: root/name), \
                 patch("regional_playable_survey.measure", return_value=(self.evidence(), [], [])) as measure:
                run(p, rev, p, p/"new", 3, "stub")
                run(p, rev, p, p/"again", 3, "stub", resume=p/"new")
                measure.assert_called_once()
            self.assertFalse(load(p/"again/complementary.json")["zones"])
            archive(p/"again", p/"bundle.gz")
            report = completed_survey(p/"bundle.gz", rev, self.tiles)
            used = set(self.history["used"])
            apply_sector(p/"bundle.gz", report, self.key, self.rows, used)
            self.assertEqual(used, {"1", "2", "3", "4", "5"})
            self.assertEqual(self.rows[0]["survey"], self.wall)
            self.assertTrue(self.rows[0]["corroborated"])
