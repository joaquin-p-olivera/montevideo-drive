"""Offline recovery tests with synthetic Graph pages, cameras and sealed campaigns."""
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

import regional_adaptive as job
import regional_adaptive_gaps as gaps
import regional_adaptive_selection as selection
import regional_adaptive_sources as sources
from regional_adaptive_views import inventory, split
from test_adaptive import BOUNDS, page
from test_selection import photo, scene, visibility


def snapshot():
    reports, tiles = [], []
    for i in range(15):
        sid = f"x{i}_y0"
        reports.append(dict(tile=sid, selected=0, analyzed=0, truncated=False, inventory=0,
                            adaptivePass=2, search={"unresolved": 0}, diagnostics={"photos": {}}))
        tiles.append(dict(id=sid, measuredTints=0, missingPhotos=20-i))
    reports[0].update(truncated=True, search=dict(unresolved=2))
    reports[1].update(truncated=True, search=dict(unresolved=2, frontier=["01", "32"]))
    reports[2].update(inventory=4, diagnostics={"photos": {"noVisibleTarget": 4}})
    reports[3].update(inventory=1, diagnostics={"photos": {"notSelected": 1}})
    reports[4].update(inventory=1, selected=1)
    reports[5].update(inventory=1, selected=1, analyzed=1, diagnostics={"photos": {"noTargetSamples": 1}})
    reports[6].update(inventory=1, selected=1, analyzed=1)
    tiles[6].update(measuredTints=2)
    ids = [r["tile"] for r in reports]
    queue = job.campaign.seal(dict(kind="adaptive-revisit", worldRevision="w", passes=dict.fromkeys(ids, 2),
                                   search={s: dict(depth=4, pages=48) for s in ids},
                                   owners=[dict(id=s) for s in ids]))
    return queue, dict(revision="i", tiles=tiles, totals={}), dict(revision="o", tiles=reports)


class GapCampaign(unittest.TestCase):
    def test_filter_rank_bounds_and_source_audit(self):
        plan, index, obs = snapshot()
        recovery = gaps.restrict(plan, index, obs)
        self.assertEqual(list(map(len, recovery["batches"])), [12, 2])
        self.assertEqual(recovery["batches"][0][:2], ["x0_y0", "x1_y0"])
        self.assertNotIn("x6_y0", recovery["search"])
        self.assertEqual(recovery["search"]["x0_y0"]["windows"], list("0123"))
        self.assertEqual(recovery["search"]["x1_y0"]["windows"], ["01", "32"])
        self.assertNotIn("windows", plan["search"]["x0_y0"])
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            revision = gaps.export(folder, recovery, index, obs)
            report = job.series.sealed(folder/"gaps.json")
            self.assertEqual(report["revision"], revision)
            self.assertEqual(report["summary"]["reviewSources"], 10)
            self.assertEqual(report["summary"]["unresolved"], 4)
            self.assertEqual(sources.candidates(report)[:2], ["x2_y0", "x3_y0"])
            with (folder/"gaps.csv").open() as file:
                rows = list(csv.DictReader(file))
            self.assertEqual(len(rows), 14)
            geo = job.read(folder/"gaps.geojson")
            self.assertEqual(geo["revision"], revision)
            self.assertEqual([feature["properties"] for feature in geo["features"]], report["sectors"])
            for feature in geo["features"]:
                ring, = feature["geometry"]["coordinates"]
                self.assertEqual(ring[0], ring[-1])
            self.assertTrue(all(float(r["west"]) < float(r["east"]) < 0 for r in rows))
            self.assertEqual(sources.candidates({"review":{"noSelections":["a","a"]}}), ["a"])

    def test_resume_keeps_only_the_unfinished_original_recovery_owners(self):
        current, index, obs = snapshot()
        plan = gaps.restrict(current, index, obs)
        current = dict(current, passes=current["passes"].copy())
        for row in obs["tiles"]:
            if row["tile"] in plan["batches"][0]:
                row.update(adaptivePass=3, newSegments=0, confirmedColors=0, analyzedIds=[])
                row["diagnostics"]["missing"] = {}
                current["passes"][row["tile"]] = 3
        progress = job.series.report(plan, obs, index)
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            job.campaign.atomic(folder/"queue.json", plan)
            job.campaign.atomic(folder/"campaign.json", progress)
            review = dict(plan=plan["revision"], index="i", campaign=progress["revision"], processed=12)
            job.campaign.atomic(folder/"details.json", job.campaign.seal(dict(review=review)))
            resumed = job.series.resume(folder, current, obs, index)
            self.assertTrue(resumed["recovery"])
            next_plan = gaps.restrict(resumed, index, obs, continuing=True)
            self.assertEqual(next_plan["batchNumbers"], [2])
            self.assertEqual(next_plan["batches"], plan["batches"][1:])
            self.assertEqual(next_plan["search"], {s:plan["search"][s] for s in plan["batches"][1]})
            self.assertEqual(job.series.origin(next_plan), job.series.origin(plan))

    def test_foreign_or_overlapping_windows_never_reach_graph(self):
        for paths in ([""], ["4"], ["01","01"], ["32","3"], ["0"*8], [], [True]):
            with self.subTest(paths=paths), patch.object(job.survey, "fetch") as fetch:
                with self.assertRaises(ValueError):
                    inventory(BOUNDS, "token", 3, 7, paths)
                fetch.assert_not_called()

    def test_inventory_replays_only_unfinished_windows(self):
        with patch.object(job.survey, "fetch", side_effect=[page(), page(1, 1)]):
            _, search = inventory(BOUNDS, "token", 2)
        self.assertEqual(search["frontier"], ["1","2","3"])
        with patch.object(job.survey, "fetch", return_value=page(2, 1)) as fetch:
            images, stats = inventory(BOUNDS, "token", 2, 7, search["frontier"])
        self.assertEqual((len(images), stats["duplicates"], stats["frontier"]), (1, 1, ["3"]))
        actual = [parse_qs(urlparse(arg.args[0]).query)["bbox"][0] for arg in fetch.call_args_list]
        root = job.survey.INVERSE.transform_bounds(*BOUNDS)
        self.assertEqual(actual, [",".join(map(str,b)) for b in split(root)[1:3]])
        with patch.object(job.survey, "fetch", return_value=page(2, 1)):
            _, final = inventory(BOUNDS, "token", 2, 7, stats["frontier"])
        self.assertEqual(final["frontier"], [])
        tile, last = snapshot()[1]["tiles"][0], snapshot()[2]["tiles"][7]
        last["search"] = dict(final, partialScope=True)
        self.assertEqual(gaps.reason(tile, last), "partialScope")


class RescuePairs(unittest.TestCase):
    def pick(self, items, *, limit=2, current=(), blocked=False):
        terrain = SimpleNamespace(at=lambda x, y: 0.)
        obstacles = visibility.Obstacles([])
        screen = selection.Screen({m["id"]:m for m in items}, terrain, scene(), obstacles, recovery=True)
        trace = job.diagnostics.Trace()
        missed, visible = {}, {}
        for item in items:
            key = item["id"]
            pos = item["computed_geometry"]["coordinates"]
            if key in current:
                trace.visible(key, item, pos, set())
                visible[key] = {0}
            else:
                missed[key] = pos
                trace.photos["noVisibleTarget"] += 1
        if blocked:
            terrain.at = lambda *args: float("nan")
        with patch.object(job.survey, "PROJECT", SimpleNamespace(transform=lambda x,y:(x,y))):
            result = selection.rescue_pairs(screen, missed, visible, trace, list(current), {1}, limit)
        self.assertEqual(trace.photos["noVisibleTarget"] + len(trace.positions), len(items))
        return result

    def test_upper_facade_pair_preserves_selection_and_rejects_bad_baselines(self):
        items = [photo("1", -2, -18), photo("2", 2, -18)]
        for group in (items, items[::-1]):
            self.assertEqual(self.pick(group), (["1","2"], 1, 2))
        self.assertEqual(self.pick(items, blocked=True)[0], [])
        self.assertEqual(self.pick(items, limit=1)[0], [])
        for bad in (photo("3", -1, -18), photo("3", 2, -18, 91), photo("3", 2, 18)):
            self.assertEqual(self.pick([items[0], bad])[0], [])
        items.append(photo("0", 0, -18))
        self.assertEqual(self.pick(items, limit=2, current=("0",))[0], ["0"])
        self.assertEqual(self.pick(items, limit=3, current=("0",))[0], ["0","1","2"])

    def test_diverse_reserve_only_runs_when_recovery_is_enabled(self):
        items = [photo("1", -2, -18), photo("2", 2, -18), photo("3", -6, -18)]
        items.extend(photo(str(i), -2, -18) for i in range(4, 8))
        images = {m["id"]:m for m in items}
        trace = job.diagnostics.Trace()
        for key, item in images.items():
            trace.visible(key, item, item["computed_geometry"]["coordinates"], set())
        visible = {k:{1} for k in images}
        pairs = job.views.revisit.pair_options(trace.positions, visible)
        with patch.object(selection, "viable", side_effect=lambda m,*_: m["id"] in ("2","3")):
            for flag, expected in ((False, ["1","2"]), (True, ["2","3"])):
                screen = selection.Screen(images, None, None, None, recovery=flag)
                self.assertEqual(screen((["1","2"],1), visible, pairs, {}, trace)[0], expected)
