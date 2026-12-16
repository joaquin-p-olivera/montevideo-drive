from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest

import numpy as np
from shapely import STRtree, box

from regional_pbr import export_tile
from regional_pbr_details import prepare
from regional_pbr_finish import build
from regional_pbr_glb import textures
from regional_pbr_survey import agree, base_ratio, detect, rectify, templates
from regional_pbr_utilities import overlaps, patina, reserved
from test_details import fixture, seal


class SurveyTests(unittest.TestCase):
    def test_distinct_dates_and_positions(self):
        a = {"id":"12", "xy":[0,0], "date":date(2025,1,1), "ratio":.53,
             "matches":[("condenser",2,3,.8), ("verticalRun",1,2,.75)]}
        b = dict(a, id="24", xy=[2.5,0])
        self.assertEqual({c["kind"] for c in agree([a,b])}, {"darkBase","condenser","verticalRun"})
        for changed in (dict(id="12"),dict(xy=[1.99,0]),dict(date=a["date"]+timedelta(days=91)),
                        dict(ratio=.74, matches=[("condenser",3,3,.85),("verticalRun",2,2,.8)])):
            self.assertEqual(agree([a,{**b,**changed}]), [])

    def test_metric_patterns_and_masks(self):
        for kind, template in templates():
            gray = np.full((120,156),115.)
            h,w = template.shape
            gray[56:56+h,45:45+w] += template*70
            valid = np.ones_like(gray,dtype=bool)
            hits = detect(gray,valid)
            self.assertIn(kind, {v[0] for v in hits})
            valid[:,40:90] = False
            self.assertFalse(detect(gray,valid))
        self.assertFalse(detect(np.ones_like(gray), ~valid))

    def test_base_contrast(self):
        gray = np.full((80,96),170.)
        valid = np.ones_like(gray,dtype=bool)
        self.assertIsNone(base_ratio(gray,valid))
        gray[:20] = 85
        self.assertEqual(base_ratio(gray,valid), .5)
        valid[:,15:] = False
        self.assertIsNone(base_ratio(gray,valid))

    def test_occlusion(self):
        class Camera:
            c = np.array([3.,-5.,1.])
            def project(self, pts):
                return pts[:,[0,2]]*24, np.ones(len(pts),dtype=bool)
        wall = {"endpoints":[[0.,0.],[6.,0.]], "reverseAlong":False, "sizeM":[6.,4.], "baseLocal":[0,0,0]}
        im = np.zeros((128,160,3))
        self.assertIsNotNone(rectify(Camera(), im, wall, STRtree([])))
        self.assertIsNone(rectify(Camera(), im, wall, STRtree([box(-1,-3,7,-1)])))


class FinishTests(unittest.TestCase):
    def test_microtexture(self):
        for material in ("plaster","brick","concrete"):
            self.assertTrue(all(a != b for a,b in zip(textures(material),textures(material,True))))
        self.assertEqual(textures("glass"),textures("glass", True))
        values = patina(np.array([[1.,0.],[1.,2.]]), 6, [.9,.8,.75], {"wear":.7}, [])
        self.assertTrue((values[0] < values[1]).all())

    def test_reproducible_and_far_unchanged(self):
        lab, ctx = fixture()
        tiles, _ = prepare(lab,ctx)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tile = export_tile(root,tiles[0],tiles[0]["walls"])
            lab = seal({**lab,"detailRevision":1,"tiles":[tile]})
            a = build(lab,root/"a")
            b = build(lab,root/"b")
            self.assertEqual(a,b)
            self.assertEqual(a["tiles"][0]["lods"]["far"], tile["lods"]["far"])
            self.assertNotEqual(a["tiles"][0]["lods"]["near"], tile["lods"]["near"])
            wall = a["tiles"][0]["walls"][0]
            occupied = list(reserved(wall))
            for f in wall["finish"]["fixtures"]:
                self.assertFalse(any(overlaps(f["rectM"], r) for r in occupied))
                occupied.append(f["rectM"])
            cue = {"kind":"darkBase","status":"candidate","imageIds":["1","2"],"ratio":.63}
            survey = seal({"schemaVersion":1,"kind":"regional-facade-survey","crs":"EPSG:5382",
                           "detailRevision":lab["revision"],"candidates":{wall["wallId"]:[cue]}})
            measured = build(lab,root/"measured",survey)
            self.assertEqual(measured["finishCounts"]["baseHints"], 1)
            with self.assertRaises(ValueError):
                build(lab,root/"stale",seal({**survey,"detailRevision":"other"}))
