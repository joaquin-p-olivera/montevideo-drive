"""Deterministic contract tests for WFS, ownership, terrain draping and seams."""
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import URLError

import numpy as np
from shapely.geometry import box

import regional_urban as u
import regional_wfs as w
import world_grid as grid


def area(ix,iy,fill=20.):
    bounds=grid.tile_bounds(ix,iy)
    return {"meta":{"bounds":bounds},"index":(ix,iy),"h":np.full((129,129),fill)}


class UrbanTests(unittest.TestCase):
    def test_whole_building_has_single_owner_and_reference(self):
        a,b=area(0,0),area(1,0)
        x,y=grid.ANCHOR
        p=box(x+245,y+40,x+264,y+60)
        m={grid.tile_id(0,0):a,grid.tile_id(1,0):b}
        r=u.footprint_record(p,"123",m)
        self.assertEqual(r["owner"],"x0_y0")
        self.assertEqual(r["references"],["x0_y0","x1_y0"])
        self.assertEqual(r["geometry"].area,p.area)
        self.assertEqual(u.footprint_record(p,"other",m)["id"],r["id"])

    def test_owner_survives_precision_model_loss_at_sector_edge(self):
        from shapely.geometry import mapping, shape
        from regional_seams import canonical_footprint

        x,y=grid.ANCHOR
        areas={grid.tile_id(i,0):area(i,0) for i in (-1,0)}
        # The interior point is 5 mm west of the boundary. The fixed
        # precision model used to move it east to the next sector.
        for east,expected in ((5.99,"x-1_y0"), (6,"x0_y0"), (6.01,"x0_y0")):
            record=u.footprint_record(box(x-6,y+1,x+east,y+8),"123",areas)
            restored=shape(json.loads(json.dumps(mapping(record["geometry"]))))
            point=canonical_footprint(restored,record["id"]).representative_point()
            self.assertEqual(record["owner"],expected)
            self.assertEqual(record["owner"],grid.tile_id(*grid.tile_at(point.x,point.y)))

    def test_street_drape_actual_seam_and_holes(self):
        a,b=area(0,0),area(1,0)
        x,y=grid.ANCHOR
        road=box(x+245.7,y+90.3,x+270.2,y+98.1)
        va,fa,_,area_a=u.drape(a,road,.02)
        vb,fb,_,area_b=u.drape(b,road,.02)
        self.assertAlmostEqual(area_a+area_b,road.area,places=4)
        ea=u.boundary_segments(a,va,fa,"x","east")
        eb=u.boundary_segments(b,vb,fb,"x","west")
        seam=u.compare_edges(ea,eb)
        self.assertTrue(seam["passed"],seam)
        self.assertAlmostEqual(seam["leftLengthM"],7.8,places=4)
        b["h"][:,0]=np.nan
        vb,fb,dropped,_=u.drape(b,road,.02)
        self.assertGreater(dropped,0)
        self.assertFalse(u.compare_edges(ea,u.boundary_segments(b,vb,fb,"x","west"))["passed"])

    def test_missing_terrain_not_replaced_with_zero(self):
        a=area(0,0)
        a["h"][5,5]=np.nan
        x,y=grid.ANCHOR
        v,f,dropped,_=u.drape(a,box(x+9,y+9,x+11,y+11),.15)
        self.assertGreater(dropped,0)
        self.assertTrue(np.isfinite(v).all())
        if len(v): self.assertGreater(v[:,1].min(),20.)

    def test_glb_and_roof_triangulation(self):
        v,f=u.triangulate_face([np.array([[0,0,10],[5,0,10],[5,5,11],[0,5,11]])])
        self.assertEqual(len(f),2)
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"test.glb"
            self.assertTrue(u.write_glb(p,[{"id":"building","v":v,"f":f,"color":[1,1,1,1]}]))
            data=p.read_bytes()
            self.assertEqual(struct.unpack_from("<4sII",data),(b"glTF",2,len(data)))
            length,_=struct.unpack_from("<I4s",data,12)
            doc=json.loads(data[20:20+length])
            self.assertEqual(doc["nodes"][0]["name"],"building")

    def test_quality_report_distinguishes_success_from_fit(self):
        models={"id":{"id":"id","owner":"x0_y0","parcel":"1","status":"mesh",
                      "quality":{"rooferSuccess":True,"fitRmseM":12.0,"reviewRequired":True}}}
        result=u.summarize_quality(models)
        self.assertEqual(result["rooferSuccessCount"],1)
        self.assertEqual(result["fitRmseMaxM"],12.0)
        self.assertEqual(len(result["reviewRequired"]),1)

    def test_roofer_fallback_and_unusable_model_remain_explicit(self):
        x,y=grid.ANCHOR
        a=area(0,0); areas={"x0_y0":a}
        footprints={bid:{"id":bid,"parcel":bid,"owner":"x0_y0","references":["x0_y0"],
                         "geometry":box(x,y,x+5,y+5)} for bid in ("fallback","rejected")}
        def feature(bid, lower):
            geoms=[{"type":"MultiSurface","lod":"2.2","boundaries":[[[0,1,2,3]]]}]
            if lower:
                geoms.append({"type":"MultiSurface","lod":"1.2","boundaries":[[[0,1,5,4]]]})
            return {"id":bid,"vertices":[[0,0,10],[4,0,10],[4,4,10],[0,4,10],[0,0,14],[4,0,14]],
                    "CityObjects":{bid:{"type":"Building","attributes":{"rf_success":True,"rf_rmse_lod12":.4},
                                       "geometry":geoms}}}
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"roof.city.jsonl"
            p.write_text("\n".join(json.dumps(v) for v in [
                {"transform":{"scale":[1,1,1],"translate":[x,y,0]}},
                feature("fallback",True),feature("rejected",False)])+"\n")
            meshes,seen,missing,empty=u.read_roofer(Path(tmp),footprints,areas)
            self.assertEqual([m["id"] for m in meshes["x0_y0"]],["fallback"])
            self.assertEqual(seen["fallback"]["lod"],"1.2")
            self.assertTrue(seen["fallback"]["quality"]["reviewRequired"])
            self.assertEqual(seen["fallback"]["quality"]["lodRejections"][0]["reason"],"implausible-height")
            self.assertEqual(seen["rejected"]["status"],"rejected")
            self.assertEqual(seen["rejected"]["owner"],"x0_y0")
            self.assertEqual(seen["rejected"]["lodRejections"][0]["heightM"],0.)
            self.assertEqual(missing,[])
            self.assertEqual(empty,["rejected"])

    def test_validate_t_junction_and_unmatched_edge(self):
        a=[[1.,5.,10.,14.]]
        b=[[1.,3.,10.,12.],[3.,5.,12.,14.]]
        self.assertTrue(u.compare_edges(a,b)["passed"])
        b[0][3]=11.5
        self.assertFalse(u.compare_edges(a,b)["passed"])


class WfsTests(unittest.TestCase):
    def test_transient_wfs_failure_is_retried(self):
        with patch.object(w,"urlopen",side_effect=[URLError("timeout"),io.BytesIO(b'{"type":"FeatureCollection"}')]) as request, patch.object(w.time,"sleep"):
            self.assertEqual(w.get_page("ws","layer",[0,0,1,1],0)["type"],"FeatureCollection")
            self.assertEqual(request.call_count,2)

    def test_paginated_features_and_truncation(self):
        def page(_,__,___,start):
            return {"type":"FeatureCollection","crs":{"properties":{"name":"EPSG:5382"}},
                    "numberMatched":2,"numberReturned":1,"features":[{"id":str(start)}]}
        r=w.fetch_layer("ws","layer",[0,0,1,1],fetch=page)
        self.assertEqual(r["numberReturned"],2)
        def truncated(*args):
            return {"type":"FeatureCollection","numberMatched":2,"numberReturned":0,"features":[]}
        with self.assertRaises(ValueError):
            w.fetch_layer("ws","layer",[0,0,1,1],fetch=truncated)


if __name__=="__main__":
    unittest.main()
