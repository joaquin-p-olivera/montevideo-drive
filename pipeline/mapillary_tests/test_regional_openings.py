import unittest
import numpy as np
from shapely import STRtree, box

import regional_mapillary as m
import regional_openings as op


class Openings(unittest.TestCase):
    def test_metric_boxes(self):
        gray = np.full((120, 128), 180.)
        gray[16:36, 5:25] = 60
        gray[2:36, 40:55] = 50
        gray[1:41, 70:115] = 30
        found = op.rectangles(gray, np.ones_like(gray, dtype=bool))
        self.assertCountEqual([kind for kind, _ in found], ["door", "window", "garage"])
        self.assertFalse(op.rectangles(gray, np.zeros_like(gray, dtype=bool)))

    def test_shadow_connection_and_mullion(self):
        gray = np.full((100, 100), 190.)
        gray[25:50, 25:45] = 134
        gray[25:50, 36:38] = 190
        gray[36:38, :25] = 40
        valid = np.ones_like(gray, dtype=bool)
        found = op.rectangles(gray, valid)
        self.assertEqual(len(found), 1)
        np.testing.assert_allclose(found[0][1]*16, [25, 25, 20, 25])
        valid[30:40, 37] = False
        self.assertFalse(op.rectangles(gray, valid))

    def test_multiview(self):
        a = {"id": "1", "xy": (0, 0), "candidates": [("window", np.array([1.,2.,1.,1.]))]}
        b = dict(a, id="2", xy=(0, 3))
        self.assertFalse(op.consensus([a, a]))
        self.assertFalse(op.consensus([a, dict(b, xy=(0, 1))]))
        self.assertEqual(op.consensus([a,b])[0]["imageIds"], ["1","2"])
        self.assertFalse(op.consensus([a, dict(b, candidates=[("door", a["candidates"][0][1])])]))

    def test_spherical_and_neighbors(self):
        cam = m.Panorama({"computed_geometry":{"coordinates":[0,0]}, "computed_compass_angle":0},
                         (0,0), type("Flat", (), {"at":lambda self,x,y:0})(),
                         m.Transformer.from_crs(5382,5382), 2048,1024)
        uv, valid = cam.project(cam.c + np.array([[0,4,0],[4,0,0],[-4,0,0]]))
        self.assertTrue(valid.all())
        np.testing.assert_allclose(uv, [[1024,512],[1536,512],[512,512]])
        seg = (np.array([0]), np.array([[580260,6137810]]),
               np.array([[580260,6137820]]), np.array([[-1.,0.]]))
        item = {"computed_geometry":{"coordinates":m.INVERSE.transform(580250,6137815)},
                "computed_compass_angle":270, "is_pano":True}
        self.assertEqual(m.select({"1":item}, {"x0_y-9","x1_y-9"}, 1, seg, STRtree([])), [item])
        self.assertFalse(m.select({"1":item}, {"x1_y-9"}, 1, seg, STRtree([])))

    def test_prior_validation_and_reuse(self):
        poly = box(0,0,6,6)
        models = {"a": ({"parcel":"p", "owner":"t"},poly)}
        seg = m.photos.walls([poly])
        views = [{"id":str(i), "xy":(i*3,0), "brick":0., "chroma":[1.,1.,1.], "rel":1.,
                  "samples":12, "rotation":True} for i in range(2)]
        args = (models, STRtree([]), STRtree([poly]))
        walls, rows = m.export_rows(["a"], seg, {0:views}, *args)
        doc = {"kind":"regional-wall-observations","worldRevision":"r","schemaVersion":1,
               "crs":m.GRID["crs"],"walls":walls}
        doc["revision"] = m.digest(m.encoded(doc))
        prior = m.previous(doc, "r", models)
        self.assertEqual(m.export_rows(["a"], seg, {}, *args, prior["t"]), (walls,rows))
        with self.assertRaises(ValueError):
            m.previous(doc, "another", models)
        doc["walls"][0]["rgb"][0] = .4
        with self.assertRaises(ValueError):
            m.previous(doc, "r", models)
