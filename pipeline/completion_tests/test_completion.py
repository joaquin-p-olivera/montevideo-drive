from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from shapely import box

import regional_adaptive_sources as sources
import regional_completion as layer
import regional_completion_sources as catalogs
from regional_campaign import atomic, seal
from regional_completion_check import check
from regional_fronts_preview import modules
from regional_world import GRID, digest, encoded, read


def measured(index, x, material="brick", style="house", tint=.5):
    sample = dict(wallId=str(index), appearance=dict(estimatedMaterial=material, confidence="higher",
                                                     tintSRGB=[tint]*3))
    return layer.Building(str(index), (x, 3), 6., 5., style, sample)


class Neighborhood(unittest.TestCase):
    def test_same_owner_and_blind_prediction(self):
        b = measured(1, 0)
        model = layer.Neighborhood([b])
        self.assertEqual(model.estimate(b)["basis"], "same-building")
        self.assertEqual(model.estimate(b, holdout=True), layer.palette(b))

    def test_ties_are_stable_and_bounded(self):
        b = measured(0, 0)
        rows = [measured(i, 5) for i in range(1, 14)] + [b, measured(14, 1, style="tower")]
        result = layer.Neighborhood(rows).estimate(b, holdout=True)
        self.assertEqual(result, layer.Neighborhood(reversed(rows)).estimate(b, holdout=True))
        self.assertEqual(result["basis"], "nearby")
        self.assertEqual(len(result["references"]), 9)
        self.assertFalse({"0", "14"} & set(result["references"]))
        self.assertEqual(result["material"], "brick")

    def test_minimum_and_radius(self):
        b = measured(0, 0)
        for x, basis in ((120, "nearby"), (320, "district"), (321, "palette")):
            rows = [measured(1, 1), measured(2, 2), measured(3, x), measured(4, 3, style="tower")]
            self.assertEqual(layer.Neighborhood(rows).estimate(b, holdout=True)["basis"], basis)

    def test_material_needs_agreement(self):
        rows = [measured(1, 5), measured(2, 5), measured(3, 6, "concrete")]
        self.assertEqual(layer.Neighborhood(rows).estimate(measured(0, 0), holdout=True)["material"], "plaster")

    def test_openings_fit_and_repeat(self):
        for length in (.8, 1.31, 7., 15.):
            for height in (2.5, 9., 35.):
                plan = layer.design(measured(0, 0), length, height)
                slots = layer.openings(plan, length, height, True)
                self.assertEqual(slots, layer.openings(plan, length, height, True))
                self.assertEqual(sum(s["kind"] == "door" for s in slots), int(length >= 1.3))
                for slot in slots:
                    x, y, w, h = slot["rectM"]
                    self.assertTrue(0 <= x < x+w <= length and 0 <= y < y+h <= height)
                    self.assertEqual(slot["status"], "procedural")


class Fixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root/"index"
        self.out = self.root/"results"
        self.fronts = []
        for ends in ([[0., 0.], [6., 0.]], [[6., 0.], [6., 6.]]):
            self.fronts.append(dict(wallId=digest(encoded(["b", ends]))[:24], endpoints=ends, baseM=8.,
                                    heightM=5., planeErrorM=.01, reverseAlong=False))
        self.fronts[0]["appearance"] = measured(1, 0).sample["appearance"]
        self.row = dict(id="b", fronts=self.fronts)
        self.tile = dict(id="x0_y0", buildings=[self.row])
        self.path = self.folder/"x0_y0.json"
        atomic(self.path, self.tile)
        entry = dict(id="x0_y0", sha256=digest(self.path.read_bytes()), measuredTints=1, missingPhotos=1, fronts=2)
        self.index = dict(kind="regional-front-index", schemaVersion=1, crs=GRID["crs"], tiles=[entry],
                          worldRevision="world", observationRevision="campaign",
                          totals=dict(measuredTints=1, missingPhotos=1, fronts=2, buildingsWithFronts=1))
        atomic(self.folder/"index.json", seal(self.index))

    def test_only_missing_walls_change(self):
        report = layer.build(self.folder, self.out)
        values = layer.estimates_for(self.out, report, self.tile)
        self.assertEqual(check(self.folder, self.out)["basis"], {"same-building": 1})
        building = (dict(id="b", heightM=5.), box(0, 0, 6, 6))
        original = modules(self.row, [0, 0, 0], building)
        updated = modules(self.row, [0, 0, 0], building, values)
        self.assertEqual(sum(o["kind"] == "door" for w in updated for o in w["openings"]), 1)
        for a, b in zip(original, updated):
            if a["appearanceSource"] == "mapillary":
                self.assertEqual(a, b)
            else:
                self.assertEqual(b["estimate"]["basis"], "same-building")
                self.assertEqual(b["confidence"], "procedural")
                self.assertEqual(b["material"], "brick")
        self.assertEqual(report, layer.build(self.folder, self.root/"repeat"))
        self.assertEqual(report, layer.manifest(self.out, seal(self.index)))

    def test_stale_and_misassigned_layer_rejected(self):
        report = layer.build(self.folder, self.out)
        with self.assertRaises(ValueError):
            layer.manifest(self.out, seal(dict(self.index, observationRevision="updated")))
        self.fronts[1]["appearance"] = self.fronts[0].pop("appearance")
        with self.assertRaises(ValueError):
            layer.estimates_for(self.out, report, self.tile)
        (self.out/self.path.name).write_bytes(b"{}")
        with self.assertRaises(ValueError):
            layer.estimates_for(self.out, report, self.tile)

    def test_damaged_input_rejected_before_output(self):
        self.path.write_bytes(b"{}")
        with self.assertRaises(ValueError):
            layer.build(self.folder, self.out)
        self.assertFalse(self.out.exists())

    def queue(self, n):
        ids = ["x%d_y0" % i for i in range(n+1)]
        index = seal(dict(self.index, tiles=[dict(id=sid) for sid in ids]))
        atomic(self.folder/"index.json", index)
        gaps = seal(dict(kind="photo-gaps", schemaVersion=1, index=index["revision"], observations="campaign",
                         sectors=[dict(sector=sid, reviewSources=sid != ids[-1]) for sid in ids],
                         summary=dict(reviewSources=n)))
        atomic(self.root/"gaps.json", gaps)

    def test_resume_partial_catalog_across_batches(self):
        self.queue(26)
        def fake(p, sid, bounds, bbox):
            if sid == "x5_y0" and p == "commons":
                return dict(status="unavailable", checkedUTC="t")
            return dict(sources.summary({1: ("CC BY 4.0", 0)}, True, 0, True), checkedUTC="t")
        with patch.object(catalogs, "probe", side_effect=fake) as request:
            catalogs.discover(self.root, self.out)
            self.assertEqual(request.call_count, 52)
        with patch.object(sources, "commons", return_value=sources.summary({}, False, 0, True)) as retry:
            catalogs.discover(self.root, self.out)
            retry.assert_called_once()
        with patch.object(catalogs, "probe") as request:
            catalogs.discover(self.root, self.out)
            request.assert_not_called()
        stats = read(self.out/"summary.json")["providers"]["commons"]
        self.assertEqual(stats["status"], {"ok": 1, "capped": 25})
        self.assertEqual(stats["distinctReferences"], 1)
        self.assertEqual(stats["withHeading"], 1)
        self.queue(25)
        with self.assertRaises(ValueError):
            catalogs.discover(self.root, self.out)

    def test_no_candidates_and_invalid_report(self):
        self.queue(0)
        with patch.object(catalogs, "probe") as request:
            self.assertEqual(catalogs.discover(self.root, self.out), {})
            request.assert_not_called()
        atomic(self.folder/"index.json", seal(self.index))
        with self.assertRaises(ValueError):
            catalogs.discover(self.root, self.out)

    def test_unsafe_reference_and_provider_errors(self):
        with self.assertRaises(ValueError):
            sources.summary({"secret?token=test": ("unknown", 0)}, False, 0, True)
        with patch.object(sources, "commons", side_effect=TimeoutError()):
            self.assertEqual(catalogs.probe("commons", "x0_y0", (), ())["status"], "unavailable")
