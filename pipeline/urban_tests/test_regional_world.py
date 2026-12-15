import hashlib
import json
import struct
import tempfile
import unittest
from pathlib import Path

from regional_world import GRID, VERTICAL, LAYERS, encoded, package, tile_bounds


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(encoded(value))


def glb(names):
    doc = json.dumps({"asset": {"version": "2.0"}, "nodes": [{"name": n} for n in names]}).encode()
    doc += b" " * (-len(doc) % 4)
    return struct.pack("<4sIIII", b"glTF", 2, 20 + len(doc), len(doc), 0x4E4F534A) + doc


class RegionalWorldTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.a, self.b = "x0_y-9", "x1_y-9"
        ids = [self.a, self.b]
        for kind, report_kind in (("area", "regional-area-report"), ("urban", "regional-urban-validation"),
                                  ("props", "regional-props-validation")):
            write(self.root / kind / "report.json", {
                "kind": report_kind, "schemaVersion": 1, "passed": True,
                "sectors": [{"id": identifier} for identifier in ids],
                "seams": [{"tiles": ids, "passed": True}], "validation": {"passed": True}})
        for x, identifier in enumerate(ids):
            other = ids[1-x]
            bounds = tile_bounds(x, -9)
            common = {"schemaVersion": 1, "grid": GRID, "id": identifier,
                      "bounds": bounds, "origin": bounds[:2] + [0], "verticalReference": VERTICAL}
            manifests = {
                "area": {"status": "terrain-prepared", "terrain": {"knownVertices": 9, "totalVertices": 9}},
                "urban": {"ownedBuildings": [{"id": f"b{x}", "owner": identifier, "status": "mesh",
                                             "references": ids}],
                          "buildingReferences": [{"id": f"b{1-x}", "owner": other, "status": "mesh"}],
                          "surfaces": {}},
                "props": {"instances": [{"id": f"p{x}", "owner": identifier}]}}
            for k, m in manifests.items():
                write(self.root / k / identifier / f"{k}.json", {**common, "kind": f"regional-{k}", **m})
            for layer, (kind, filename) in LAYERS.items():
                names = [f"b{x}"] if layer == "buildings" else [f"p{x}"] if layer == "props" else []
                (self.root / kind / identifier / filename).write_bytes(glb(names))

    def tearDown(self):
        self.tmp.cleanup()

    def pack(self, name="out"):
        return package(self.root/"area", self.root/"urban", self.root/"props", self.root/name)

    def mutate(self, path, fn):
        path = self.root / path
        v = json.loads(path.read_bytes())
        fn(v)
        write(path, v)

    def test_catalog_deterministic_and_assets_match_hash(self):
        a, b = self.pack(), self.pack("out2")
        self.assertEqual(a, b)
        self.assertEqual(a["tiles"][0]["buildingDependencies"], [{"tile": self.b, "ids": ["b1"]}])
        for t in a["tiles"]:
            for entry in t["assets"].values():
                data = (self.root / "out" / entry["path"]).read_bytes()
                self.assertEqual(len(data), entry["bytes"])
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"])
        with self.assertRaises(ValueError):
            self.pack()

    def test_terrain_seam_and_props_validation_required(self):
        for path, fn in (("area/report.json", lambda x: x["seams"][0].update(passed=False)),
                         ("props/report.json", lambda x: x.update(passed=False))):
            original = (self.root/path).read_bytes()
            self.mutate(path, fn)
            with self.assertRaises(ValueError):
                self.pack()
            (self.root/path).write_bytes(original)

    def test_incorrect_frame_rejected(self):
        self.mutate(f"urban/{self.a}/urban.json", lambda x: x["origin"].__setitem__(2, 1))
        with self.assertRaises(ValueError):
            self.pack()

    def test_corrupt_asset_leaves_no_output(self):
        (self.root / "props" / self.a / "props.glb").write_bytes(b"bad")
        with self.assertRaises(ValueError):
            self.pack()
        self.assertFalse((self.root/"out").exists())
        self.assertEqual(list(self.root.glob(".world-*")), [])

    def test_building_reference_and_node_mismatch_rejected(self):
        p = f"urban/{self.a}/urban.json"
        self.mutate(p, lambda x: x["buildingReferences"][0].update(id="missing"))
        with self.assertRaises(ValueError):
            self.pack()
        self.mutate(p, lambda x: x["buildingReferences"][0].update(id="b1"))
        (self.root / "urban" / self.a / "buildings.glb").write_bytes(glb(["other"]))
        with self.assertRaises(ValueError):
            self.pack()

    def test_external_reference_preserved_not_invented(self):
        self.mutate(f"urban/{self.a}/urban.json", lambda x: x["buildingReferences"].append(
            {"id": "external", "owner": "x0_y-8", "status": "external-or-missing"}))
        a = self.pack()["tiles"][0]
        self.assertEqual(a["missingBuildingReferences"], [{"id": "external", "owner": "x0_y-8",
                                                           "status": "external-or-missing"}])


if __name__ == "__main__":
    unittest.main()
