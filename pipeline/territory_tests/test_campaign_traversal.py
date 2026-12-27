from copy import deepcopy
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

from regional_campaign import seal
import regional_campaign_plan as planner
from regional_campaign_traversal import Traversal
from regional_expansion_campaign import verify_history
from regional_world import digest, encoded


def reference(archive, filename):
    with zipfile.ZipFile(Path(planner.__file__).parent/"reference"/archive) as bundle:
        return json.loads(bundle.read(filename))


class Plan(unittest.TestCase):
    def test_eight_connected_batches_with_sealed_surveys(self):
        world = reference("deferred-411.zip", "world.json")
        certificate = reference("deferred-411.zip", "certificate.json")
        plan = reference("expansion-500.zip", "plan.json")
        self.assertEqual(certificate["revision"], planner.CHECKPOINT_411)
        self.assertEqual(world["revision"], plan["request"]["baseline"])
        self.assertEqual(plan["revision"], planner.PLAN_500)
        self.assertEqual(plan, seal({k: v for k, v in plan.items() if k != "revision"}))
        self.assertEqual([digest(encoded(s)) for s in plan["surveys"]], plan["surveyDigests"])
        self.assertEqual([len(planner.members(g)) for g in plan["groups"]], [12]*7+[5])
        seen = {tuple(t["index"]) for t in world["tiles"]}
        selected = []
        for group in plan["groups"]:
            for block in group:
                cells = set(map(tuple, block))
                self.assertFalse(cells & seen)
                self.assertTrue(any(n in seen for c in cells for n in planner.growth.neighbors(c)))
                selected.extend(block)
                seen.update(cells)
        self.assertEqual(selected, [row["index"] for row in plan["selected"]])
        self.assertEqual(len(seen), 500)

    def test_reject_wrong_certificate_index_budgets_and_selection(self):
        p = reference("expansion-500.zip", "plan.json")
        args = [planner.CHECKPOINT_411, p["request"], {}, dict(revision=p["indexRevision"]),
                dict(revision=p["boundaryRevision"]), SimpleNamespace(revision=p["neighborhoodRevision"]), {}]
        with patch.object(planner, "prepare", return_value=dict(p, selected=[])) as replay:
            for position, replacement in [(0, "old"), (1, dict(p["request"], photoLimit=0)), (3, dict(revision="old"))]:
                with self.assertRaises(ValueError):
                    planner.planned_500(*args[:position], replacement, *args[position+1:])
            replay.assert_not_called()
            with self.assertRaisesRegex(ValueError, "selection"):
                planner.planned_500(*args)
            self.assertEqual(replay.call_args.kwargs["pinned"], p["surveys"])


class Traversals(unittest.TestCase):
    def setUp(self):
        tiles = [dict(id=str(i), index=[i, 0], assets="a", buildingDependencies=[]) for i in range(10)]
        tiles[3]["buildingDependencies"] = [dict(tile="9", ids=["building"])]
        self.world = dict(tiles=tiles, grid={}, axes="axis", verticalReference="z", schemaVersion=1, revision="v1")
        self.cache = Traversal()
        keys, retained = self.cache.select("v0", self.world, "lab")
        self.assertFalse(retained)
        self.report = {("first", "second")[i] if i < 2 else str(i): dict(active=[str(i)], owner=str(i))
                       for i in range(10)}
        self.cache.verify(self.world, keys, {}, self.report, lambda samples: {})

    def test_new_owners_neighbors_and_remote_building_dependencies_are_visited(self):
        w = deepcopy(self.world)
        w["tiles"][9]["assets"] = "changed"
        w["tiles"].append(dict(id="new", index=[5, 1], buildingDependencies=[]))
        keys, reused = self.cache.select("v1", w, "lab")
        self.assertEqual(keys.keys()-reused.keys(), {"0", "1", "3", "4", "5", "6", "8", "9", "new"})
        self.assertFalse(self.cache.select("v1", w, "changed")[1])
        self.assertFalse(self.cache.select("other", w, "lab")[1])

    def test_only_current_routes_and_successful_sweeps_advance_the_cache(self):
        w = dict(self.world, revision="v2")
        keys, retained = self.cache.select("v1", w, "lab")
        report = {k: v for k, v in self.report.items() if k not in retained}
        with self.assertRaisesRegex(ValueError, "route"):
            self.cache.verify(w, keys, retained, report, lambda _: planner.require(False, "Missing route"))
        self.assertEqual(self.cache.revision, "v1")
        report["route-0"] = "new"
        result = self.cache.verify(w, keys, retained, report, lambda r: dict(route=r["route-0"]))
        self.assertEqual(result["route"], "new")
        self.assertEqual(result["browserCoverage"], dict(visited=2, reused=sorted(retained), source="v1"))
        self.assertEqual(self.cache.revision, "v2")

    def test_claimed_reuse_on_first_or_last_batch_is_rejected(self):
        plan = reference("deferred-411.zip", "plan.json")
        receipt = reference("deferred-411.zip", "certificate.json")
        verify_history(plan, receipt)
        proof = receipt["history"][0]["verification"]
        proof["browserCoverage"] = dict(visited=410, reused=["old"], source=proof["previousRevision"])
        del receipt["revision"]
        with self.assertRaisesRegex(ValueError, "browser coverage"):
            verify_history(plan, seal(receipt))
