from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import regional_campaign as c


def sample(count=200):
    ids = [f"x{i}_y1" for i in range(count)]
    base = {"schemaVersion": 1, "worldRevision": "world", "crs": c.GRID["crs"]}
    prior = c.seal({**base, "kind": "regional-wall-observations", "walls": [], "buildings": [],
                    "tiles": [measure(None, None, None, sid, 24, None)[0] for sid in ids[:6]]})
    entries = [{"id": sid, "missingPhotos": 10, "surveyed": i < 6} for i, sid in enumerate(ids)]
    index = c.seal({**base, "kind": "regional-front-index", "tiles": entries,
                    "observationRevision": prior["revision"],
                    "surveyJobs": c.regional_fronts.plan(entries, prior["revision"])})
    return index, prior, dict.fromkeys(ids)


def measure(root, tiles, buildings, sid, limit, token):
    return ({"tile": sid, "selected": limit, "analyzed": limit-1, "skipped": {"unsupported-camera": 1},
             "truncated": True, "acceptedSegments": 0, "matchedBuildings": 0,
             "singleViewProposals": {}}, [], [])


class CampaignTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.index, self.prior, self.tiles = sample()
        self.plan = c.campaign(self.index, self.prior, self.tiles, "world", 24)

    def scan(self, token="placeholder", shard=0, shards=1):
        return c.scan(None, self.tiles, {}, self.plan, self.folder, token, shard, shards)

    def test_seventeen_batches_and_four_disjoint_workers(self):
        self.assertEqual(len(self.plan["batches"]), 17)
        self.assertEqual(len(c.pending(self.plan)), 194)
        with patch.object(c.survey, "process", side_effect=measure) as fetch:
            for shard in reversed(range(4)):
                self.assertEqual(self.scan(shard=shard, shards=4), [])
            self.assertEqual(fetch.call_count, 194)
            self.assertEqual(self.scan(token=None), [])
        report, output = c.combine(self.plan, self.prior, {}, self.folder)
        self.assertEqual(len(output["tiles"]), 200)
        self.assertEqual(report["budget"], 4656)
        self.assertEqual(report["new"]["analyzed"], 194*23)
        self.assertEqual(report["cumulative"]["selected"], 200*24)
        self.assertEqual(report["retained"], 6)
        self.assertEqual(report["missing"], [])

    def test_resume_and_partial_publication(self):
        failed = c.pending(self.plan)[5]

        def flaky(*args):
            if args[3] == failed:
                raise RuntimeError("private-url")
            return measure(*args)

        with patch.object(c.survey, "process", side_effect=flaky), self.assertLogs(level="WARNING") as logs:
            self.assertEqual(self.scan(), [failed])
        self.assertNotIn("private-url", str(logs.output))
        report, output = c.combine(self.plan, self.prior, {}, self.folder)
        self.assertIsNone(output)
        self.assertEqual(report["missing"], [failed])
        with patch.object(c.survey, "process", side_effect=measure) as fetch:
            self.scan()
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(fetch.call_args.args[3], failed)
        original = c.combine(self.plan, self.prior, {}, self.folder)
        (self.folder/(failed+".json")).write_text("{")
        with patch.object(c.survey, "process", side_effect=measure) as fetch:
            self.scan()
            self.assertEqual(fetch.call_count, 1)
        self.assertEqual(original, c.combine(self.plan, self.prior, {}, self.folder))

    def test_reject_stale_inputs(self):
        for revision, limit in [("stale", 24), ("world", 0), ("world", 101)]:
            with self.assertRaises(ValueError):
                c.campaign(self.index, self.prior, self.tiles, revision, limit)
        with self.assertRaises(ValueError):
            c.campaign(self.index, None, self.tiles, "world", 24)
        self.index["surveyJobs"][0]["tiles"].pop()
        del self.index["revision"]
        with self.assertRaisesRegex(ValueError, "queue"):
            c.campaign(c.seal(self.index), self.prior, self.tiles, "world", 24)

    def test_no_new_owners(self):
        index, prior, tiles = sample(6)
        plan = c.campaign(index, prior, tiles, "world", 24)
        self.assertEqual(c.scan(None, tiles, {}, plan, self.folder, None), [])
        report, output = c.combine(plan, prior, {}, self.folder)
        self.assertEqual(output["tiles"], prior["tiles"])
        self.assertEqual(report["budget"], 0)

    def test_expansion_keeps_color_checks_and_exclusions(self):
        index, prior, tiles = sample(6)
        prior = c.seal({**{k:v for k,v in prior.items() if k != "revision"},
                        "colorChecks":{}, "revisitHistory":["44"]})
        entries = index["tiles"]
        index = c.seal({**{k:v for k,v in index.items() if k != "revision"},
                        "observationRevision":prior["revision"],
                        "surveyJobs": c.regional_fronts.plan(entries,prior["revision"])})
        plan = c.campaign(index, prior, tiles, "world", 24)
        _, result = c.combine(plan, prior, {}, self.folder)
        self.assertEqual(result["revisitHistory"], ["44"])
        self.assertEqual(result["colorChecks"],{})

    def test_wall_owner_and_budget(self):
        sid = c.pending(self.plan)[0]
        stats, _, _ = measure(None, None, None, sid, 24, None)
        stats.update(acceptedSegments=1, matchedBuildings=1)
        ends = [[3., 4.], [8., 4.]]
        wall = {"buildingId": "a", "wallId": c.digest(c.encoded(["a", ends]))[:24], "endpoints": ends}
        result = {"campaign": self.plan["revision"], "report": stats,
                  "walls": [wall], "buildings": [{"buildingId": "a"}]}
        buildings = {"a": ({"owner": sid}, None)}
        c.validate_part(c.seal(result), self.plan, sid, buildings)
        with self.assertRaisesRegex(ValueError, "owner"):
            c.validate_part(c.seal(result), self.plan, sid, {"a": ({"owner": "other"}, None)})
        stats.update(analyzed=24, selected=25)
        with self.assertRaisesRegex(ValueError, "counters"):
            c.validate_part(c.seal(result), self.plan, sid, buildings)

    def test_inconsistent_checkpoint_and_safe_report(self):
        from copy import deepcopy
        for t in self.index["tiles"]:
            t.update(fronts=10, measuredTints=0)
        after = deepcopy(self.index)
        with patch.object(c.survey, "process", side_effect=measure):
            self.scan()
        report, obs = c.combine(self.plan, self.prior, {}, self.folder)
        self.index["totals"] = {"fronts": 2000, "measuredTints": 0}
        after["totals"] = {"fronts": 2000, "measuredTints": 2}
        after["tiles"][6]["measuredTints"] = 2
        self.assertEqual(c.render(self.folder, report, obs, self.index, after), 193)
        page = (self.folder/"campaign.html").read_text()
        self.assertNotIn("/*DATA*/", page)
        self.assertNotIn("imageId", page)
        after["tiles"][1]["measuredTints"] = 1
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            c.render(self.folder, report, obs, self.index, after)
        one = self.folder/(c.pending(self.plan)[0]+".json")
        c.atomic(one, dict(c.read(one), campaign="incompatible"))
        report, obs = c.combine(self.plan, self.prior, {}, self.folder)
        self.assertIsNone(obs)
        self.assertEqual(len(report["missing"]), 1)

    def test_midpoint_and_full_shards_form_one_pass(self):
        with patch.object(c.survey, "process", side_effect=measure) as fetch:
            for shard in range(4):
                self.scan(shard=shard, shards=8)
            self.assertEqual(fetch.call_count, 98)
            _, partial = c.combine(self.plan, self.prior, {}, self.folder)
            self.assertIsNone(partial)
            for shard in range(4):
                self.scan(shard=shard, shards=4)
            self.assertEqual(fetch.call_count, 194)
            self.assertEqual(len({call.args[3] for call in fetch.call_args_list}), 194)
            self.assertEqual(self.scan(token=None), [])

    def test_wrong_budget_cannot_reuse_part(self):
        self.scan_for_one_owner()
        other = c.campaign(self.index, self.prior, self.tiles, "world", 12)
        sid = c.pending(other)[0]
        self.assertIsNone(c.checkpoint(self.folder, other, sid, {}))
        self.assertIsNotNone(c.checkpoint(self.folder, self.plan, sid, {}))

    def scan_for_one_owner(self):
        with patch.object(c.survey, "process", side_effect=measure) as fetch:
            self.scan(shards=194)
            self.assertEqual(fetch.call_count, 1)

    def test_collapsed_road_triangle_does_not_establish_visibility(self):
        import numpy as np
        from shapely import Polygon, STRtree, box

        a = np.array([574771.14, 6137993.5])
        b = np.array([574768.5, 6137998.5])
        normal = np.array([b[1]-a[1], a[0]-b[0]]) / np.linalg.norm(b-a)
        segment = (0, a, b, -normal)
        invalid = Polygon([(574760, 6137988), (574758.8573150635, 6137990), (574760, 6137988)])
        self.assertEqual(c.survey.frontage(segment, STRtree([invalid]), STRtree([])), "unconfirmed")
        road = box(574761, 6137970, 574764, 6138000)
        self.assertEqual(c.survey.frontage(segment, STRtree([road]), STRtree([])), "likely-street")
