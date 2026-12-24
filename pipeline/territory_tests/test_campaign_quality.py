"""Automatic repair, camera allocation, legacy geometry and delivery gates."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import regional_expansion_campaign as campaign
from regional_campaign import atomic, seal
from regional_campaign_delivery import inventory
from regional_campaign_navigation import projected
from regional_campaign_photos import priorities, targets
from regional_campaign_quality import fidelity, verify
from regional_world import digest, read


class AutomaticRecovery(unittest.TestCase):
    def setup_run(self, failures, attempts=2, diagnostic=True):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        first = dict(groups=[[[[1, 1], [2, 1]]]], revision="old")
        next_plan = dict(groups=[[[[3, 1], [4, 1]]]], revision="new", repairs=[{}])
        self.calls = []
        seed = campaign.Seed(None, "frozen", None, None)

        def reconstruct(seed, work, build, roofer, diagnostics):
            self.calls.append((seed.revision, build))
            atomic(diagnostics/"build.json", {})
            if len(self.calls) <= failures:
                if diagnostic:
                    atomic(diagnostics/"cross-batch-audit.json", {})
                raise ValueError("seam conflict")

        def certify(seed, work, build, plan, history, token):
            self.assertEqual(plan, next_plan)
            atomic(work/"delivery/plan.json", plan)
            return dict(history=[{}], revision="certificate", worldRevision="updated", complete=True)

        with patch.object(campaign.Seed, "validate", return_value=({}, {})), \
                patch.object(campaign, "next_build", side_effect=lambda plan, *_: plan["revision"]), \
                patch.object(campaign, "reconstruct", reconstruct), patch.object(campaign, "certify", certify), \
                patch.object(campaign, "assess", return_value=({"x1_y1"}, "audit", "spec")), \
                patch.object(campaign, "replace", return_value=next_plan), patch.object(campaign, "verify_history"):
            campaign.execute(seed, first, [], self.root, {}, None, None, 1, repair_limit=attempts)

    def test_retry_does_not_consume_a_batch_or_modify_the_parent(self):
        self.setup_run(1)
        self.assertEqual(self.calls, [("frozen", "old"), ("frozen", "new")])
        self.assertEqual(read(self.root/"latest.json")["worldRevision"], "updated")
        self.assertEqual(read(self.root/"plan.json")["revision"], "new")
        self.assertEqual(read(self.root/"diagnostics/batch-001-retry-1/original.json")["revision"], "old")

    def test_budget_exhaustion_and_unrelated_failure_are_closed(self):
        for limit, evidence, count in ((1, True, 2), (0, True, 1), (2, False, 1)):
            with self.assertRaisesRegex(ValueError, "seam conflict"):
                self.setup_run(3, limit, evidence)
            self.assertEqual(len(self.calls), count)
            self.assertFalse((self.root/"latest.json").exists())


class CameraPolicy(unittest.TestCase):
    def test_pair_budgets_priority_and_scope(self):
        index = dict(tiles=[dict(id=s, fronts=n, missingPhotos=m)
                            for s, n, m in (("a", 10, 1), ("b", 10, 10), ("c", 1, 0), ("d", 12, 12))])
        prior = dict(tiles=[dict(tile="a", truncated=True)])
        queue = priorities(index, prior, {"a", "b", "c"}, 8)
        self.assertEqual([(j["id"], j["budget"]) for j in queue], [("b", 8), ("a", 2)])
        self.assertTrue(queue[1]["refine"])
        self.assertEqual(priorities(index, prior, {"b"}, 1)[0]["budget"], 0)

    def test_exclude_measured_and_protected_walls_and_reject_drift(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            rows = [dict(wallId="protected"), dict(wallId="gap"), dict(wallId="measured", appearance={})]
            atomic(folder/"a.json", dict(id="a", buildings=[dict(fronts=rows)]))
            entry = dict(id="a", sha256=digest((folder/"a.json").read_bytes()), missingPhotos=2)
            self.assertEqual(targets(folder, entry, {"protected"}), {"gap"})
            atomic(folder/"a.json", {})
            with self.assertRaisesRegex(ValueError, "Damaged"):
                targets(folder, entry, set())


class Quality(unittest.TestCase):
    def test_archived_triangles_preserve_ground_holes_and_orientation(self):
        vertices = np.array([[0, 5, 0], [0, 5, -3], [2, 5, 0]])
        poly = projected((vertices, np.array([[0, 1, 2]])), [100, 200, 0])
        self.assertEqual(poly.bounds, (100, 200, 102, 203))
        self.assertEqual(poly.area, 3)
        self.assertTrue(projected(None, [0, 0]).is_empty)

    def test_unobserved_does_not_mean_measured(self):
        tile = dict(id="x0_y0", coverage=dict(surfaces={}, terrainKnown=8, terrainTotal=9))
        entry = dict(fronts=0, measuredTints=0, missingPhotos=0, buildings=0)
        result = fidelity(tile, entry, dict(walls=[]), dict(triangles=[[]]), [0], True)
        self.assertIsNone(result["measuredFraction"])
        self.assertEqual(result["walkableTriangles"], 0)
        self.assertIn("accessibility-survey-unavailable", result["review"])
        self.assertIn("terrain-gaps", result["review"])
        with self.assertRaisesRegex(ValueError, "evidence mismatch"):
            fidelity(tile, entry, dict(walls=[dict(appearanceSource="mapillary")]), {}, [], True)

    def test_reject_damaged_integration_asset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for key in ("quality", "pe", "ge"):
                atomic(root/(key+".json"), dict(worldRevision="w", indexRevision="i", tiles=[dict(id="a")]))
            atomic(root/"network.json", dict(portals=[]))
            receipt = seal(dict(worldRevision="w", indexRevision="i", sectors=["a"], files=inventory(root)))
            atomic(root/"integration.json", receipt)
            verify(root, receipt["revision"])
            atomic(root/"network.json", {})
            with self.assertRaisesRegex(ValueError, "Damaged"):
                verify(root, receipt["revision"])
