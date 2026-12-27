import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from shapely.geometry import box, mapping
from shapely import normalize

from regional_campaign import seal
import regional_campaign_backup as vault
from regional_campaign_capacity import forecast
from regional_campaign_deferred import corrections, rectangles
from regional_campaign_sightlines import angle, candidates
from regional_recovery_views import RecoveryPass
from regional_urban import pin_boundary
from regional_world import digest, index_of


class DeferredCampaign(unittest.TestCase):
    def test_exact_400_frontier(self):
        with zipfile.ZipFile(Path(__file__).parents[1]/"reference/scale-400.zip") as z:
            world = json.loads(z.read("world.json"))
            prior = json.loads(z.read("plan.json"))
        cells = {index_of(sid) for row in prior["repairs"] for sid in row["deferred"]}
        baseline = {tuple(t["index"]) for t in world["tiles"]}
        blocks = rectangles(cells, baseline, 12)
        self.assertEqual(sorted(map(len, blocks)), [1, 1, 1, 1, 1, 6])
        self.assertEqual({tuple(c) for group in blocks for c in group}, cells)
        with self.assertRaises(ValueError):
            rectangles(cells, baseline, 10)
        with self.assertRaises(ValueError):
            rectangles(cells, set(), 12)

    def test_marker_and_inferred_tree_only(self):
        tile = dict(id="old", missingBuildingReferences=[dict(id="b")])
        records = {"b": dict(geometry=mapping(box(0, 0, 10, 10)))}
        bus = dict(id="a", kind="bus_stop", prototype="bus_shelter", shelter=True, worldPosition=[-.5, 1, 1])
        tree = dict(id="t", kind="tree", evidence="inferred-lidar-canopy", radiusM=5, worldPosition=[-.2, 3, 0],
                    reviewReason="canopy-peak-not-surveyed-trunk")
        items, trace = corrections(tile, [bus, tree], records)
        self.assertEqual([i["prototype"] for i in items], ["bus_stop"])
        self.assertEqual(items[0]["worldPosition"], bus["worldPosition"])
        self.assertNotIn("placementRadiusM", items[0])
        self.assertEqual(bus["prototype"], "bus_shelter")
        self.assertEqual(len(trace), 2)
        self.assertEqual(corrections(tile, [dict(bus, placementRadiusM=1.58)], records)[0][0]["placementRadiusM"], .16)
        for obj in (dict(tree, evidence="surveyed"), dict(bus, worldPosition=[1, 1, 1])):
            with self.assertRaises(ValueError):
                corrections(tile, [obj], records)

    def test_pin_only_unique_same_parcel_geometry(self):
        shape = normalize(box(0, 0, 10, 10))
        key = "mvd-"+digest(shape.wkb)[:24]
        props = dict(owner="new", parcel="a")
        boundary = {key: dict(properties=props, geometry=mapping(shape))}
        old = dict(props, id="previous", geometry=box(0, 0, 10, 10.2))
        areas = dict(new=dict(meta=dict(bounds=[-5, -5, 8, 12])))
        for found in ({"previous": dict(old, parcel="other")}, {"previous": old, "alt": dict(old, id="alt")}):
            with self.assertRaises(ValueError):
                pin_boundary(found, boundary, areas)
        found = {"previous": old}
        self.assertEqual(pin_boundary(found, boundary, areas)[0]["previous"], "previous")
        self.assertEqual(list(found), [key])
        self.assertEqual(found[key]["references"], ["new"])

    def test_compare_complete_pair_allocations_before_download(self):
        job = RecoveryPass(False)
        photos = dict(a=(0, 0), b=(1, 0), c=(3, 0))

        def select(*args, missing_views, **kwargs):
            missing_views.update(dict(a={1}, b={1}, c={1}))
            return ["a", "b"], 0

        with patch("regional_revisit_views.inventory", return_value=(photos, False)), \
                patch("regional_revisit_views.select", side_effect=select), \
                patch("regional_revisit_views.pair_support", return_value=None), \
                patch("regional_mapillary.location", side_effect=lambda x: x):
            _, _, keys, paired = job.select(None, "", set(), {}, None, None, 2, {})
        self.assertEqual((job.baseline_pairs, paired, len(keys)), (0, 1, 2))
        self.assertIn("c", keys)

    def test_metadata_is_review_only_and_deduplicated(self):
        self.assertEqual(angle("179/2"), 89.5)
        for value in ("invalid", "1/0", 360, -1, None):
            self.assertIsNone(angle(value))
        wall = dict(wallId="w", endpoints=[[-1, 20], [1, 20]], missing="no-fresh-pair")
        row = dict(id="12", position=[0, 0], headingDeg=359, licenseLabel="CC0-1.0")
        record = dict(commons=dict(references=[row, dict(row, id="13", headingDeg=180),
                                                dict(row, id="14", licenseLabel="unknown")]))
        result = candidates([dict(id="new", fronts=[wall, dict(wallId="done")])],
                            dict(old=record, new=record), "index")
        self.assertTrue(result["reviewOnly"])
        self.assertEqual(len(result["matches"]), 1)
        self.assertEqual([v["id"] for v in result["matches"][0]["views"]], ["12"])
        self.assertNotIn("mapillary", wall)

    def test_capacity_counts_cells_once_and_exposes_uncertain_cells(self):
        rows = [dict(id=i, status=status, sourceSheets=["a"], edgeSteps=steps, zonesM2={"urban": 4, "rural": 6})
                for i, (status, steps) in enumerate([("certified", 0), ("survey", 1), ("survey", None)])]
        territory = seal(dict(kind="regional-territory", schemaVersion=1, worldRevision="w", tiles=rows))
        proof = dict(totalTiles=1, browserRoute=dict(residentAndReservedBytes=dict(maximum=45)))
        receipt = dict(worldRevision="w", revision="c", history=[dict(verification=proof)])
        result = forecast(territory, receipt)
        self.assertEqual(result["urban"], result["department"])
        self.assertEqual(result["urban"]["needsReview"], 1)
        self.assertEqual(result["urban"]["campaigns"], 1)
        self.assertEqual(result["urban"]["lidarSheets"], 1)
        with self.assertRaises(ValueError):
            forecast(territory, dict(receipt, worldRevision="other"))

    def test_multipart_roundtrip_and_tampering(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(vault, "validate", return_value=({"files": {}}, "r")):
            base = Path(tmp)
            for path in ("checkpoint/certificate.json", "history/observations.json", "history/integration.json"):
                target = base/path
                target.parent.mkdir(exist_ok=True)
                target.write_text("{}")
            manifest = vault.pack(base, base/"archive", "cert", size=60)
            self.assertGreater(len(manifest["parts"]), 1)
            vault.unpack(base/"archive", base/"restored", "cert")
            self.assertEqual((base/"restored/history/integration.json").read_text(), "{}")
            with self.assertRaises(ValueError):
                vault.unpack(base/"archive", base/"wrong", "other")
            (base/"archive/checkpoint-0000.part").write_bytes(b"bad")
            with self.assertRaises(ValueError):
                vault.unpack(base/"archive", base/"damaged", "cert")


class CertifiedRecovery(unittest.TestCase):
    def test_frozen_layers_and_exact_recovery(self):
        from regional_campaign_check import coverage
        from regional_campaign_scale import progress
        from regional_expansion_campaign import verify_history

        root = Path(__file__).parents[1]/"reference"
        with zipfile.ZipFile(root/"scale-400.zip") as parent, zipfile.ZipFile(root/"deferred-411.zip") as result:
            plan = json.loads(result.read("plan.json"))
            receipt = json.loads(result.read("certificate.json"))
            verify_history(plan, receipt)
            self.assertEqual(receipt["revision"], "8209e9b1cd59e4fe696767b2ae6fc5dd469a49a3f3eefc826fbbcd14a282748b")
            self.assertEqual(plan["request"]["parentCertificate"], json.loads(parent.read("certificate.json"))["revision"])
            old = json.loads(parent.read("world.json"))
            new = json.loads(result.read("world.json"))
            self.assertEqual(plan["request"]["parentWorld"], old["revision"])
            self.assertEqual(new["revision"], receipt["worldRevision"])
            self.assertEqual(seal({k: v for k, v in new.items() if k != "revision"}), new)
            held = {sid for row in json.loads(parent.read("plan.json"))["repairs"] for sid in row["deferred"]}
            added = set(receipt["history"][0]["added"])
            self.assertEqual(added, held)
            self.assertEqual(progress(plan, receipt)["remaining"], [])
            self.assertEqual(coverage(new, added)["added"],
                             dict(buildings=1994, props=2734, terrainTotal=183051, terrainKnown=183051))
            for name in ["plan.json", "index/index.json", *(f"index/{sid}.json" for sid in added)]:
                self.assertEqual(digest(result.read(name)), receipt["files"][name])
            tiles = {t["id"]: t for t in new["tiles"]}
            touched = set()
            self.assertEqual(len(tiles), 411)
            for tile in old["tiles"]:
                current = tiles[tile["id"]]
                for field in ("bounds", "index", "origin", "buildingIds"):
                    self.assertEqual(current[field], tile[field])
                for field in ("assets", "metadata", "coverage"):
                    for key, value in tile[field].items():
                        if value != current[field][key]:
                            self.assertEqual(key, "props")
                            touched.add(tile["id"])
            self.assertEqual(touched, {r["tile"] for r in plan["boundaryCorrections"]})
            self.assertEqual(touched, {"x-17_y1", "x-19_y1", "x-7_y-6"})
