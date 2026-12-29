"""Test campaign boundaries, target selection, failed gates and verified continuation."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import regional_campaign_delivery as delivery
import regional_campaign_plan as planner
from regional_campaign import atomic, seal
import regional_expansion_campaign as campaign
from regional_world import read


class Selection(unittest.TestCase):
    def test_accent_folding_and_half_open_grid(self):
        plan = dict(neighborhoods={"9": dict(name="UNION"), "10": dict(name="CENTRO")},
                    tiles=[dict(id="x0_y2", index=[0, 2], neighborhoodsM2={"9": 2, "10": 40}),
                           dict(id="x1_y2", index=[1, 2], neighborhoodsM2={"10": 70})])
        self.assertEqual(planner.scope(plan, "  Unión ", None), {"x0_y2"})
        self.assertEqual(planner.scope(plan, None, [0, 2, 1, 3]), {"x0_y2"})
        for name, grid in (("Un", None), ("Centro", [0, 2, 1, 3]), (None, [1, 2, 1, 3])):
            with self.assertRaises(ValueError):
                planner.scope(plan, name, grid)

    def test_exact_connected_expansion_above_twelve(self):
        rows = {(x, y): dict(sourceSheets=["s"]) for x in range(1, 13) for y in range(4)}
        groups = planner.batches(rows, {(0, 0)}, 46, 12)
        self.assertEqual(groups, planner.batches(dict(reversed(list(rows.items()))), {(0, 0)}, 46, 12))
        seen = {(0, 0)}
        for group in groups:
            self.assertTrue(2 <= len(planner.members(group)) <= 12)
            for block in group:
                cells = set(map(tuple, block))
                self.assertFalse(cells & seen)
                self.assertTrue(any(n in seen for c in cells for n in planner.growth.neighbors(c)))
                seen.update(cells)
        self.assertEqual(len(seen), 47)
        for count, cap in ((13, 2), (2, 13), (49, 8)):
            with self.assertRaises(ValueError):
                planner.batches(rows, {(0, 0)}, count, cap)
        with self.assertRaisesRegex(ValueError, "connect"):
            planner.batches(rows, {(-2, 0)}, 4, 12)

    def test_survey_windows_do_not_cross_block_edges(self):
        tiles = [dict(id=str(x), index=[x, 1], status="survey", edgeSteps=2) for x in range(-1, 22)]
        self.assertEqual(list(planner.windows({"tiles": tiles}, {"-1", "0", "15", "16"})),
                         [[-1, 1, 0, 2], [0, 1, 16, 2], [16, 1, 17, 2]])

    def test_targeted_photos_never_reassign_an_old_gap(self):
        queue = seal(dict(batches=[dict(batch=1, pending=["old", "new"], retained=[])]))
        narrowed = delivery.targeted(queue, {"new"})
        self.assertEqual(delivery.photos.pending(narrowed), ["new"])
        self.assertEqual(delivery.photos.pending(queue), ["old", "new"])
        self.assertNotEqual(queue["revision"], narrowed["revision"])


class Continuation(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.seed = campaign.Seed(self.root, "a", self.root/"index", self.root/"observations")
        self.plan = seal(dict(kind="regional-campaign-plan", schemaVersion=1, request={"baseline": "a", "photoLimit": 0},
                              groups=[[[[1, 1], [2, 1]]], [[[3, 1], [4, 1]]]]))

    def receipt(self, history):
        return seal(dict(kind="regional-campaign-certificate", schemaVersion=1, history=history,
                         complete=len(history) == 2, worldRevision=history[-1]["worldRevision"],
                         files={}, planRevision=self.plan["revision"]))

    def certify(self, seed, work, build, plan, history, token):
        revision = ["b", "c"][len(history)]
        self.assertEqual(seed.revision, ["a", "b"][len(history)])
        proof = dict(passed=True, currentRevision=revision, previousRevision=seed.revision, newTiles=2)
        record = dict(added=planner.members(plan["groups"][len(history)]), verification=proof,
                      previous=seed.revision, worldRevision=revision)
        receipt = self.receipt(history+[record])
        atomic(work/"delivery/certificate.json", receipt)
        return receipt

    def execute(self, root, seed, history, **kwargs):
        def build(args, spec):
            (args.out/"city").mkdir()
            atomic(args.out/"state/result.json", {})

        def restore(bundle, destination, expected):
            receipt = read(bundle/"certificate.json")
            self.assertEqual(receipt["revision"], expected)
            return campaign.Seed(destination, receipt["worldRevision"], None, None), self.plan, receipt

        with patch.object(campaign.Seed, "validate", return_value=({}, {})), \
                patch.object(campaign, "next_build", return_value={}), \
                patch.object(campaign.expansion, "build", build), patch.object(campaign, "restore", restore), \
                patch.object(campaign, "certify", side_effect=kwargs.get("action", self.certify)):
            return campaign.execute(seed, self.plan, history, root, {}, "roofer", None, kwargs.get("limit", 0))

    def test_interrupted_and_continuous_runs_agree(self):
        full = self.execute(self.root/"full", self.seed, [])
        first = self.execute(self.root/"partial", self.seed, [], limit=1)
        self.assertFalse(first["complete"])
        resumed = self.execute(self.root/"resume", campaign.Seed(self.root, "b", None, None), first["history"])
        self.assertEqual(resumed, full)
        self.assertTrue(full["complete"])

    def test_failure_never_advances_checkpoint(self):
        def fail(*args):
            if args[4]:
                raise ValueError("failed browser gate")
            return self.certify(*args)
        with self.assertRaisesRegex(ValueError, "browser"):
            self.execute(self.root, self.seed, [], action=fail)
        self.assertEqual(read(self.root/"latest.json")["worldRevision"], "b")
        self.assertFalse((self.root/"batch-002").exists())

    def test_certificate_covers_territory_and_restorable_handoffs(self):
        work = self.root/"build"
        atomic(work/"city/world.json", dict(revision="b", tiles=[{}, {}, {}]))
        products = dict(worldRevision="b", indexRevision="i")
        out = work/"delivery"
        proof = dict(passed=True, previousRevision="a", currentRevision="b", newTiles=2, totalTiles=3)

        def layers(*args, adaptive):
            self.assertFalse(adaptive)
            atomic(out/"index/index.json", dict(worldRevision="b", revision="i"))
            for name in ("preview/facades", "incremental/snapshot", "camera-queue"):
                atomic(out/(name+".json"), products)
            for name in ("pe", "ge"):
                atomic(out/(name+".json"), dict(worldRevision="b", tiles=[dict(id="x1_y1"), dict(id="x2_y1")]))
            return {}

        def extract(path, destination, revision):
            atomic(destination/"world.json", read(work/"city/world.json"))

        with patch.object(delivery, "wall_layers", layers), patch.object(delivery, "handoffs", return_value={}), \
                patch.object(delivery.territory, "build", return_value=dict(products, revision="t")), \
                patch.object(delivery, "browser_check", return_value=proof), patch.object(delivery.archive, "pack"), \
                patch.object(delivery.archive, "restore", extract), \
                patch.object(campaign.Seed, "validate", return_value=(read(work/"city/world.json"), {"revision": "i"})):
            parent = campaign.Seed(self.root, "a", self.root/"index", self.root/"observations", certificate="parent")
            receipt = delivery.certify(parent, work, {}, self.plan, [], None)
            self.assertEqual(receipt["history"][0]["sourceCertificate"], "parent")
            self.assertIn("territory.json", receipt["files"])
            restored, _, _ = campaign.restore(out, work/"second", receipt["revision"])
            self.assertEqual(restored.revision, "b")
            self.assertEqual(restored.certificate, receipt["revision"])
            atomic(out/"ge.json", {})
            with self.assertRaisesRegex(ValueError, "damaged"):
                campaign.restore(out, work/"third", receipt["revision"])

    def test_corrupt_artifacts_and_broken_revision_chain(self):
        full = self.execute(self.root, self.seed, [])
        folder = self.root/"batch-002"
        atomic(folder/"plan.json", self.plan)
        atomic(folder/"unexpected.json", {})
        with self.assertRaisesRegex(ValueError, "damaged"):
            campaign.restore(folder, self.root/"restored", full["revision"])
        full["history"][1]["previous"] = "a"
        with self.assertRaisesRegex(ValueError, "chain"):
            campaign.verify_history(self.plan, self.receipt(full["history"]))


class MunicipalIntegration(unittest.TestCase):
    def test_reviewed_edge_uses_only_municipal_neighborhood_and_frozen_owners(self):
        from regional_expansion import neighborhoods, sources, builder
        from regional_world import GRID
        from world_grid import tile_id

        data = sources.load(sources.SOURCE)
        catalog = dict(sheetCount=len(data["sheets"]), sheets=[
            dict(id=s["id"], bounds=s["bounds"], url="https://example.org/sheet" if s["available"] else None)
            for s in data["sheets"]])
        districts = neighborhoods.Geography(read(neighborhoods.REFERENCE))
        index = read(planner.territory.INDEX)
        request = dict(baseline=index["worldRevision"], neighborhood="Capurro Bella Vista", bounds=None,
                       count=2, batchSize=2, photoLimit=0)
        plan = planner.prepare(request, index, data, districts, catalog, [sources.ROOT/"edge-survey.json"])
        self.assertEqual(plan["eligible"], 3)
        self.assertEqual(len(plan["groups"]), 1)
        self.assertNotIn("x-24_y2", planner.members(plan["groups"][0]))
        target = read(planner.territory.GROWTH/"target.json")["targets"]["growth-300"]
        blocks = list(target["includeBatches"].values())+target["freshBatches"]
        world = dict(revision=index["worldRevision"], grid=GRID,
                     tiles=[dict(id=tile_id(*cell), index=cell) for cell in target["indices"]],
                     regions=[dict(id=f"region-{i}", tileIds=[tile_id(*c) for c in block], revision="b"*64)
                              for i, block in enumerate(blocks)])
        build = planner.next_build(plan, 0, world, catalog)
        builder.validate_plan(build)
        self.assertTrue(build["requireFrozenSeed"])
        self.assertEqual((build["seedCombinedRevision"], build["targetTiles"]), (index["worldRevision"], 302))

    def test_missing_accessibility_stops_delivery(self):
        with TemporaryDirectory() as tmp:
            d = Path(tmp)
            atomic(d/"world.json", dict(revision="world", tiles=[dict(id="x1_y1")]))
            atomic(d/"index/index.json", dict(worldRevision="world", revision="index"))
            atomic(d/"preview/facades.json", dict(worldRevision="world", indexRevision="index",
                                                  tiles=[dict(id="x1_y1")]))
            with self.assertRaisesRegex(ValueError, "pedestrian network.*x1_y1"):
                delivery.handoffs(d, d, ["x1_y1"])
