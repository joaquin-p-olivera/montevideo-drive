"""Exercise repair boundaries without downloading the regional archive."""
import unittest
from unittest.mock import patch

from regional_campaign import seal
import regional_campaign_repair as repair


class CampaignRepair(unittest.TestCase):
    def setUp(self):
        self.audit = dict(kind="cross-batch-validation", schemaVersion=1, passed=False,
                          edges=[dict(tiles=["x-11_y1", "x-11_y2"], passed=False)], corners=[],
                          ownership=dict(passed=False, errors=[dict(type="cross-batch-reference-disagreement",
                                         tile="x-12_y2", missing=[["a", "x-11_y2"]], unexpected=[["b", "x-11_y2"]])]))
        self.frozen = {"x-11_y1", "x-12_y2"}

    def test_one_disputed_owner_on_two_seams(self):
        self.assertEqual(repair.conflicted(self.audit, self.frozen, {"x-11_y2"}), {"x-11_y2"})

    def test_unknown_frozen_and_unrelated_failures_are_not_repairable(self):
        for frozen in (set(), self.frozen | {"x-11_y2"}):
            with self.assertRaises(ValueError):
                repair.conflicted(self.audit, frozen, {"x-11_y2"} - frozen)
        self.audit["ownership"]["errors"][0]["type"] = "unresolved-overlap"
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            repair.conflicted(self.audit, self.frozen, {"x-11_y2"})

    def test_repair_retains_certified_prefix_and_all_undisputed_cells(self):
        prefix = [[[-12, 2], [-12, 3]]]
        block = [[x, y] for x in (-11, -10) for y in range(2, 6)]
        tail = [[x, y] for x in (-9, -8) for y in range(3, 6)]
        groups = [prefix, [block], [tail]]
        rows = {tuple(c): dict(id=repair.tile_id(*c), index=c, evidence={"trees": {"features": 3}})
                for c in prefix[0] + block + tail + [[-9, 2], [-10, 1]]}
        selected = [rows[tuple(c)] for c in prefix[0] + block + tail]
        prior = seal(dict(request=dict(count=16, batchSize=8), groups=groups, selected=selected))
        frozen = {(-12, 2), (-12, 3), (-11, 1)}
        prospects = (dict(revision="territory"), [], frozen, {c: r for c, r in rows.items() if c not in frozen})
        with patch.object(repair, "deferred", return_value=({"x-11_y2"}, "audit", "failed")), \
                patch.object(repair.planner, "prospects", return_value=prospects), \
                patch.object(repair.planner.expansion, "check_catalog"):
            result = repair.replan(None, prior, dict(history=[{}], revision="certificate"),
                                   {}, {}, {}, {}, {}, None)
        self.assertEqual(result["groups"][0], prefix)
        self.assertEqual(result["repairs"][0]["replacements"], ["x-9_y2"])
        self.assertEqual(result["repairs"][0]["previousPlan"], prior["revision"])
        self.assertEqual(len(result["selected"]), 16)
        self.assertNotIn("x-11_y2", [r["id"] for r in result["selected"]])
        for group in result["groups"][1:]:
            self.assertLessEqual(len(repair.planner.members(group)), 8)
            for box in group:
                self.assertTrue(any(n in frozen for c in box for n in repair.growth.neighbors(c)))
                frozen.update(map(tuple, box))

    def test_cannot_reuse_an_old_rejection_or_replace_from_unmeasured_cells(self):
        rows = {(x, 0): dict(id=repair.tile_id(x, 0), evidence={"trees": {"features": x == 3},
                                                             "lamps": {"features": 0}}) for x in range(1, 5)}
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            repair.regroup([[[[1, 0], [2, 0]]]], rows, {(0, 0)}, {"x2_y0", "x3_y0"}, 8)

    def test_rejects_unrelated_checkpoint(self):
        with patch.object(repair, "read", return_value={"revision": "other"}):
            with self.assertRaisesRegex(ValueError, "Wrong repair checkpoint"):
                repair.deferred(repair.planner.territory.INDEX, {}, dict(history=[{}], complete=False), {})


class RestoredCoverage(unittest.TestCase):
    def test_adjacent_tiles_and_disconnected_world(self):
        from regional_campaign_check import coverage

        counts = dict(buildings=5, props=4, terrainKnown=9, terrainTotal=10)
        world = dict(tiles=[dict(id=f"x{x}_y0", index=[x, 0], coverage=counts) for x in (1, 2)],
                     regions=[{}], grid=dict(tileSizeMeters=256))
        result = coverage(world, {"x2_y0"})
        self.assertEqual(result["added"], counts)
        self.assertEqual(result["total"]["props"], 8)
        self.assertEqual(result["areaM2"], 131072)
        world["tiles"][1].update(id="x3_y0", index=[3, 0])
        with self.assertRaisesRegex(ValueError, "Disconnected"):
            coverage(world, {"x3_y0"})

    def test_only_owners_with_zero_indexed_fronts_can_skip_both_meshes(self):
        from regional_campaign_check import check_facades

        index = dict(tiles=[dict(id="a", fronts=0), dict(id="b", fronts=1)])
        tiles = [dict(id="a", walls=[], lods={}), dict(id="b", walls=[{}], lods=dict(near={}, far={}))]
        self.assertEqual(check_facades(tiles, index, {"a", "b"}), ["a"])
        tiles[1]["lods"].clear()
        with self.assertRaisesRegex(ValueError, "geometry in b"):
            check_facades(tiles, index, {"a", "b"})
        tiles[1]["walls"].clear()
        with self.assertRaisesRegex(ValueError, "geometry in b"):
            check_facades(tiles, index, {"a", "b"})
