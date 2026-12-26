import importlib.util
import unittest
import numpy as np
from regional_seams import compare,edges,terrain_samples,boundary_sliver,equivalent_external,reconcile,canonical_footprint
from regional_area import mesh_arrays

class SeamTest(unittest.TestCase):
    def test_t_junction_and_tolerances(self):
        a=[(0,4,2,6)]
        self.assertTrue(compare(a,[(0,2,2,4),(2,4,4,6)])["passed"])
        self.assertFalse(compare(a,[(0,1,2,3),(2,4,4,6)])["passed"])
        self.assertFalse(compare(a,[(0,4,2,6.01)])["passed"])
        self.assertTrue(compare([],[])["passed"])

    def test_terrain_edges_and_missing_vertices(self):
        h=np.ones((3,3),dtype=np.float32)
        v,f=mesh_arrays(h,step=128)
        self.assertEqual(len(terrain_samples(v,"x","east")),3)
        self.assertTrue(compare(edges(v,f,"x","east"),edges(v,f,"x","west"))["passed"])
        h[1,0]=np.nan
        v2,f2=mesh_arrays(h,step=128)
        self.assertFalse(compare(edges(v,f,"x","east"),edges(v2,f2,"x","west"))["passed"])
        self.assertEqual(len(terrain_samples(v2,"x","west")),2)

    @unittest.skipUnless(importlib.util.find_spec("shapely"),"GIS dependencies not installed")
    def test_rounding_slivers_are_proved_on_both_boundaries(self):
        from shapely.geometry import box
        a=box(0,0,10,10)
        thin=box(9.995,0,20,10)
        deep=box(9.98,0,20,10)
        inside=box(3,3,3.005,9)
        self.assertTrue(boundary_sliver(a,thin,a.intersection(thin)))
        self.assertFalse(boundary_sliver(a,deep,a.intersection(deep)))
        # A narrow polygon inside a real building is not a shared-edge rounding error.
        self.assertFalse(boundary_sliver(a,inside,a.intersection(inside)))
        self.assertTrue(equivalent_external(a,box(0,0,10.009,10)))
        self.assertFalse(equivalent_external(a,box(0,0,10.02,10)))

    @unittest.skipUnless(importlib.util.find_spec("shapely"),"GIS dependencies not installed")
    def test_exact_serialized_footprint_identity_no_second_snap(self):
        import hashlib
        import shapely
        from shapely.geometry import shape,box
        # Real exported centimeter-grid polygon; a second GEOS snap changes
        # its original ring representation despite exact serialized coordinates.
        geometry={'coordinates': [[[578736.06, 6137915.5], [578744.0, 6137917.83], [578764.5, 6137923.85], [578765.0, 6137920.5], [578765.5, 6137920.5], [578765.5, 6137919.0], [578766.0, 6137919.0], [578766.0, 6137918.69], [578738.0, 6137910.71], [578739.0, 6137911.0], [578739.0, 6137911.5], [578740.0, 6137911.5], [578740.0, 6137915.5], [578736.06, 6137915.5]]], 'type': 'Polygon'}
        g=shape(geometry)
        bid="mvd-a821d60f4e2882c69c4c1651"
        self.assertEqual(canonical_footprint(g,bid).wkb,shapely.normalize(g).wkb)
        with self.assertRaises(ValueError): canonical_footprint(g,"mvd-"+"0"*24)
        off=box(0,0,1.001,1)
        with self.assertRaises(ValueError): canonical_footprint(off,"mvd-"+hashlib.sha256(shapely.normalize(off).wkb).hexdigest()[:24])

    @unittest.skipUnless(importlib.util.find_spec("shapely"),"GIS dependencies not installed")
    def test_owner_refs_are_repaired_only_with_geometric_proof(self):
        import hashlib
        import shapely
        from shapely.geometry import box,mapping
        from world_grid import tile_bounds
        a,b="x0_y-9","x1_y-9"
        tiles=[{"id":a,"bounds":tile_bounds(0,-9),"buildingDependencies":[],"missingBuildingReferences":[]},
               {"id":b,"bounds":tile_bounds(1,-9),"buildingDependencies":[],"missingBuildingReferences":[]}]
        def feature(g,parcel):
            g=shapely.normalize(shapely.set_precision(g,.01))
            bid="mvd-"+hashlib.sha256(g.wkb).hexdigest()[:24]
            return {"id":bid,"type":"Feature","geometry":mapping(g),
                    "properties":{"id":bid,"owner":a,"parcel":parcel}}
        whole=feature(box(580010,6137710,580290,6137720),"long")
        normal=feature(box(580245,6137800,580260,6137810),"small")
        alias=feature(box(580245,6137800,580260,6137810.01),"small")
        def fc(features):return {"type":"FeatureCollection","crs":{"properties":{"name":"EPSG:5382"}},"features":features}
        urban={a:{"ownedBuildings":[{**f["properties"],"status":"mesh"} for f in (whole,normal)],"buildingReferences":[]},
               b:{"ownedBuildings":[],"buildingReferences":[{"id":alias["id"],"owner":a}]}}
        tiles[1]["missingBuildingReferences"]=[{"id":alias["id"],"owner":a,"status":"external-or-missing"}]
        evidence={"left":fc([whole,normal]),"right":fc([alias])}
        props={a:{"instances":[]},b:{"instances":[]}}
        result=reconcile(tiles,{a:"left",b:"right"},urban,props,evidence)
        self.assertTrue(result["passed"],result)
        self.assertEqual({r["type"] for r in result["referenceRepairs"]},{"centimeter-equivalent-reference","owner-footprint-outside-neighbor-halo"})
        self.assertEqual(set(tiles[1]["buildingDependencies"][0]["ids"]),{whole["id"],normal["id"]})
        # A frozen neighbor and a rebuilt package must agree on clearance
        # even when the props are different kinds and have distinct IDs.
        left = dict(id="pole", kind="lamp", worldPosition=[580255.8,6137750,0])
        right = dict(id="bin", kind="container", worldPosition=[580256.5,6137750,0])
        props[a]["instances"] = [left]
        props[b]["instances"] = [right]
        self.assertTrue(reconcile(tiles,{a:"left",b:"right"},urban,props,evidence)["passed"])
        right["placementRadiusM"] = .98
        result = reconcile(tiles,{a:"left",b:"right"},urban,props,evidence)
        self.assertEqual(result["errors"][0]["type"], "cross-batch-prop-overlap")
        right["worldPosition"] = [580260.5,6137805,0]
        result = reconcile(tiles,{a:"left",b:"right"},urban,props,evidence)
        self.assertEqual(result["errors"][0]["type"], "cross-batch-prop-building")
        props={a:{"instances":[]},b:{"instances":[]}}
        # The small building lies inside the neighbor halo: absent any
        # equivalent evidence its missing reference must NOT be invented.
        urban[b]["buildingReferences"]=[]
        evidence["right"]=fc([])
        self.assertFalse(reconcile(tiles,{a:"left",b:"right"},urban,props,evidence)["passed"])

        # The receiver starts at 580256 with a 60 m halo. Its detector
        # rejects a 1.41 m clearance but keeps a footprint at exactly 1.50 m.
        for x, accepted in [(580197.41, True), (580197.50, False), (580197.51, False)]:
            crossing = feature(box(x, 6137800, 580263, 6137810), "edge")
            urban[a]["ownedBuildings"] = [dict(crossing["properties"], status="mesh")]
            evidence["left"] = fc([crossing])
            result = reconcile(tiles, {a: "left", b: "right"}, urban, props, evidence)
            self.assertEqual(result["passed"], accepted, result)
            if accepted:
                repair, = result["referenceRepairs"]
                self.assertAlmostEqual(repair["clearanceM"], 1.41)
                self.assertEqual(tiles[1]["buildingDependencies"], [{"tile": a, "ids": [crossing["id"]]}])
                # A present polygon with a missing reference is still an error.
                evidence["right"] = fc([crossing])
                self.assertFalse(reconcile(tiles, {a: "left", b: "right"}, urban, props, evidence)["passed"])
                evidence["right"] = fc([])


if __name__=="__main__": unittest.main()
