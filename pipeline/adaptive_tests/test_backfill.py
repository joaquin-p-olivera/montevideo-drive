"""Historical recovery and pass-aware scheduling contracts."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import regional_adaptive_backfill as job
from check_backfill import simulated_votes


class Scheduling(unittest.TestCase):
    def key(self, sid="s", new=0, gap=10, selected=24, turns=2, boost=False, **flags):
        row = dict(id=sid, targets=gap + 5, missing=gap, empty=False, refine=False)
        row.update(flags)
        row["opportunity"] = job.adaptive.opportunity(row, dict(newSegments=new, selected=selected), 100)
        return job.adaptive.rank(row, {sid:turns}, {sid:{"expedite":boost}})

    def test_prior_yield_and_remaining_coverage_both_matter(self):
        self.assertLess(self.key(new=5, gap=60), self.key(new=2, gap=80))
        self.assertLess(self.key(new=5, gap=60), self.key(new=5, gap=10))
        self.assertLess(self.key(new=1, gap=80), self.key(new=100, gap=2))
        self.assertLess(self.key(gap=1), self.key(gap=90, selected=0))
        self.assertLess(self.key("a"), self.key("b"))

    def test_rotation_empty_owners_and_priority_survive(self):
        best = self.key(new=20, gap=80)
        self.assertLess(self.key(turns=1, selected=0), best)
        self.assertLess(self.key(turns=3, boost=True), best)
        self.assertGreater(self.key(turns=4, boost=True), best)
        self.assertLess(self.key(empty=True), best)
        self.assertLess(self.key(refine=True), best)

    def test_first_pass_and_legacy_history(self):
        row = {"targets":10}
        self.assertEqual(job.adaptive.opportunity(row, {}, 10)["signal"], "other")
        self.assertEqual(job.adaptive.opportunity(row, {"newSegments":2}, 10)["signal"], "productive")
        self.assertEqual(job.adaptive.opportunity(row, {"selected":0}, 10)["signal"], "no-selection")


class Historical(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.prior = dict(worldRevision="world", walls=[], tiles=[dict(analyzedIds=["1","2"])])
        self.targets = {"s":{"w"}}
        wall = {"group":"missing", "adaptive":"singleView", "views":{
            "1":{"adaptive":10, "sites":{}}, "2":{"adaptive":0, "sites":{"projected":10,"retained":7}}}}
        sector = {"frames":{"2":{"fewWalls":False}}, "walls":{"w":wall}}
        view = dict(duplicates=0,sites=dict(projected=30, retained=20, mixedEdge=0, shadow=0,
                                           contaminated=10, obstructed=0))
        trial = dict(decision="measured", views={"2":view})
        index = job.campaign.seal(dict(worldRevision="world"))
        paired = job.campaign.seal(dict(index=index["revision"], sectors={"s":sector}))
        archive = job.campaign.seal(dict(comparison=paired["revision"], schemaVersion=1, sectors={"s":{"w":trial}}))
        for file,data in (("index/index.json",index), ("comparison.json",paired), ("resampling.json",archive)):
            job.campaign.atomic(self.folder/"123"/file, data)
        stub = patch.object(job, "SOURCES", {"123":(archive["revision"],"456")})
        stub.start()
        self.addCleanup(stub.stop)
        self.tasks = job.prepare(self.folder, self.prior, self.targets)
        self.votes = simulated_votes(self.tasks)

    def test_already_measured_is_skipped(self):
        self.prior["walls"] = [dict(wallId="w", sources=[])]
        self.assertEqual(job.prepare(self.folder, self.prior, self.targets), [])

    def test_source_world_history_and_owner_must_match(self):
        for prior, targets in [(dict(self.prior, worldRevision="other"), self.targets),
                               (dict(self.prior, tiles=[]), self.targets), (self.prior, {"s":set()})]:
            with self.assertRaises(ValueError):
                job.prepare(self.folder, prior, targets)
        with patch.object(job, "SOURCES", {"123":("other","456")}), self.assertRaises(ValueError):
            job.prepare(self.folder, self.prior, self.targets)

    def test_changed_support_aborts_instead_of_importing_a_verdict(self):
        with patch.object(job.review, "remeasure", return_value=({"w":"changedSupport"}, {})), self.assertRaises(ValueError):
            job.acquire(None, None, None, self.tasks, "test")

    def test_vote_identity_support_and_estimate_are_rechecked(self):
        job.validate(self.tasks, self.votes)
        for change in (dict(id="3"), dict(samples=9), dict(xy=[1.,0.]), dict(chroma=[1.,1.,2.]),
                       dict(rel=float("inf")), dict(url="private")):
            bad = deepcopy(self.votes)
            bad["w"][1].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                job.validate(self.tasks, bad)
        with self.assertRaises(ValueError):
            job.validate(self.tasks, {})
