import json
import struct
import tempfile
import unittest
from pathlib import Path

from regional_batch import select_region
from regional_compose import compose
from regional_world import GRID, VERTICAL, LAYERS, encoded, package, digest
from world_grid import tile_bounds, tile_id


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(encoded(data))


def glb(names):
    body = json.dumps({"asset":{"version":"2.0"},"nodes":[{"name":n} for n in names]}).encode()
    body += b" " * (-len(body)%4)
    return struct.pack("<4sIIII",b"glTF",2,20+len(body),len(body),0x4e4f534a)+body


def make_batch(root, start_x, prefix):
    ids=[tile_id(start_x+i,-9) for i in range(2)]
    for kind, report_kind in (("area","regional-area-report"),("urban","regional-urban-validation"),
                             ("props","regional-props-validation")):
        write(root/kind/"report.json", {"kind":report_kind,"schemaVersion":1,"passed":True,
              "sectors":[{"id":sid} for sid in ids],"seams":[{"tiles":ids,"passed":True}],
              "validation":{"passed":True}})
    for i,sid in enumerate(ids):
        bounds=tile_bounds(start_x+i,-9)
        frame={"schemaVersion":1,"grid":GRID,"id":sid,"bounds":bounds,
               "origin":bounds[:2]+[0],"verticalReference":VERTICAL}
        bid, pid=prefix+str(i), prefix+"p"+str(i)
        for kind,body in {
            "area":{"status":"terrain-prepared","terrain":{"knownVertices":9,"totalVertices":9}},
            "urban":{"ownedBuildings":[{"id":bid,"owner":sid,"status":"mesh","references":[sid]}],
                     "buildingReferences":[],"surfaces":{}},
            "props":{"instances":[{"id":pid,"owner":sid}]}
        }.items():
            write(root/kind/sid/f"{kind}.json",{**frame,"kind":f"regional-{kind}",**body})
        for layer,(kind,filename) in LAYERS.items():
            (root/kind/sid/filename).write_bytes(glb([bid] if layer=="buildings" else
                                                     [pid] if layer=="props" else []))
    dest=root/"package"
    package(root/"area",root/"urban",root/"props",dest)
    return dest


class ComposeTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.a=make_batch(self.root/"a",0,"a")
        self.b=make_batch(self.root/"b",-25,"b")

    def tearDown(self):
        self.tmp.cleanup()

    def test_union_determinism_and_coordinates(self):
        city=compose([("a",self.a),("b",self.b)],self.root/"city")
        again=compose([("b",self.b),("a",self.a)],self.root/"other")
        self.assertEqual(city,again)
        original=[t for root in [self.a,self.b] for t in json.loads((root/"world.json").read_text())["tiles"]]
        self.assertEqual(city["tiles"],sorted(original,key=lambda t:t["id"]))
        self.assertEqual(city["regionDistances"][0]["centerDistanceM"],6400.)
        self.assertEqual(len(city["tiles"]),4)
        for t in city["tiles"]:
            for asset in t["assets"].values():
                self.assertEqual(digest((self.root/"city"/asset["path"]).read_bytes()),asset["sha256"])

    def test_refuses_touching_or_overlapping_batches(self):
        for x in (1,2):
            other=make_batch(self.root/f"near{x}",x,f"near{x}")
            with self.assertRaises(ValueError):
                compose([("a",self.a),("near",other)],self.root/"city")
        self.assertFalse((self.root/"city").exists())

    def test_corrupt_assets_and_revisions(self):
        catalog=json.loads((self.a/"world.json").read_text())
        path=self.a/catalog["tiles"][0]["assets"]["terrain"]["path"]
        path.write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError,"Corrupt source asset"):
            compose([("a",self.a),("b",self.b)],self.root/"city")
        catalog["revision"]="0"*64
        write(self.a/"world.json",catalog)
        with self.assertRaisesRegex(ValueError,"revision mismatch"):
            compose([("a",self.a),("b",self.b)],self.root/"city")

    def test_duplicate_building_identity(self):
        other=make_batch(self.root/"same",-30,"a")
        with self.assertRaisesRegex(ValueError,"Duplicate building"):
            compose([("a",self.a),("same",other)],self.root/"city")

    def test_fixed_named_regions(self):
        b=select_region("buceo")
        c=select_region("centro",project=lambda *_:(573863.38,6137117.68))
        self.assertEqual(b["indices"],[[0,-9],[1,-9]])
        self.assertEqual(c["areaM2"],262144)
        self.assertEqual(c["bounds"],[573600,6136928,574112,6137440])
        self.assertEqual(c["landmark"]["tile"],"x-24_y-12")
        with self.assertRaises(ValueError):
            select_region("centro",project=lambda *_:(580000,6137800))


if __name__=="__main__":
    unittest.main()
