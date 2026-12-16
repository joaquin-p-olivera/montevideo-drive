import unittest
from copy import deepcopy

import regional_repair as repair
from test_regional_growth import CAT, WORLD, growth, survey


def conflict(tile, owner):
    return {"kind": "cross-batch-validation", "edges": [], "corners": [],
            "ownership": {"errors": [{"type": "cross-batch-reference-disagreement",
                                      "tile": tile, "missing": [["a", owner]], "unexpected": []}]}}


class Repair(unittest.TestCase):
    def setUp(self):
        self.fixed = {(0, 0), (1, 0)}
        self.groups = [frozenset([(0, y), (1, y)]) for y in (1, 2)]
        self.data = survey([(x, y) for y in (1, 2, 3) for x in (0, 1)])
        self.plan = growth.generate(WORLD, [self.data], CAT, 4, 2, "test", rectangles=[
            [[0, y], [1, y]] for y in (1, 2)])["plan"]

    def run_retry(self, audit, failed):
        return repair.repair(self.plan, WORLD, [self.data], CAT, audit, failed, 2)

    def test_share_context_and_validate_plan(self):
        audit = conflict("x0_y1", "x0_y2")
        output = self.run_retry(audit, set())
        self.assertEqual(output["repair"]["removed"], [])
        self.assertFalse(output["repair"]["certified"])
        self.assertTrue(any([0, 1] in b["indices"] and [0, 2] in b["indices"] for b in output["plan"]["batches"]))
        repair.distributed.validate_schedule(output["plan"], output["schedule"])
        self.data["tiles"].reverse()
        self.assertEqual(output["plan"], self.run_retry(audit, set())["plan"])

    def test_frozen_owner_swaps_only_fresh_cell(self):
        result = self.run_retry(conflict("x0_y0", "x0_y1"), set())
        self.assertEqual(result["repair"]["removed"], [(0, 1)])
        self.assertEqual(result["plan"]["targetTiles"], 6)
        self.assertEqual(result["plan"]["batches"][0], self.plan["batches"][0])

    def test_no_guess_for_duplicate_props_or_zero_candidates(self):
        report = {"kind": "regional-props-validation", "passed": False,
                  "validation": {"passed": False, "duplicateIds": 0, "failures": []},
                  "sectors": [{"id": "x0_y2", "instances": 0, "sourceCandidatesInCore": 2}]}
        bad = repair.failed_placements(report, {"x0_y2"})
        self.assertEqual(self.run_retry(None, bad)["repair"]["removed"], [(0, 2)])
        for k in ("duplicateIds", "failures"):
            invalid = deepcopy(report)
            invalid["validation"][k] = 1
            with self.assertRaises(ValueError):
                repair.failed_placements(invalid, bad)
        report["sectors"][0]["sourceCandidatesInCore"] = 0
        with self.assertRaises(ValueError):
            repair.failed_placements(report, bad)

    def test_refuse_unsupported_or_frozen_failures(self):
        for a, b in [("x0_y0", "x1_y0"), ("x0_y1", "x1_y1"), ("x0_y1", "x9_y1")]:
            with self.assertRaises(ValueError):
                self.run_retry(conflict(a, b), set())
        audit = conflict("x0_y1", "x0_y2")
        audit["edges"].append({"passed": False})
        with self.assertRaises(ValueError):
            self.run_retry(audit, set())
        with self.assertRaises(ValueError):
            self.run_retry(None, {"x1_y0"})

    def test_insufficient_evidence_and_stale_plan(self):
        for row in self.data["tiles"]:
            for k in ("trees", "lamps"):
                row["evidence"][k]["features"] = 0
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            self.run_retry(None, {"x0_y1"})
        self.plan["newTiles"] += 1
        with self.assertRaisesRegex(ValueError, "revision"):
            self.run_retry(None, {"x0_y1"})

    def test_budget_and_disconnected_cover(self):
        rows = growth.candidates([survey([(9, 9)])], CAT, self.fixed)
        with self.assertRaisesRegex(ValueError, "connected"):
            repair.retry(self.groups, self.fixed, rows, {(0, 1)}, set())
        with self.assertRaisesRegex(ValueError, "exhausted"):
            repair.retry(self.groups, self.fixed, rows, set(), set(), budget=0)
