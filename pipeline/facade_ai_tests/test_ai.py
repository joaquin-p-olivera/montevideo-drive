from copy import deepcopy
from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest

import numpy as np

from regional_facade_ai import assign, consensus, plausible
from regional_facade_ai_fit import fit, build
from regional_facade_ai_model import verify_model
from regional_pbr import export_tile
from regional_world import digest, encoded


def wall():
    return {"wallId":"abc", "buildingId":"b", "baseLocal":[1.,0.,0.], "right":[1.,0.,0.],
            "sizeM":[6.,6.], "material":"brick", "tintSRGB":[.5,.4,.3], "reverseAlong":False,
            "finish":{"fixtures":[], "weathering":{"wear":.6}, "roofEdge":True},
            "architecture":{"profile":"neutral","accentSRGB":[.3,.5,.4],"corniceCourses":1},
            "openings":[{"kind":"window","status":"procedural","rectM":[1.,1.,1.,1.]}], "ranges":{}}


def cue(kind="window", rect=(1.1,1.,1.,1.)):
    return {"kind":kind,"rectM":list(rect),"imageIds":["1","2"],"baselineM":3.5,
            "minScore":.75,"status":"candidate","iou":.72}


def seal(doc):
    doc["revision"] = digest(encoded(doc))
    return doc


class NeuralTests(unittest.TestCase):
    def test_geometry(self):
        y,x = np.indices((120,144))
        patch = (np.stack([x,120-y],axis=2).astype(float), np.ones(x.shape,bool))
        box = ("window",.7,(24,72,48,96))
        hits = assign({"a":patch},[box,box])
        self.assertEqual(len(hits["a"]),1)
        np.testing.assert_allclose(hits["a"][0]["rectM"], [1,1,1,1], atol=.06)
        self.assertFalse(assign({"a":patch,"b":patch},[box]))
        patch[1][:,:38] = False
        self.assertFalse(assign({"a":patch},[box]))

    def test_ground_and_size(self):
        self.assertTrue(plausible("door",[1,.12,1,2]))
        self.assertFalse(plausible("door",[1,4,1,2]))
        self.assertFalse(plausible("balcony",[1,0,3,1]))
        self.assertFalse(plausible("condenser",[2,3,5,1]))
        self.assertTrue(plausible("shopfront",[2,0,4,3]))

    def test_independent_pairs(self):
        hit = {"kind":"window","score":.75,"rectM":[1,1,1,1]}
        a = {"id":"1","date":date(2025,1,1),"xy":(0,0),"hits":[hit,hit]}
        b = dict(a,id="2",xy=(2,0))
        self.assertEqual(len(consensus([a,b])),1)
        for other in (a,dict(b,xy=(1,0)),dict(b,date=a["date"]+timedelta(days=91)),
                      dict(b,hits=[dict(hit,kind="door")]),dict(b,hits=[dict(hit,rectM=[2,2,1,1])])):
            self.assertFalse(consensus([a,other]))

    def test_reversal_and_protection(self):
        w = wall()
        w["reverseAlong"] = True
        self.assertEqual(fit(w,cue(rect=(3.9,1.,1.,1.))),"aligned")
        self.assertEqual(w["openings"][0]["nearRectM"],[1.1,1.,1.,1.])
        for flag in ({"placement":"municipal-access"},{"status":"candidate"},{"feature":"balcony"}):
            w = wall()
            w["openings"][0].update(flag)
            original = deepcopy(w)
            self.assertEqual(fit(w,cue()),"protected")
            self.assertEqual(w,original)

    def test_clearance_and_equipment(self):
        w = wall()
        w["finish"]["fixtures"] = [{"kind":"meter","rectM":[2.15,.3,.32,1.5]}]
        original = deepcopy(w)
        self.assertEqual(fit(w,cue()),"clearance")
        self.assertEqual(w,original)
        self.assertEqual(fit(w,cue("condenser",(3.,4.,.9,.63))),"added")
        self.assertEqual(fit(w,cue("condenser",(3.,4.,.9,.63))),"protected")
        self.assertEqual(fit(w,cue("balcony",(1.,2.,3.,1.))),"review-depth")
        self.assertEqual(fit(w,cue("shopfront",(1.,.2,3.,2.))),"review-depth")

    def test_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tile = export_tile(root,{"id":"x0_y0","origin":[0,0,0],"bounds":[0,0,256,256]},[wall()])
            lab = seal({"kind":"regional-facade-lab","schemaVersion":1,"crs":"EPSG:5382","finishRevision":1,
                        "tiles":[tile],"finishCounts":{}})
            report = seal({"kind":"regional-facade-ai","schemaVersion":1,"crs":"EPSG:5382",
                           "labRevision":lab["revision"],"candidates":{"abc":[cue()]}})
            out = build(lab,report,root/"preview")
            self.assertEqual(out["aiDecisions"], {"window-aligned":1})
            self.assertEqual(out["tiles"][0]["lods"]["far"],tile["lods"]["far"])
            self.assertNotEqual(out["tiles"][0]["lods"]["near"],tile["lods"]["near"])
            report["labRevision"] = "bad"
            with self.assertRaises(ValueError):
                build(lab,report,root/"bad")
            (root/"model.safetensors").write_bytes(b"corrupt")
            with self.assertRaises(ValueError):
                verify_model(root)
