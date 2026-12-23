"""Sidewalk topology, municipal evidence and cross-sector navigation."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import shapely
from shapely.geometry import GeometryCollection, Point, box

import regional_props as props
import regional_props_navigation as nav
import regional_props_pedestrian as ped
from test_regional_props import X, Y, areas, candidate

EMPTY = GeometryCollection()


class SidewalkTests(unittest.TestCase):
    def run_batch(self, items, width=2., *, walls=EMPTY, approaches=EMPTY, halo=()):
        walk = box(X, Y, X+60, Y+width)
        terrain = {"x0_y0": areas()["x0_y0"]}
        geometry = props.PlacementGeometry(EMPTY, walk, walls)
        instances, rejected, _ = props.allocate(items, terrain, EMPTY, walk, walls, EMPTY, geometry=geometry)
        self.assertFalse(rejected)

        def relocate(item, q):
            item.update(props.placed_instance(item, q, item["owner"], terrain, geometry, EMPTY,
                                              dict(reason="pedestrian-clearance")))

        free, summary, decisions, held = ped.rearrange(instances, halo, geometry, terrain, approaches, relocate)
        result = props.validate(instances, terrain, EMPTY, walk, walls, {"x0_y0": 0})
        self.assertTrue(result["passed"], result)
        return free, instances["x0_y0"], summary, decisions, held

    def test_roadside_estimate_inside_narrow_walk_is_withheld(self):
        obj = candidate("container", X+20, Y+.30)
        free, placed, summary, _, held = self.run_batch([obj], 3.12, walls=box(X, Y, X+60, Y+1.15))
        self.assertFalse(placed)
        self.assertEqual(summary["byAction"], {"withheld-estimate": 1})
        self.assertEqual(held[0]["sourcePosition"], obj["sourcePosition"])
        self.assertEqual(held[0]["reason"], "sidewalk-blockage")
        self.assertTrue(free.covers(Point(X+20, Y+2.1)))

    def test_lamp_relocated_only_when_it_splits_a_path(self):
        lamp = candidate("lamp", X+20, Y+1)
        free, rows, stats, _, _ = self.run_batch([lamp])
        self.assertEqual(stats["byAction"], {"relocated": 1})
        self.assertEqual(rows[0]["sourcePosition"], lamp["sourcePosition"])
        self.assertLessEqual(rows[0]["sourceShiftM"], 2.5)
        self.assertEqual(len(list(props.u.polygon_parts(free))), 1)
        self.assertGreaterEqual(free.distance(Point(rows[0]["worldPosition"][:2])), .70)
        _, rows, stats, _, _ = self.run_batch([lamp], 5.)
        self.assertEqual(stats["conflicts"], 0)
        self.assertEqual(rows[0]["sourceShiftM"], 0)

    def test_fixed_tree_blocks_navigation_and_cannot_be_moved(self):
        tree = candidate("tree", X+20, Y+1)
        free, rows, stats, _, _ = self.run_batch([tree])
        self.assertEqual(stats["byAction"], {"retained-obstacle": 1})
        self.assertEqual(len(list(props.u.polygon_parts(free))), 2)
        self.assertEqual(rows[0]["sourceShiftM"], 0)
        self.assertEqual(rows[0]["reviewReason"], "sidewalk-blockage")

    def test_measured_furniture_is_retained_when_no_clear_margin_exists(self):
        item = candidate("container", X+20, Y+1)
        free, rows, stats, _, held = self.run_batch([item])
        self.assertFalse(held)
        self.assertEqual(len(rows), 1)
        self.assertEqual(stats["byAction"], {"retained-obstacle": 1})
        self.assertFalse(free.covers(Point(item["sourcePosition"])))

    def test_halo_and_crossing_approaches_constrain_repairs(self):
        point = Point(X+20, Y+2)
        lamp = candidate("lamp", point.x, point.y)
        neighbor = candidate("container", X+21.2, Y+.98, "bin")
        free, rows, _, decisions, _ = self.run_batch(
            [lamp], 5., approaches=point.buffer(.5), halo=[(neighbor, Point(neighbor["sourcePosition"]))])
        self.assertEqual(decisions[0]["reason"], "crossing-approach")
        self.assertGreater(Point(rows[0]["worldPosition"][:2]).distance(point), 1.2)
        self.assertGreaterEqual(free.distance(Point(neighbor["sourcePosition"])), 1.58)

    def test_blocked_terrain_and_intrinsically_narrow_walk_are_excluded(self):
        terrain = areas()
        terrain["x0_y0"]["h"][:, 10] = np.nan
        walk = box(X, Y, X+60, Y+5)
        geo = props.PlacementGeometry(EMPTY, walk, EMPTY)
        free = ped.center_space(geo, terrain)
        self.assertFalse(free.intersects(Point(X+20, Y+3)))
        self.assertFalse(free.intersects(Point(X+18, Y+3)))
        self.assertTrue(self.run_batch([], 1.1)[0].is_empty)

    def test_determinism_and_combined_clearance(self):
        rows = [candidate("lamp", X+20, Y+.8, "a"), candidate("lamp", X+20, Y+1.6, "b")]
        first = self.run_batch(rows, 2.4)
        self.assertEqual(first, self.run_batch(rows[::-1], 2.4))
        self.assertEqual(first[2]["conflicts"], 1)


class NavigationTests(unittest.TestCase):
    def test_mesh_respects_holes_and_links_opposite_sides(self):
        terrain = areas()
        free = box(X+6, Y+10, X+500, Y+15).difference(box(X+40, Y+11, X+42, Y+14))
        meshes = {sid: nav.mesh(free, area) for sid, area in terrain.items()}
        nav.connect(meshes)
        left, right = meshes.values()
        self.assertEqual(left["portals"][0][2], "x1_y0")
        self.assertEqual(right["portals"][0][2], "x0_y0")
        self.assertEqual(left["portals"][0][4:], [10000, 15000])
        v = np.asarray(left["verticesLocalMm"])/1000 + [X,Y]
        triangles = shapely.polygons(v[np.asarray(left["triangles"])])
        self.assertTrue(shapely.covers(free, triangles).all())
        self.assertAlmostEqual(shapely.area(triangles).sum(), 250*5-6)

    def test_recheck_exported_triangles_against_actual_obstacles_and_bounds(self):
        terrain = areas()
        sid = "x0_y0"
        walk = box(X, Y, X+40, Y+5)
        geo = props.PlacementGeometry(EMPTY, walk, EMPTY)
        routes = {sid: nav.mesh(walk.buffer(-.61), terrain[sid])}
        nav.verify_clearance(routes, terrain, geo, {}, [])
        halo = [(candidate("lamp", X+20, Y+2), Point(X+20, Y+2))]
        with self.assertRaisesRegex(ValueError, "obstacle clearance"):
            nav.verify_clearance(routes, terrain, geo, {}, halo)
        routes[sid]["verticesLocalMm"][0][1] = 10
        with self.assertRaisesRegex(ValueError, "sidewalk"):
            nav.verify_clearance(routes, terrain, geo, {}, [])

    def test_edges_that_only_touch_are_disconnected(self):
        a, b = areas().values()
        data = {"x0_y0": nav.mesh(box(X+240,Y+10,X+256,Y+12), a),
                "x1_y0": nav.mesh(box(X+256,Y+12,X+270,Y+14), b)}
        nav.connect(data)
        self.assertFalse(any(r["portals"] for r in data.values()))
        self.assertFalse(nav.mesh(EMPTY, a)["triangles"])

    def test_segment_counts_are_not_invented_ramp_points_or_crossing_links(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            data = areas()
            sites = nav.survey(folder, data, EMPTY)
            self.assertEqual(sites["x0_y0"]["surveyStatus"], "unavailable")
            def save(key, features):
                (folder/(key+".geojson")).write_text(json.dumps(dict(
                    crs=dict(type="name", properties=dict(name="EPSG:5382")), features=features)))
            segment = dict(type="LineString", coordinates=[[X+200, Y+10], [X+300, Y+10]])
            save("accessibility", [dict(id="a", geometry=segment, properties=dict(ID_VEREDA="a", NUM_RAM=2)),
                                   dict(id="b", geometry=segment, properties={})])
            save("crossings", [dict(id="c", geometry=dict(type="Point", coordinates=[X+256, Y+14]),
                                    properties=dict(cod_nombre_via_ini=1, cod_nombre_via_fin=2))])
            sites = nav.survey(folder, data, box(X+200, Y+8, X+300, Y+10))
            self.assertFalse(sites["x0_y0"]["junctions"])
            self.assertEqual(len(sites["x1_y0"]["junctions"][0]["candidateCornersXY"]), 1)
            for row in sites.values():
                self.assertEqual([s["reportedRamps"] for s in row["rampSegments"]], [2, None])
                self.assertNotIn("rampPoints", row)

    def test_verified_zebra_protects_both_ends(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path/"crosswalks.json").write_text(json.dumps({"zebras": [[X, Y, 1, 0, 12, 3]]}))
            shape = nav.approaches(path)
            self.assertTrue(shape.covers(Point(X-6, Y)))
            self.assertTrue(shape.covers(Point(X+6, Y)))
            self.assertFalse(shape.covers(Point(X, Y)))
