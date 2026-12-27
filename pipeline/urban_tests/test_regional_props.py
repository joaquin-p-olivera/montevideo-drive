"""Contract tests for furniture, vegetation evidence and shared mesh proxies."""
import json
import math
import struct
import tempfile
from time import perf_counter
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import URLError

import numpy as np
from shapely.geometry import Point,box,LineString,GeometryCollection
from shapely.ops import nearest_points, unary_union

import regional_props as rp
import regional_props_mesh as mesh
import world_grid as grid

X,Y=grid.ANCHOR


def areas():
    result={}
    for ix in [0,1]:
        b=grid.tile_bounds(ix,0)
        sid=grid.tile_id(ix,0)
        result[sid]={"meta":{"bounds":b,"origin":[b[0],b[1],0.]},"h":np.full((129,129),10.)}
    return result


def candidate(kind,x,y,id="A",evidence="municipal-inventory"):
    return {"id":rp.stable_id("test",id),"kind":kind,"sourcePosition":[x,y],"positionXY":[x,y],
            "evidence":evidence,"radiusM":2.,"heightM":6.,"shelter":False}


def original_position_candidate(item,road,walks,buildings,**_):
    """Pre-optimization implementation, retained as an equivalence oracle."""
    road,walks=rp.polygonal_surface(road),rp.polygonal_surface(walks)
    p=Point(*item["positionXY"]); q=p; kind=item["kind"]
    inferred=item["evidence"]=="inferred-lidar-canopy"
    if buildings.buffer(.15).covers(p): return None,"building-overlap"
    if not road.is_empty and road.contains(p):
        if kind=="container":
            if road.boundary.distance(p)>3.: return None,"container-deep-in-road"
        elif inferred:
            return None,"inferred-canopy-on-road"
        elif kind in rp.MAX_MOVE:
            safe=walks.buffer(-.20).difference(buildings.buffer(.2)).difference(road.buffer(.10))
            if safe.is_empty: return None,"no-safe-sidewalk"
            q=nearest_points(p,safe)[1]
            if p.distance(q)>rp.MAX_MOVE[kind]: return None,"road-conflict-outside-snap-limit"
        else:
            return None,"road-conflict"
    if buildings.buffer(.15).covers(q): return None,"building-overlap-after-placement"
    if kind!="container" and road.contains(q): return None,"road-conflict-after-placement"
    return q,None


class PlacementTests(unittest.TestCase):
    def test_prepared_geometry_matches_previous_placement(self):
        # Dense but synthetic blocks: include building interiors, clearance
        # edges, both road shoulders, road centers and sidewalk / ground.
        buildings=unary_union([
            box(X+x+16,Y+y+2,X+x+22,Y+y+8)
            for x in range(0,480,24) for y in range(0,120,12)
        ])
        road=unary_union([
            box(X+x,Y,X+x+10,Y+120) for x in range(0,480,24)
        ])
        walks=unary_union([
            box(X+x+10,Y,X+x+14,Y+120) for x in range(0,480,24)
        ])
        fixtures=[]
        for x in range(0,480,24):
            for j,(kind,offset,evidence) in enumerate([
                ("lamp",9.5,"municipal-inventory"),
                ("tree",10.,"municipal-inventory"),
                ("container",1.,"municipal-inventory"),
                ("container",5.,"municipal-inventory"),
                ("tree",.2,"inferred-lidar-canopy"),
                ("bus_stop",5.,"municipal-inventory"),
                ("bike_rack",12.,"municipal-inventory"),
                ("palm",17.,"municipal-inventory"),
                ("lamp",15.85,"municipal-inventory"),
                ("tree",23.,"inferred-lidar-canopy"),
                ("lamp",8.,"municipal-inventory"),
                ("lamp",13.,"municipal-inventory"),
            ]):
                fixtures.append(candidate(kind,X+x+offset,Y+5+j*8,f"{x}-{j}",evidence))
        fixtures.extend([
            candidate("tree",X+255.99,Y+125,"edge-a"),
            candidate("tree",X+256.01,Y+125,"edge-b"),
            candidate("lamp",X+3,Y-1,"outside"),
        ])
        args=(fixtures,areas(),road,walks,buildings,GeometryCollection())
        with patch.object(rp,"position_candidate",new=original_position_candidate):
            start=perf_counter()
            before=rp.allocate(*args)
            before_seconds=perf_counter()-start
        start=perf_counter()
        g=rp.PlacementGeometry(road,walks,buildings)
        after=rp.allocate(*args,geometry=g)
        after_seconds=perf_counter()-start
        self.assertEqual(after,before)  # Same IDs, coordinates, headings, reasons, and ownership.
        self.assertTrue(rp.validate(after[0],args[1],road,walks,buildings,geometry=g)["passed"])
        for item in fixtures:
            point,reason=rp.position_candidate(item,road,walks,buildings,geometry=g)
            old_point,old_reason=original_position_candidate(item,road,walks,buildings)
            self.assertEqual(reason,old_reason)
            self.assertEqual(None if point is None else point.wkb,None if old_point is None else old_point.wkb)
        # Report the measurement but don't make tests depend on runner load.
        print(f"PROPS_PLACEMENT_BENCHMARK candidates={len(fixtures)} buildings=200 "
              f"before_seconds={before_seconds:.4f} after_seconds={after_seconds:.4f} "
              f"speedup={before_seconds/max(after_seconds,1e-9):.2f}x")

    def test_batch_geometry_lazy_and_reused(self):
        road=box(X,Y,X+10,Y+25); walk=box(X+10,Y,X+13,Y+25); empty=GeometryCollection()
        g=rp.PlacementGeometry(road,walk,empty)
        self.assertNotIn("safe_walk",g.__dict__)
        self.assertNotIn("road_boundary",g.__dict__)
        rp.position_candidate(candidate("lamp",X+11,Y+5),road,walk,empty,geometry=g)
        self.assertNotIn("safe_walk",g.__dict__)
        rp.position_candidate(candidate("lamp",X+9.5,Y+5),road,walk,empty,geometry=g)
        safe=g.safe_walk
        rp.position_candidate(candidate("lamp",X+9.5,Y+8),road,walk,empty,geometry=g)
        self.assertIs(g.safe_walk,safe)
        rp.position_candidate(candidate("container",X+1,Y+5),road,walk,empty,geometry=g)
        boundary=g.road_boundary
        self.assertIs(g.road_boundary,boundary)

    def test_half_open_ownership_and_height(self):
        a=areas();empty=GeometryCollection()
        p=candidate("tree",X+256,Y+10)
        instances,unplaced,out=rp.allocate([p],a,empty,empty,empty,empty)
        self.assertFalse(unplaced)
        self.assertEqual(len(instances["x0_y0"]),0)
        i=instances["x1_y0"][0]
        self.assertEqual(i["localPosition"],[0.,10.,10.])
        self.assertEqual(i["worldPosition"],[X+256,Y+10,10.])

    def test_road_conflict_moves_only_bounded_to_sidewalk(self):
        road=box(X,Y,X+10,Y+25);walk=box(X+10,Y,X+13,Y+25);empty=GeometryCollection()
        p=candidate("lamp",X+9.5,Y+5)
        q,reason=rp.position_candidate(p,road,walk,empty)
        self.assertIsNone(reason)
        self.assertTrue(walk.covers(q))
        self.assertFalse(road.contains(q))
        self.assertLess(q.distance(Point(X+9.5,Y+5)),2.5)
        self.assertEqual(rp.position_candidate(candidate("lamp",X+3,Y+5),road,walk,empty)[1],"road-conflict-outside-snap-limit")

    def test_container_and_inferred_canopy_policy(self):
        road=box(X,Y,X+10,Y+25);empty=GeometryCollection()
        self.assertIsNone(rp.position_candidate(candidate("container",X+1,Y+5),road,empty,empty)[1])
        self.assertEqual(rp.position_candidate(candidate("container",X+5,Y+10),road,empty,empty)[1],"container-deep-in-road")
        inferred=candidate("tree",X+.1,Y+5,evidence="inferred-lidar-canopy")
        self.assertEqual(rp.position_candidate(inferred,road,box(X-2,Y,X,Y+25),empty)[1],"inferred-canopy-on-road")

    def test_mixed_road_geometry_uses_only_surface_for_curb(self):
        surface=box(X,Y,X+10,Y+25)
        road=GeometryCollection([surface,LineString([(X+10,Y+25),(X+18,Y+25)])])
        self.assertIsNone(road.boundary)
        empty=GeometryCollection()
        near=candidate("container",X+1,Y+5,"near")
        deep=candidate("container",X+5,Y+10,"deep")
        line=candidate("lamp",X+14,Y+25,"line")
        self.assertIsNone(rp.position_candidate(near,road,empty,empty)[1])
        self.assertEqual(rp.position_candidate(deep,road,empty,empty)[1],"container-deep-in-road")
        self.assertIsNone(rp.position_candidate(line,road,empty,empty)[1])
        a=areas()
        instances,rejected,_=rp.allocate([near,deep,line,candidate("lamp",X+270,Y+30,"other")],a,road,empty,empty,empty)
        self.assertEqual(len(rejected),1)
        self.assertTrue(rp.validate(instances,a,road,empty,empty)["passed"])

    def test_after_placement_overlap_suppressed_and_validation(self):
        a=areas();empty=GeometryCollection()
        p=[candidate("lamp",X+10,Y+5,"A"),candidate("lamp",X+10.1,Y+5.1,"B"),
           candidate("lamp",X+260,Y+10,"C")]
        instances,unplaced,_=rp.allocate(p,a,empty,empty,empty,empty)
        self.assertEqual(len(unplaced),1);self.assertEqual(unplaced[0]["reason"],"duplicate-after-placement")
        report=rp.validate(instances,a,empty,empty,empty)
        self.assertTrue(report["passed"])

    def test_unknown_terrain_not_flattened(self):
        a=areas();a["x0_y0"]["h"][:]=np.nan;empty=GeometryCollection()
        p=candidate("tree",X+10,Y+10)
        instances,unplaced,_=rp.allocate([p],a,empty,empty,empty,empty)
        self.assertFalse(instances["x0_y0"])
        self.assertEqual(unplaced[0]["reason"],"missing-native-terrain")

    def test_canopy_samples_and_genuine_height(self):
        chm=np.zeros((60,60),np.float32)
        chm[18:23,18:23]=12.
        bounds=(X,Y,X+30,Y+30)
        crown=rp.crown_at(chm,bounds,X+10.25,Y+10.25)
        self.assertEqual(crown["height"],12.)
        self.assertGreater(crown["radius"],.7)
        self.assertIsNone(rp.crown_at(chm,bounds,X+1,Y+1))
        self.assertEqual(len(rp.canopy_peaks(chm,bounds)),1)

    def test_optional_layer_failure_not_confused_with_empty_inventory(self):
        from regional_wfs import acquire
        with tempfile.TemporaryDirectory() as tmp, patch("regional_wfs.LAYERS",{"containers":("w","c")}), \
                patch("regional_wfs.fetch_layer",side_effect=URLError("temporary")):
            out=Path(tmp)/"wfs"
            meta=acquire([X,Y,X+20,Y+20],out)
            self.assertEqual(meta["containers"]["availability"],"unavailable")
            self.assertEqual(json.loads((out/"containers.geojson").read_text())["availability"],"unavailable")

    def test_legacy_container_fallback_only_when_live_is_unavailable(self):
        bounds=(580000.,6137696.,580512.,6137952.)
        def load(_,layer):
            return {"source":"mock:"+layer,"numberReturned":0,"features":[],
                    "availability":"unavailable" if layer=="containers" else "available"}
        with patch.object(rp.rw,"read_layer",side_effect=load):
            result,_,stats=rp.source_candidates(None,bounds,np.zeros((1,1)))
            self.assertGreater(len(result),0)
            self.assertTrue(all(p["evidence"]=="legacy-municipal-derived" for p in result))
            self.assertEqual(stats["containers"]["availability"],"unavailable")
        with patch.object(rp.rw,"read_layer",return_value={"source":"mock","numberReturned":0,"features":[],"availability":"available"}):
            result,_,_=rp.source_candidates(None,bounds,np.zeros((1,1)))
            self.assertFalse(result)

    def test_sensor_evidence_not_rendered_as_physical_hardware(self):
        a=areas()
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            (p/"signals.json").write_text(json.dumps({"signals":[{"x":X+1,"y":Y+1,"kind":"crossing","name":"known site","osm_nodes":[123]}]}))
            evidence=rp.reference_evidence(a,p)["x0_y0"]
            self.assertFalse(evidence[0]["renderable"])
            self.assertEqual(evidence[0]["osmNodes"],[123])


class MeshTests(unittest.TestCase):
    def test_mesh_shared_for_two_instances(self):
        items=[{"id":str(i),"prototype":"tree","localPosition":[i*3,0,10.],"headingRad":0.,"previewScale":[2,7,2]} for i in range(2)]
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"props.glb"
            summary=mesh.write_preview(p,items)
            self.assertEqual(summary["nodes"],2)
            self.assertEqual(summary["sharedMeshes"],1)
            data=p.read_bytes()
            self.assertEqual(struct.unpack_from("<4sII",data),(b"glTF",2,len(data)))
            length,_=struct.unpack_from("<I4s",data,12)
            doc=json.loads(data[20:20+length])
            self.assertEqual(doc["nodes"][0]["mesh"],doc["nodes"][1]["mesh"])
            self.assertEqual(doc["nodes"][1]["translation"],[3,10.,0])

    def test_prototypes_non_degenerate(self):
        for key,parts in mesh.prototypes().items():
            for v,f,_ in parts:
                self.assertTrue(np.isfinite(v).all(),key)
                self.assertLess(int(f.max()),len(v))
                area=np.linalg.norm(np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]),axis=1)
                self.assertTrue((area>1e-10).all(),key)


class SpatialRepairs(unittest.TestCase):
    def setUp(self):
        self.areas = {"x0_y0": areas()["x0_y0"]}
        self.empty = GeometryCollection()
        self.building = box(X+5, Y+4, X+10, Y+26)
        self.walk = box(X+10, Y, X+14, Y+30)

    def batch(self, items, *, walk=None, buildings=None, road=None):
        road = self.empty if road is None else road
        walk = self.walk if walk is None else walk
        buildings = self.building if buildings is None else buildings
        return rp.allocate(items, self.areas, road, walk, buildings, self.empty)

    def test_rejects_a_move_across_a_barrier_before_certification(self):
        lamp = candidate("lamp", X+9.8, Y+10, "post")
        target = Point(X+11.5, Y+10)
        road = box(X+10.4, Y+9, X+10.8, Y+11)
        with patch.object(rp.spatial, "repair", return_value=(target, None)):
            instances, rejected, _ = self.batch([lamp], road=road)
        self.assertFalse(instances["x0_y0"])
        self.assertEqual(rejected[0]["reason"], "unsafe-spatial-correction")
        self.assertEqual(rejected[0]["sourcePosition"], lamp["sourcePosition"])

    def test_container_inside_building_keeps_evidence_and_fits_narrow_walk(self):
        # Similar to the 0.85 m intrusion and 1.97 m sidewalk in x-21_y-7.
        walk = box(X+10.115, Y, X+12.085, Y+30)
        road = box(X+12.085, Y, X+25, Y+30)
        item = candidate("container", X+9.15, Y+10)
        instances, rejected, _ = self.batch([item], walk=walk, road=road)
        self.assertFalse(rejected)
        obj, = instances["x0_y0"]
        self.assertEqual(obj["sourcePosition"], item["sourcePosition"])
        self.assertEqual(obj["spatialCorrection"]["reason"], "building-overlap")
        self.assertAlmostEqual(obj["sourceShiftM"], 1.945, places=5)
        self.assertTrue(walk.covers(Point(obj["worldPosition"][:2]).buffer(.97999)))
        self.assertTrue(rp.validate(instances, self.areas, road, walk, self.building)["passed"])
        obj["sourceShiftM"] = 0
        failures = rp.validate(instances, self.areas, road, walk, self.building)["failures"]
        self.assertIn([obj["id"], "incorrect-source-shift"], failures)

    def test_overlapping_edge_is_repaired_even_if_center_is_clear(self):
        item = candidate("container", X+10.5, Y+12)
        instances, rejected, _ = self.batch([item])
        self.assertFalse(rejected)
        obj, = instances["x0_y0"]
        self.assertGreaterEqual(obj["sourceShiftM"], .4799)

    def test_limits_ambiguity_and_obstacles_fail_closed(self):
        cases = [
            (candidate("lamp", X+6, Y+10), self.walk, self.empty, "no-nearby-sidewalk"),
            (candidate("container", X+9.5, Y+10), box(X+10,Y,X+11.95,Y+30), self.empty,
             "no-safe-local-placement"),
            (candidate("lamp", X+9.8, Y+10), box(X+11,Y,X+14,Y+30), box(X+10,Y,X+11,Y+30),
             "no-safe-local-placement"),
            (candidate("lamp", X+9.8, Y+10),
             unary_union([box(X+10,Y,X+14,Y+9.5),box(X+10,Y+10.5,X+14,Y+20)]),
             self.empty, "ambiguous-sidewalk"),
        ]
        for item, walk, road, failure in cases:
            with self.subTest(failure=failure):
                instances, rejected, _ = self.batch([item], walk=walk, road=road)
                self.assertFalse(instances["x0_y0"])
                self.assertEqual(rejected[0]["repairFailure"], failure)

    def test_deterministic_mixed_footprints_and_validation(self):
        items = [candidate("lamp", X+12, Y+10, "lamp"),
                 candidate("container", X+12, Y+10.5, "bin")]
        result = self.batch(items)
        self.assertEqual(result, self.batch(items[::-1]))
        instances, rejected, _ = result
        self.assertFalse(rejected)
        a, b = instances["x0_y0"]
        self.assertEqual(b["spatialCorrection"]["obstacleId"], a["id"])
        self.assertGreaterEqual(math.dist(a["worldPosition"][:2], b["worldPosition"][:2]), 1.08)
        b["worldPosition"] = a["worldPosition"]
        failures = rp.validate(instances, self.areas, self.empty, self.walk, self.building)["failures"]
        self.assertIn([b["id"], "prop-overlap"], failures)

    def test_reserves_fixed_inventory_before_repair_and_inferred_crowns_last(self):
        lamp = candidate("lamp", X+9.8, Y+10, "post")
        tree = candidate("tree", X+10.2, Y+10, "tree")
        inferred = candidate("tree", X+10.2, Y+10, "peak", "inferred-lidar-canopy")
        instances, rejected, _ = self.batch([lamp, tree])
        self.assertFalse(rejected)
        placed = {o["kind"]: o for o in instances["x0_y0"]}
        self.assertEqual(placed["tree"]["sourceShiftM"], 0)
        self.assertGreater(placed["lamp"]["sourceShiftM"], .4)
        instances, rejected, _ = self.batch([inferred, lamp])
        self.assertEqual(rejected[0]["id"], inferred["id"])
        self.assertEqual(instances["x0_y0"][0]["kind"], "lamp")

    def test_near_duplicate_rejected_even_when_both_sources_need_repair(self):
        items = [candidate("lamp", X+9.8, Y+10, "one"), candidate("lamp", X+9.7, Y+10, "two")]
        instances, rejected, _ = self.batch(items)
        self.assertEqual(len(instances["x0_y0"]), 1)
        self.assertEqual(rejected[0]["repairFailure"], "possible-duplicate-source")

    def test_coincident_objects_have_no_supported_direction(self):
        items = [candidate("lamp", X+12, Y+10, "one"), candidate("bike_rack", X+12, Y+10, "two")]
        instances, rejected, _ = self.batch(items)
        self.assertEqual(len(instances["x0_y0"]), 1)
        self.assertEqual(rejected[0]["repairFailure"], "ambiguous-coincident-props")

    def test_halo_obstacle_and_cross_sector_repair(self):
        lamp = candidate("lamp", X+255.95, Y+5, "lamp")
        halo = candidate("tree", X+256.05, Y+5, "tree")
        walk = box(X+256, Y, X+260, Y+12)
        instances, rejected, outside = self.batch([lamp, halo], walk=walk)
        self.assertEqual(outside, 1)
        self.assertFalse(instances["x0_y0"])
        self.assertEqual(rejected[0]["obstacleId"], halo["id"])
        self.assertEqual(rejected[0]["repairFailure"], "no-safe-local-placement")

    def test_when_shelter_does_not_fit_keep_stop_evidence(self):
        item = dict(candidate("bus_stop", X+9.9, Y+10), shelter=True)
        instances, rejected, _ = self.batch([item], walk=box(X+10,Y,X+12,Y+30))
        self.assertFalse(rejected)
        obj, = instances["x0_y0"]
        self.assertTrue(obj["shelter"])
        self.assertTrue(obj["shelterWithheld"])
        self.assertEqual(obj["prototype"], "bus_stop")

    def test_legacy_and_inferred_evidence_cannot_trigger_repairs(self):
        for kind, source in [("container","legacy-municipal-derived"),("tree","inferred-lidar-canopy")]:
            instances, rejected, _ = self.batch([candidate(kind, X+9.8, Y+10, evidence=source)])
            self.assertFalse(instances["x0_y0"])
            self.assertEqual(rejected[0]["reason"], "building-overlap")


if __name__=="__main__":
    unittest.main()
