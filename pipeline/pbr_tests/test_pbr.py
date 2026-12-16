from io import BytesIO
from pathlib import Path
import struct
import tempfile
import unittest

import numpy as np
from PIL import Image
from shapely.geometry import box

import regional_pbr as p
from regional_pbr_glb import textures
from regional_world import glb_json


def wall(bid="owner"):
    endpoints = [[0., 0.], [6., 0.]]
    return {"buildingId": bid, "endpoints": endpoints, "wallId": p.digest(p.encoded([bid, endpoints]))[:24],
            "estimatedMaterial": "brick", "tintSRGB": [.6, .3, .2], "confidence": "limited",
            "frontage": "likely-street"}


def sample(kind, rect):
    return {"status": "candidate", "imageIds": ["i1", "i2"], "kind": kind, "rectM": rect}


INFO = {"heightM": 6., "floorHeightM": 3., "groundHeightM": 3., "floors": 2}
TILE = {"origin": [0, 0, 0], "bounds": [0, 0, 256, 256], "id": "x0_y0"}


def sector(w):
    doc = {"kind":"regional-wall-observations", "worldRevision":"test", "crs":"EPSG:5382",
           "schemaVersion":1, "walls":[w], "tiles":[{"tile": TILE["id"]}]}
    doc["revision"] = p.digest(p.encoded(doc))
    models = {"owner": ({"owner":TILE["id"]}, box(0,0,6,6))}
    return doc, models, {TILE["id"]:TILE}


def arrays(blob, doc, prim):
    offset = struct.unpack_from("<I", blob, 12)[0]+28
    def values(i):
        a = doc["accessors"][i]
        view = doc["bufferViews"][a["bufferView"]]
        dtype = np.dtype({5126:"<f4", 5125:"<u4", 5123:"<u2", 5121:"u1"}[a["componentType"]])
        return np.frombuffer(blob, dtype, count=view["byteLength"]//dtype.itemsize,
                             offset=offset+view["byteOffset"]).reshape(a["count"], -1)
    return {k:values(i) for k,i in prim["attributes"].items()}, values(prim["indices"]).reshape(-1,3)


class FacadeTests(unittest.TestCase):
    def test_integrity(self):
        doc, models, tiles = sector(wall())
        for key in ("revision", "worldRevision"):
            with self.assertRaises(ValueError):
                p.select({**doc,key:"other"}, "test", models, tiles)
        with self.assertRaises(ValueError):
            p.select(doc, "test", {"owner":(models["owner"][0], box(0,0,4,4))}, tiles)
        with self.assertRaises(ValueError):
            p.select(*self.args(dict(wall(), wallId="fake")))

    def args(self, w):
        doc, models, tiles = sector(w)
        return doc, "test", models, tiles

    def test_skip_unconfirmed(self):
        selected, skipped = p.select(*self.args(dict(wall(), frontage="unconfirmed")))
        self.assertEqual(selected, {TILE["id"]:[]})
        self.assertEqual(len(skipped), 1)

    def test_candidate_priority(self):
        w = dict(wall(), openings=[sample("garage", [.4,0.,3.,2.4]), sample("door", [.6,0.,1.,2.]),
                                    sample("window", [5.8,1.,1.,2.])])
        openings = p.layout(w, 6, INFO, True)
        self.assertEqual([x for x in openings if x["status"]=="candidate"], w["openings"][:1])
        for i, a in enumerate(openings):
            for b in openings[:i]:
                self.assertFalse(p.conflicts(a["rectM"], b["rectM"]))
        w["openings"][0]["imageIds"] = ["1", "1"]
        with self.assertRaises(ValueError):
            p.layout(w, 6, INFO, True)

    def test_anchor(self):
        for reverse in (False, True):
            segment = (np.array([0.,0.]), np.array([6.,0.]), [0,1 if reverse else -1])
            m = p.module(wall(), segment, [-2,-5,0], 19., INFO, True)
            self.assertEqual(m["baseLocal"], [8 if reverse else 2,19,-5])
            self.assertEqual(m["reverseAlong"], reverse)
            self.assertEqual(m["right"], [-1 if reverse else 1,0,0])

    def test_pbr(self):
        base, normal, orm = [np.asarray(Image.open(BytesIO(data))) for data in textures("brick")]
        self.assertGreater(base.std(), 5)
        self.assertGreater(normal[:,:,0].std(), 1)
        np.testing.assert_allclose(np.linalg.norm(normal/127.5-1, axis=2), 1, atol=.008)
        self.assertEqual(orm[:,:,2].max(), 0)
        self.assertGreater(orm[:,:,1].mean(), 180)

    def test_lods(self):
        w = dict(wall(), openings=[sample("garage", [.4,0.,3.,2.4])])
        selected, _ = p.select(*self.args(w))
        segment = selected[TILE["id"]][0][1]
        item = p.module(w, segment, TILE["origin"], 5., INFO, True)
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            out = p.export_tile(folder, TILE, [item])
            self.assertEqual(out, p.export_tile(folder, TILE, [item]))
            self.assertLess(out["lods"]["far"]["triangles"], out["lods"]["near"]["triangles"])
            for name, stats in out["lods"].items():
                data = (folder/stats["path"]).read_bytes()
                self.assertEqual(stats["sha256"], p.digest(data))
                self.assertEqual(sum(r["count"] for r in item["ranges"][name]), stats["triangles"])
                doc = glb_json(data)
                self.assertEqual(len(doc["images"]), 3*stats["primitives"])
                area = 0.
                for prim in doc["meshes"][0]["primitives"]:
                    attr, faces = arrays(data, doc, prim)
                    vertices = attr["POSITION"][faces]
                    a,b,c = vertices.transpose(1,0,2)
                    cross = np.cross(b-a,c-a)
                    area += cross[:,2].sum()/2
                    normals = attr["NORMAL"][faces[:,0]]
                    self.assertTrue((np.sum(normals*cross, axis=1)>0).all())
                    tangent = attr["TANGENT"]
                    np.testing.assert_allclose(np.sum(tangent[:,:3]*attr["NORMAL"], axis=1), 0, atol=1e-6)
                    uv = attr["TEXCOORD_0"][faces]
                    np.testing.assert_allclose(np.linalg.norm(uv[:,0]-uv[:,1], axis=1),
                                               np.linalg.norm(a-b, axis=1), atol=1e-5)
                if name == "far":
                    self.assertAlmostEqual(area, 36., places=4)
                else:
                    self.assertGreater(area, 36.)  # additional projected trim and sill surfaces
