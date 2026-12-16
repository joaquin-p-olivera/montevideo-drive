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
