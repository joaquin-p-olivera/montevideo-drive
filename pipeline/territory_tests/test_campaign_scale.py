import unittest

from regional_campaign import seal
from regional_campaign_plan import batches, members, windows
from regional_campaign_scale import allocate, frontier, progress, rank
from regional_expansion_campaign import verify_history


class Coverage(unittest.TestCase):
    def test_reachable_rings_only(self):
        tiles = [dict(id=str(i), status="survey", edgeSteps=i//3+1, index=[i, 0]) for i in range(12)]
        tiles.extend([dict(id="sea", status="survey", edgeSteps=None),
                      dict(id="held", status="prior-repair", edgeSteps=1)])
        plan = dict(tiles=tiles)
        self.assertEqual(frontier(plan, 2), list("012345"))
        self.assertEqual(frontier(plan, 3), list("012345678"))
        self.assertEqual(list(windows(plan, set(frontier(plan, 3)), 6)), [[0, 0, 6, 1], [6, 0, 9, 1]])
        for count in (-1, 0, 1, 13, 257):
            with self.assertRaises(ValueError):
                frontier(plan, count)

    def test_area_weighted_coverage_and_neighbor_requests(self):
        plan = dict(grid=dict(tileSizeMeters=10),
                    neighborhoods={"old": dict(areaM2=500, certifiedM2=400),
                                   "new": dict(areaM2=500, certifiedM2=0)},
                    tiles=[dict(index=[i, 0], zonesM2=dict(urban=100), neighborhoodsM2=parts)
                           for i, parts in enumerate([{"old": 100}, {"new": 100}, {"old": 50, "new": 50}])])
        rows = {(i, 0): {} for i in range(3)}
        self.assertEqual(rank(plan, rows, {(0, 0): 1}), {(0, 0): 220, (1, 0): 200, (2, 0): 160})

    def test_exact_354_to_400_with_four_connected_batches(self):
        baseline = {(x, y) for x in range(-59, 0) for y in range(6)}
        rows = {(x, y): dict(id=f"x{x}_y{y}", sourceSheets=["one"]) for x in range(10) for y in range(6)}
        plan = batches(rows, baseline, 46, 12, balanced=True)
        self.assertEqual([len(members(g)) for g in plan], [12, 12, 12, 10])
        for group in plan:
            for block in group:
                cells = set(map(tuple, block))
                self.assertTrue(cells.isdisjoint(baseline))
                self.assertTrue(any((x-1, y) in baseline or (x, y-1) in baseline for x, y in cells))
                baseline.update(cells)
        self.assertEqual(len(baseline), 400)

    def test_terminal_count_and_intermediate_delta_are_checked(self):
        plan = seal(dict(kind="regional-campaign-plan", schemaVersion=1, request=dict(baseline="p", targetTotal=400),
                         groups=[[[[1, 1], [1, 2]]]]))
        for before, after in [(398, 400), (397, 399), (397, 400)]:
            proof = dict(priorTiles=before, totalTiles=after, passed=True, newTiles=2,
                         previousRevision="p", currentRevision="c")
            row = dict(added=["x1_y1", "x1_y2"], previous="p", worldRevision="c", verification=proof)
            receipt = seal(dict(kind="regional-campaign-certificate", schemaVersion=1, complete=True,
                                planRevision=plan["revision"], history=[row], worldRevision="c"))
            if (before, after) == (398, 400):
                verify_history(plan, receipt)
            else:
                with self.assertRaises(ValueError):
                    verify_history(plan, receipt)


class Cameras(unittest.TestCase):
    def setUp(self):
        self.queue = [dict(id=s, missing=n, attempts=1, refine=False)
                      for s, n in [("few", 1), ("many", 100), ("pair", 50)]]
        self.prior = dict(tiles=[dict(tile="pair", recoveryViews=dict(counts={"pair-outside-budget": 30}))])

    def test_unequal_demand_and_stable_allocation(self):
        jobs = allocate(self.queue, self.prior, 12, 3, revisit=False)
        self.assertEqual(jobs, allocate(list(reversed(self.queue)), self.prior, 12, 3, revisit=False))
        self.assertEqual({j["id"]: j["budget"] for j in jobs}, dict(few=2, many=12, pair=10))
        self.assertTrue(all("budget" not in r for r in self.queue))

    def test_recovery_prioritizes_reachable_pairs(self):
        jobs = allocate(self.queue, self.prior, 12, 1, revisit=True)
        self.assertEqual([(j["id"], j["refine"]) for j in jobs], [("pair", True)])

    def test_upper_bounds_include_zero_odd_and_small_limits(self):
        for limit in range(101):
            for revisit in (False, True):
                for owners in range(5):
                    result = allocate(self.queue, self.prior, limit, owners, revisit=revisit)
                    self.assertLessEqual(len(result), owners)
                    self.assertEqual(len(set(j["id"] for j in result)), len(result))
                    for job in result:
                        self.assertTrue(2 <= job["budget"] <= min(limit, 2*job["missing"]))
                        self.assertEqual(job["budget"] % 2, 0)
                    if limit < 2:
                        self.assertFalse(result)


class Resumption(unittest.TestCase):
    def test_resume_counts_all_batches_and_rejects_reuse_or_overspend(self):
        plan = dict(request=dict(targetTotal=400, count=4, photoLimit=12, frontier=list("abcde")),
                    selected=[dict(id=k) for k in "abcd"])

        def batch(owners, before):
            return dict(added=list(owners), walls=dict(camera=dict(allocated=16, selected=15, analyzed=14, newSegments=4)),
                        verification=dict(priorTiles=before, totalTiles=before+2, addedBuildings=50, addedProps=22,
                                          browserRoute=dict(residentAndReservedBytes=dict(maximum=500))))

        receipt = dict(history=[batch("ab", 396)], complete=False)
        state = progress(plan, receipt)
        self.assertEqual((state["reached"], state["remaining"]), (398, ["c", "d"]))
        receipt["history"].append(batch("cd", 398))
        receipt["complete"] = True
        state = progress(plan, receipt)
        self.assertEqual((state["reached"], state["camera"]["analyzed"]), (400, 28))
        receipt["history"][1]["walls"]["camera"]["allocated"] = 17
        with self.assertRaisesRegex(ValueError, "budget"):
            progress(plan, receipt)
        receipt["history"][1] = batch("bc", 398)
        with self.assertRaisesRegex(ValueError, "history"):
            progress(plan, receipt)


class OwnerRepair(unittest.TestCase):
    def test_only_pending_conflict_owners_can_be_replaced(self):
        from regional_campaign_repair import conflicted
        from regional_compose import locate_conflicts

        errors = [dict(type="cross-batch-prop-building", ids=["p", "b"]),
                  dict(type="cross-batch-reference-disagreement", tile="old",
                       missing=[["b", "new"]], unexpected=[["other", "new"]])]
        audit = dict(kind="cross-batch-validation", schemaVersion=1, passed=False,
                     edges=[], corners=[], ownership=dict(passed=False, errors=errors))
        with self.assertRaisesRegex(ValueError, "trace"):
            conflicted(audit, {"old"}, {"new"}, automatic=True)
        locate_conflicts(errors, {"new": dict(ownedBuildings=[dict(id="b", owner="new")])},
                         {"old": dict(instances=[dict(id="p", owner="old")])})
        self.assertEqual(conflicted(audit, {"old"}, {"new"}, automatic=True), {"new"})
        self.assertEqual(conflicted(audit, set(), {"new", "old"}, automatic=True), {"new", "old"})
        for frozen, pending in [({"old", "new"}, set()), ({"old"}, {"wrong"})]:
            with self.assertRaises(ValueError):
                conflicted(audit, frozen, pending, automatic=True)
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            conflicted(audit, {"old"}, {"new"})

    def test_replan_preserves_prefix_and_never_reuses_disputed_sectors(self):
        from unittest.mock import patch
        import regional_campaign_repair as repair

        rows = {(i, j): dict(id=f"x{i}_y{j}", index=[i, j], sourceSheets=["a"])
                for i in range(6) for j in range(2)}
        prefix = [[[0, 0], [0, 1]]]
        block = [[[1, 0], [1, 1], [2, 0], [2, 1]]]
        plan = seal(dict(request=dict(targetTotal=400, count=6, batchSize=4), groups=[prefix, block],
                         selected=[r for (i, j), r in rows.items() if i < 3], surveys=[], surveyDigests=[],
                         priorityScores={r["id"]: 1 for r in rows.values()}))
        prospective = (dict(revision="territory"), [], {(0, 0), (0, 1)},
                       {c: r for c, r in rows.items() if c[0] > 0})
        with patch.object(repair.planner, "prospects", return_value=prospective), \
                patch.object(repair.planner.expansion, "check_catalog"):
            output = repair.replace(plan, [{}], "certificate", {}, {}, {}, {}, None,
                                    {"x2_y1"}, "audit", "build")
            self.assertEqual(output["groups"][0], prefix)
            self.assertEqual(len(output["selected"]), 6)
            self.assertNotIn("x2_y1", {r["id"] for r in output["selected"]})
            with self.assertRaisesRegex(ValueError, "Damaged"):
                repair.replace(dict(plan, surveys=[{}]), [{}], "certificate", {}, {}, {}, {}, None,
                               {"x2_y1"}, "audit", "build")

    def test_failed_stage_can_only_defer_a_known_new_rectangle(self):
        from regional_campaign_repair import failed_packages

        fresh = dict(id="new", indices=[[1, 1], [1, 2]], fingerprint="a", params={})
        frozen = dict(id="old", indices=[[0, 1], [0, 2]], fingerprint="b", params=dict(seedRevision="p"))
        spec = dict(batches=[fresh, frozen])
        failed = dict(id="new", fingerprint="a", state="failed", currentStage="props")
        result = dict(batches=[dict(id="old", state="reused"), failed])
        pending = {"x1_y1", "x1_y2"}
        self.assertEqual(failed_packages(spec, result, pending), pending)
        for changed in [dict(sourceErrors={"a": "timeout"}), dict(batches=[failed]),
                        dict(batches=[dict(id="old", state="reused"), dict(failed, currentStage="area")]),
                        dict(batches=[dict(id="old", state="reused"), dict(failed, fingerprint="other")]),
                        dict(batches=[dict(failed, id="old", fingerprint="b"), dict(id="new", state="built")])]:
            with self.assertRaises(ValueError):
                failed_packages(spec, dict(result, **changed), pending)


class CertifiedExpansion(unittest.TestCase):
    def test_400_sector_reference(self):
        import json
        from pathlib import Path
        import zipfile

        from regional_campaign_check import coverage
        from regional_world import digest

        with zipfile.ZipFile(Path(__file__).resolve().parents[1]/"reference/scale-400.zip") as z:
            plan = json.loads(z.read("plan.json"))
            receipt = json.loads(z.read("certificate.json"))
            world = json.loads(z.read("world.json"))
            verify_history(plan, receipt)
            self.assertEqual(receipt["revision"], "1fe7ea260bcc9c83fc21ba730056ebc3ee79ff1d55dc72b68f65c887bde31e3f")
            self.assertEqual(seal({k: v for k, v in world.items() if k != "revision"}), world)
            self.assertEqual(world["revision"], receipt["worldRevision"])
            progress_report = progress(plan, receipt)
            self.assertEqual(json.loads(z.read("progress.json")),
                             seal(dict(kind="regional-expansion-progress", schemaVersion=1,
                                       certificate=receipt["revision"], **progress_report)))
            self.assertEqual([r["total"] for r in progress_report["batches"]], [366, 378, 390, 400])
            self.assertEqual(progress_report["camera"]["analyzed"], 353)
            added = {sid for row in receipt["history"] for sid in row["added"]}
            self.assertEqual(len(added), 46)
            for name in ["plan.json", "index/index.json", *(f"index/{sid}.json" for sid in sorted(added))]:
                self.assertEqual(digest(z.read(name)), receipt["files"][name])
            held = {sid for event in plan["repairs"] for sid in event["deferred"]}
            self.assertTrue(held.isdisjoint(added))
            self.assertEqual(len(held), 11)
            result = coverage(world, added)
            self.assertEqual(result["sectors"], 400)
            self.assertEqual(result["added"], dict(buildings=7031, props=11131,
                                                    terrainTotal=765486, terrainKnown=765486))
            self.assertEqual(result["total"]["buildings"], 55735)
            self.assertEqual(result["total"]["props"], 90816)
