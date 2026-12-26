"""Conservative territorial recovery gates."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

import numpy as np
import shapely as sh

from regional_campaign import atomic
from regional_recovery_geometry import reconcile, solid, validate_solid
from regional_recovery_photos import changes, inventory
from regional_recovery_props import review, tree_links
from regional_world import digest


class RecoveryGeometry(unittest.TestCase):
    def setUp(self):
        self.terrain = dict(meta=dict(bounds=[0, 0, 256, 256], origin=[0, 0, 0]), h=np.ones((129, 129)))
        self.outline = sh.box(0, 0, 8, 8).difference(sh.box(2, 2, 5, 5))

    def test_closed_shell_keeps_courtyard_and_positive_volume(self):
        mesh, reason = solid(self.outline, 7, self.terrain, [])
        self.assertIsNone(reason)
        v, f = mesh["v"], mesh["f"]
        np.testing.assert_equal(np.unique(v[:, 1]), [1, 8])
        a, b, c = v[f].transpose(1, 0, 2)
        self.assertAlmostEqual((a*np.cross(b, c)).sum()/6, 7*self.outline.area)
        with self.assertRaisesRegex(ValueError, "solid"):
            validate_solid(v, f[:-1], self.outline.area)

    def test_skip_unsubstantiated_or_conflicting_buildings(self):
        for value in (0, None, float("nan"), 300):
            self.assertEqual(solid(self.outline, value, self.terrain, [])[1], "unsupported-height")
        self.assertEqual(solid(sh.box(-1, 0, 20, 20), 6, self.terrain, [])[1], "needs-neighbor-terrain")
        self.assertEqual(solid(self.outline, 6, self.terrain, [sh.box(7, 0, 9, 4)])[1], "footprint-conflict")
        for value in (float("nan"), 5):
            self.terrain["h"][0, 0] = value
            self.assertEqual(solid(self.outline, 6, self.terrain, [])[1], "unsupported-ground")

    def test_mutual_exclusivity_and_context_veto(self):
        models = {"a": (dict(owner="A"), self.outline)}
        local = [(10, self.outline)]
        self.assertEqual(reconcile(local, models, {"a"})[0]["proposedId"], "a")
        split = local+[(11, sh.box(0, 0, 1, 1))]
        self.assertTrue(all(r["proposedId"] is None for r in reconcile(split, models, {"a"})))
        models["outside"] = (dict(owner="B"), sh.box(0, 0, 2, 2))
        self.assertIsNone(reconcile(local, models, {"a"})[0]["proposedId"])
        self.assertEqual(reconcile(local, models, set()), [])


class RecoveryProps(unittest.TestCase):
    def setUp(self):
        self.tree = dict(kind="tree", id="1", worldPosition=[10, 10, 3], species="Laurel", heightM=7.5,
                         heightSource="generic-estimate", radiusM=1.8, placementRadiusM=.15,
                         reviewReason="no-matching-2024-canopy", prototype="tree")
        self.source = [[0, 0, 3, 3, 1.2, "Laurel"]]
        self.road = sh.box(0, 0, 9.9, 15)

    def test_unique_species_and_height_evidence_only(self):
        original = deepcopy(self.tree)
        links = tree_links([self.tree], self.source, [10, 10])
        items, rows = review([self.tree], self.source, links, self.road)
        self.assertEqual(items[0]["heightM"], 3)
        self.assertEqual(rows[0]["preview"]["previewScale"], [1.2, 3, 1.2])
        self.assertEqual(self.tree, original)
        self.assertEqual(tree_links([self.tree]*2, self.source*2, [10, 10]), {})
        self.assertEqual(tree_links([self.tree, dict(self.tree, id="2")], self.source, [10, 10]), {})
        self.assertEqual(tree_links([self.tree], self.source, [11, 10]), {})
        for entry in ([0, 0, 3, 3, 1.2, "LiDAR"], [0, 0, 3, 3, 6, "Laurel"], [0, 0, 9, 3, 1.2, "Laurel"]):
            links = tree_links([self.tree], [entry], [10, 10])
            self.assertEqual(review([self.tree], [entry], links, self.road)[0], [original])
        measured = dict(self.tree, heightSource="municipal-height", heightM=3.5)
        self.assertEqual(review([measured], self.source, {"1": 0}, self.road)[0][0]["heightM"], 3.5)

    def test_road_risk_never_removes_inventory_or_moves_a_stop(self):
        peak = dict(self.tree, evidence="inferred-lidar-canopy", reviewReason="canopy-peak-not-surveyed-trunk")
        stop = dict(id="2", kind="bus_stop", prototype="bus_shelter", shelter=True, worldPosition=[10, 10, 3],
                    reviewReason="sidewalk-blockage", placementRadiusM=1.58, previewScale=[1, 1, 1])
        del peak["placementRadiusM"]  # Legacy sector
        output, rows = review([peak, stop, dict(self.tree, id="3")], [], {}, self.road)
        self.assertFalse(rows[0]["preview"]["visible"])
        self.assertEqual([i["id"] for i in output], ["2", "3"])
        self.assertEqual(output[0]["prototype"], "bus_stop")
        self.assertEqual(output[0]["worldPosition"], stop["worldPosition"])
        self.assertEqual(review([peak], [], {}, sh.Polygon())[0], [peak])


class RecoveryPhotos(unittest.TestCase):
    def test_count_only_new_measurements_and_preserve_wall_identity(self):
        prior = dict(building="b", endpoints=[[1, 2], [3, 4]], appearance=None)
        measured = dict(prior, appearance=dict(tintSRGB=[.1, .2, .3]))
        before = dict(A=dict(a=prior, b=measured))
        after = dict(A=dict(a=measured, b=measured))
        camera = dict(worldRevision="w", priorRevision="p", analyzed=2, selected=3)
        row = changes(before, after, camera)["sectors"][0]
        self.assertEqual(row["missingBefore"], 1)
        self.assertEqual(row["pending"], [])
        self.assertEqual(row["recovered"], [dict(wallId="a", **measured)])
        self.assertFalse(changes(after, after, camera)["sectors"][0]["recovered"])
        for invalid in ({}, dict(A=dict(b=measured)), dict(A=dict(a=prior, b=prior)),
                        dict(A=dict(a=dict(measured, building="c"), b=measured))):
            with self.assertRaises(ValueError):
                changes(before, invalid, camera)

    def test_no_front_sector_and_hash_verification(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            atomic(folder/"A.json", dict(id="A", buildings=[]))
            entry = dict(id="A", sha256=digest((folder/"A.json").read_bytes()), fronts=0, missingPhotos=0)
            atomic(folder/"index.json", dict(tiles=[entry]))
            self.assertEqual(inventory(folder, {"A"}), {"A": {}})
            with self.assertRaisesRegex(ValueError, "scope"):
                inventory(folder, {"A", "B"})
            atomic(folder/"A.json", {})
            with self.assertRaisesRegex(ValueError, "Damaged"):
                inventory(folder, {"A"})


class RiveraRecovery(unittest.TestCase):
    def test_pilot_review_bundle(self):
        from regional_campaign import seal
        from regional_rivera import ROOT
        from regional_seams import primitives
        from regional_world import glb_json, read

        reference = ROOT/"pipeline/reference"
        pilot = read(reference/"rivera/rivera.json")
        folder = reference/"recovery"
        report = read(folder/"recovery.json")
        photos = read(folder/"photos.json")
        for record in (report, photos):
            self.assertEqual(record, seal({k: v for k, v in record.items() if k != "revision"}))
            self.assertEqual(record["worldRevision"], pilot["worldRevision"])
        self.assertEqual(report["certificate"], pilot["certificate"])
        self.assertEqual(report["localInputs"]["city.b64.txt"], pilot["localMesh"])
        self.assertTrue(report["reviewOnly"])
        for name, expected in report["files"].items():
            self.assertEqual(digest((folder/name).read_bytes()), expected)
        summary = report["totals"]
        self.assertEqual((summary["estimated"], summary["flagged"], summary["propPreviews"]), (3, 289, 6))
        self.assertEqual((summary["measured"], summary["missing"], photos["analyzed"]), (2, 50, 46))
        baseline = {s["id"]: s["appearance"]["missingPhotos"] for s in pilot["sectors"]}
        self.assertEqual({s["id"] for s in photos["sectors"]}, {"x1_y-7", "x1_y-8"})
        for s in photos["sectors"]:
            ids = s["pending"]+[w["wallId"] for w in s["recovered"]]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertEqual(len(ids), baseline[s["id"]])
        for sector in report["sectors"]:
            if sector["supplement"]:
                meshes = primitives((folder/sector["supplement"]).read_bytes())
                self.assertEqual(meshes.keys(), {b["id"] for b in sector["rejected"]})
                for b in sector["rejected"]:
                    validate_solid(*meshes[b["id"]], b["areaM2"])
            props = glb_json((folder/sector["replaceProps"]).read_bytes())
            names = {n["name"] for n in props["nodes"]}
            missing = {r["id"] for r in sector["flagged"] if r.get("preview", {}).get("visible") is False}
            self.assertEqual(len(names), sector["instances"]-len(missing))
            self.assertFalse(names & missing)
        matches = report["matches"]
        proposals = [m["proposedId"] for m in matches if m["proposedId"]]
        self.assertEqual(len(set(proposals)), len(proposals))
        self.assertEqual(len(proposals), 271)
        self.assertFalse(any(m["automaticSuppression"] for m in matches))
        storefront = next(m for m in matches if m["localId"] == 879)
        for key in ("candidates", "proposedId", "projectedRoofM2"):
            self.assertEqual(storefront[key], pilot["storefront"][key])
