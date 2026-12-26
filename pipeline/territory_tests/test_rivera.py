import gzip
import json
import tempfile
import unittest
from pathlib import Path

from shapely.geometry import box, mapping

from regional_campaign import atomic, seal
from regional_world import digest, glb_json, read
from regional_rivera import ROOT, check_external, compare, config, roof, seams, selection


class Rivera(unittest.TestCase):
    def setUp(self):
        areas = {"x0_y-8": 31769.09, "x0_y-7": 14406.91, "x1_y-8": 30150.91, "x1_y-7": 13673.09}
        self.audit = dict(pilotSquareMeters=areas, externalWorld=dict(
            revision="r", tiles=5, pilotPercent=100, missing=[], routeGaps={"rivera83": []}))
        self.tiles = [dict(id=sid, assets={k: dict(path=sid+"/"+k) for k in
                      ("buildings", "props", "streets", "terrain")}, buildingIds=[sid+"-building"],
                      buildingDependencies=[], missingBuildingReferences=[], coverage={})
                      for sid in [*areas, "x-1_y-8"]]
        self.world = dict(tiles=self.tiles, revision="r")
        self.tiles[0]["buildingDependencies"] = [dict(tile="x-1_y-8", ids=["x-1_y-8-building"])]

    def test_materialize_only_pilot_layers_and_crossing_buildings(self):
        rows, paths = selection(self.world, self.audit)
        self.assertEqual(len(paths), 17)
        self.assertIn("x-1_y-8/buildings", paths)
        self.assertNotIn("x-1_y-8/terrain", paths)
        self.assertEqual(sum(r["intersectionM2"] for r in rows), 90000)
        self.tiles[-1]["buildingIds"] = []
        with self.assertRaisesRegex(ValueError, "Missing building owner"):
            selection(self.world, self.audit)

    def test_reject_holes_mixed_revisions_and_missing_control_route(self):
        for change in [dict(missing=["x1_y-7"]), dict(revision="old"), dict(tiles=350),
                       dict(pilotPercent=51.31), dict(routeGaps={"donizetti63to41": ["x0_y-9"]})]:
            audit = dict(self.audit, externalWorld=dict(self.audit["externalWorld"], **change))
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                selection(self.world, audit)

    def test_external_references_must_clear_the_crop(self):
        world = dict(regions=[dict(tileIds=["A"], footprints=dict(path="features.json"))])
        rows = [dict(id="A", unresolved=[dict(id="f", owner="B")])]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def place(x):
                atomic(root/"features.json", dict(features=[
                    dict(id="f", properties=dict(owner="B"), geometry=mapping(box(x, 0, 170, 2)))]))
            place(150)
            check_external(root, world, rows, (0, 0))
            place(149.99)
            with self.assertRaisesRegex(ValueError, "Unresolved"):
                check_external(root, world, rows, (0, 0))

    def test_committed_rivera_pack(self):
        folder = ROOT/"pipeline/reference/rivera"
        report = read(folder/"rivera.json")
        self.assertEqual(seal({k: v for k, v in report.items() if k != "revision"}), report)
        world = json.loads(gzip.decompress((folder/"world.json.gz").read_bytes()))
        self.assertEqual(seal({k: v for k, v in world.items() if k != "revision"}), world)
        self.assertEqual(world["revision"], report["worldRevision"])
        self.assertEqual(len(world["tiles"]), 352)
        self.assertEqual(report["unresolvedInsideCrop"], 0)
        match = report["storefront"]
        owner = next(t for t in world["tiles"] if t["id"] == "x1_y-8")
        self.assertIn(match["proposedId"], owner["buildingIds"])
        self.assertFalse(match["automaticSuppression"])
        self.assertEqual(report["localMesh"], digest((config.WEB_ASSETS_DIR/"city.b64.txt").read_bytes()))
        rows, paths = selection(world, report["audit"])
        self.assertEqual(paths, report["assets"])
        recorded = [{k: v for k, v in entry.items() if k != "appearance"} for entry in report["sectors"]]
        self.assertEqual(rows, recorded)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/"assets").mkdir()
            for name in paths:
                blob = gzip.decompress((folder/(name+".gz")).read_bytes())
                self.assertEqual(name, f"assets/{digest(blob)}.glb")
                glb_json(blob)
                (root/name).write_bytes(blob)
            cores = [t for t in world["tiles"] if t["id"] in report["audit"]["pilotSquareMeters"]]
            self.assertEqual(seams(root, cores), report["seams"])

    def test_pilot_roof_in_world_coordinates(self):
        outline = roof(config.WEB_ASSETS_DIR)
        self.assertAlmostEqual(outline.area, 174.13, places=2)
        self.assertTrue(box(580272, 6138137, 580292, 6138156).contains(outline))

    def test_never_hide_an_owner_and_never_resolve_ambiguous_overlaps(self):
        outline = box(0, 0, 10, 10)
        models = {"other": (dict(owner="B"), box(10, 0, 11, 10))}
        self.assertIsNone(compare(outline, models, [0, 0])["proposedId"])
        models["same"] = (dict(owner="A"), outline)
        match = compare(outline, models, [0, 0])
        self.assertEqual(match["proposedId"], "same")
        self.assertFalse(match["automaticSuppression"])
        models["other"] = (dict(owner="B"), box(9.995, 0, 11, 10))
        match = compare(outline, models, [0, 0])
        self.assertEqual(match["proposedId"], "same")
        self.assertEqual(len(match["candidates"]), 2)
        models["other"] = (dict(owner="B"), box(9, 0, 11, 10))
        self.assertIsNone(compare(outline, models, [0, 0])["proposedId"])
        del models["same"]
        self.assertIsNone(compare(outline, models, [0, 0])["proposedId"])
        with self.assertRaisesRegex(ValueError, "anchor"):
            compare(outline, models, [25, 25])
