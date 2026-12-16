from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import regional_revisit as revisit
from regional_revisit_views import choose, inventory
from regional_campaign import seal, atomic, digest, encoded, GRID


class Revisit(unittest.TestCase):
    def test_read_only_fixture_pins_archive_and_matches_current_inputs(self):
        old = seal(dict(scripts=["a"], seed="seed", owners=["s"]))
        current = seal(dict(scripts=["b"], seed="seed", owners=["s"]))
        self.assertEqual(revisit.offline_plan(current, old, old["revision"]), old)
        for changed in (dict(seed="other"), dict(owners=["t"])):
            with self.assertRaises(ValueError):
                revisit.offline_plan(dict(current, **changed), old, old["revision"])
        for bad in (current, dict(old, scripts=["tampered"])):
            with self.assertRaises(ValueError):
                revisit.offline_plan(current, bad, old["revision"])

    def test_pair_coverage_and_budget(self):
        pos = {"x":(0,0), "y":(3,0), "z":(6,0)}
        visible = {"x":{1,2}, "y":{1,2,3}, "z":{3}}
        self.assertEqual(choose(pos, visible, 2), (["x","y"], 2))
        self.assertEqual(choose(pos, visible, 3), (["x","y","z"], 3))
        self.assertEqual(choose(pos, visible, 1), ([], 0))

    def test_near_stationary_views(self):
        self.assertEqual(choose({"a":(1,0),"b":(2,0)}, {"a":{1},"b":{1}}, 5), ([],0))

    def test_refine_once_and_report_residual_saturation(self):
        with patch.object(revisit.survey, "inventory", side_effect=[
                ({"a":1},False), ({"b":2},True), ({"b":2},False), ({},False)]) as fetch:
            self.assertEqual(inventory((0,0,4,4),None,True), ({"a":1,"b":2},True))
            self.assertEqual(fetch.call_count,4)

    def test_exclude_support_and_recent_attempts(self):
        self.assertEqual(revisit.excluded_images({"tiles":[{"analyzedIds":["1","3"]}],
            "walls":[{"sources":[{"imageId":"1"},{"imageId":"2"}]}],"revisitHistory":["4"]}),set("1234"))

    def setUp(self):
        self.prior = seal({"kind":"regional-wall-observations", "crs":GRID["crs"], "worldRevision":"w",
            "schemaVersion":1, "walls":[], "buildings":[], "tiles":[{"tile":"s","truncated":False},{"tile":"t"}]})
        self.ends = [[1,2],[2,3]]
        self.key = digest(encoded(["building",self.ends]))[:24]
        self.part = {"report":{"tile":"s","analyzedIds":["1","2"],"analyzed":2},
                     "walls":[{"wallId":self.key,"buildingId":"building","endpoints":self.ends,
                               "sources":[{"imageId":"1"},{"imageId":"2"}]}],
                     "buildings":[{"buildingId":"building"}]}

    def combine(self, excluded):
        return revisit.collect(self.prior, {"building":({"owner":"s"},None)}, {"s":self.part},
                               {"s"}, {"s":{self.key}}, excluded)

    def test_merge_and_preserve_other_owner(self):
        merged = self.combine({"7"})
        self.assertEqual(merged["priorRevision"],self.prior["revision"])
        self.assertEqual(merged["tiles"][1], self.prior["tiles"][1])
        self.assertEqual(revisit.excluded_images(merged),set("127"))

    def test_cannot_reuse_prior_images(self):
        with self.assertRaises(ValueError):
            self.combine({"2"})

    def test_cannot_invent_sources(self):
        self.part["walls"][0]["sources"][0]["imageId"] = "4"
        with self.assertRaises(ValueError):
            self.combine(set())

    def test_plan_has_stable_batches_and_checks_tile_digests(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            ids = [f"x{i}_y1" for i in range(200)]
            base = {k:v for k,v in self.prior.items() if k != "revision"}
            prior = seal({**base,"tiles":[{"tile":sid,"truncated":True} for sid in ids]})
            entries = []
            for sid in ids:
                tile = {"id":sid,"buildings":[{"fronts":[{"wallId":sid}]}]}
                atomic(root/(sid+".json"),tile)
                entries.append({"id":sid,"surveyed":True,"measuredTints":0,"missingPhotos":1,
                                "fronts":1,"sha256":digest(encoded(tile))})
            index = seal({"kind":"regional-front-index", "crs":GRID["crs"], "schemaVersion":1,
                          "worldRevision":"w","observationRevision":prior["revision"],"tiles":entries,
                          "surveyJobs":revisit.fronts.plan(entries,prior["revision"])})
            atomic(root/"index.json",index)
            def plan(start):
                return revisit.plan(root, prior, dict.fromkeys(ids),"w",12,start,12)
            _,a,_,one = plan(0)
            _,b,_,two = plan(12)
            self.assertEqual(len(a["batches"]),17)
            self.assertEqual(a,b)
            self.assertFalse(set(one).intersection(two))
            atomic(root/(ids[1]+".json"),{})
            with self.assertRaises(ValueError):
                plan(0)
