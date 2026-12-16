from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree, box

import regional_fronts as fronts
from regional_fronts_geometry import Scene, supported, visible
from regional_fronts_preview import common_heights, modules
from regional_fronts_survey import run
from regional_mapillary import frontage, wall_key
from regional_world import GRID, digest, encoded, read

SEGMENT = (0, np.array([0., 0.]), np.array([6., 0.]), np.array([0., -1.]))


def rectangle(height=6., offset=0.):
    return (np.array([[0., 8., offset], [6., 8., offset], [6., 8.+height, offset], [0., 8.+height, offset]]),
            np.array([[0, 1, 2], [0, 2, 3]]))


def seal(body):
    body["revision"] = digest(encoded(body))
    return body


class Geometry(unittest.TestCase):
    def test_rays_match_reference(self):
        road = STRtree([box(-1, -14, 12, -8)])
        for occluder, result in [(box(0, -3, 2, -2), True), (box(0, -3, 4, -2), False),
                                 (box(0, -24, 6, -18), True)]:
            obstacles = STRtree([box(0, 0, 6, 6), occluder])
            self.assertEqual(visible([SEGMENT], road, obstacles).tolist(), [result])
            self.assertEqual(frontage(SEGMENT, road, obstacles) == "likely-street", result)
        self.assertFalse(visible([SEGMENT], STRtree([]), STRtree([]))[0])

    def test_mesh_support(self):
        origin = [0., 0., 0.]
        result = supported(SEGMENT, rectangle(), origin)
        self.assertEqual(result, {"baseM": 8., "heightM": 6., "planeErrorM": 0.})
        self.assertIsNone(supported(SEGMENT, rectangle(offset=.03), origin))
        self.assertIsNone(supported(SEGMENT, rectangle(height=2.), origin))
        vertices, faces = rectangle()
        self.assertIsNone(supported(SEGMENT, (vertices, faces[:1]), origin))
        vertices[2, 1] = 12
        self.assertLessEqual(supported(SEGMENT, (vertices, faces), origin)["heightM"], 4.01)

    def test_continuous_top_and_independent_sides(self):
        rows = [{"wallId": str(i), "endpoints": [[a, 0], [a+1, 0]], "heightM": h}
                for i, (a, h) in enumerate([(0, 6), (2, 7), (1, 4), (4, 8)])]
        self.assertEqual(common_heights(rows), {"0": 4, "1": 4, "2": 4, "3": 8})

    def test_module_on_clockwise_footprint(self):
        front = {"wallId": wall_key("b", SEGMENT), "endpoints": [[0., 0.], [6., 0.]],
                 "baseM": 8., "heightM": 5., "planeErrorM": .01, "reverseAlong": False}
        record = {"id": "b", "heightM": 12}
        row = {"id": "b", "fronts": [front]}
        for footprint in (box(0, 0, 6, 6), box(0, 0, 6, 6, ccw=False)):
            wall, = modules(row, [0, 0, 0], (record, footprint))
            self.assertEqual(wall["sizeM"], [6., 5.])
            self.assertEqual(wall["baseLocal"], [0., 8., 0.])
            self.assertEqual(wall["right"], [1., 0., 0.])
            self.assertEqual(wall["appearanceSource"], "procedural")


class Incremental(unittest.TestCase):
    def test_neighbour_dependencies(self):
        def key(x, obstacle, recipe="v1"):
            def tile(i):
                return {"id": str(i), "origin": [i, 0, 0], "bounds": [i, 0, i+10, 10],
                        "buildingIds": ["b"] if i == 0 else [],
                        "assets": {"streets": {"sha256": str(i)}, "buildings": {"sha256": "b"}},
                        "metadata": {"urban": {"sha256": "u"}}}
            buildings = {"b": ({}, box(0, 0, 20, 10)), "other": ({}, box(obstacle, 0, obstacle+1, 1))}
            scene = Scene(None, [tile(0), tile(x)], buildings)
            return scene.dependencies(tile(0), recipe)[0]
        self.assertEqual(key(70, 75), key(80, 85))
        self.assertNotEqual(key(70, 75), key(42, 75))
        self.assertNotEqual(key(70, 75), key(70, 41))
        self.assertNotEqual(key(70, 75), key(70, 75, "v2"))

    def test_rebuild_corrupt_entry(self):
        class Fake:
            def dependencies(self, tile, recipe):
                return "key", []

            def inspect(self, tile, neighbours):
                return [{"id": "b"}]
        with tempfile.TemporaryDirectory() as tmp:
            args = (Fake(), {"id": "x0_y0", "buildingIds": ["b"]}, "v1", Path(tmp))
            rows, reused = fronts.cached(*args)
            self.assertFalse(reused)
            self.assertEqual(fronts.cached(*args), (rows, True))
            (Path(tmp)/"key.json").write_text("{")
            self.assertEqual(fronts.cached(*args), (rows, False))

    def test_report_respects_tile_digest_and_frame(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            wall = {"endpoints": [[102, 218], [105, 218]], "appearance": {}}
            body = encoded({"bounds": [100, 200, 120, 220], "buildings": [{"fronts": [wall]}]})
            tile = {"id": "x1_y2", "sha256": digest(body), "buildings": 1, "buildingsWithFronts": 1,
                    "measuredTints": 1, "surveyed": True}
            (path/"x1_y2.json").write_bytes(body)
            fronts.report(path, {"tiles": [tile]})
            page = (path/"coverage.html").read_text()
            self.assertIn("[2,2,5,2,1]", page)
            self.assertNotIn("/*TILES*/", page)
            (path/"x1_y2.json").write_bytes(b"{}")
            with self.assertRaisesRegex(ValueError, "Changed tile"):
                fronts.report(path, {"tiles": [tile]})

    def test_queue_covers_every_gap_once(self):
        entries = [{"id": str(i), "missingPhotos": i, "surveyed": i == 29} for i in range(30)]
        jobs = fronts.plan(entries, "prior")
        self.assertEqual([len(j["tiles"]) for j in jobs], [12, 12, 5])
        self.assertEqual([i for j in jobs for i in j["tiles"]], [str(i) for i in range(28, 0, -1)]+["29"])

    def test_keep_previous_survey(self):
        base = {"schemaVersion": 1, "worldRevision": "v", "crs": GRID["crs"]}
        old = {"buildingId": "b", "wallId": wall_key("b", SEGMENT), "endpoints": [[0., 0.], [6., 0.]]}
        prior = seal({**base, "kind": "regional-wall-observations", "tiles": [{"tile": "one"}],
                      "walls": [old], "buildings": [{"buildingId": "b"}]})
        index = seal({**base, "kind": "regional-front-index", "observationRevision": prior["revision"],
                      "recipe": fronts.geometry_recipe(), "surveyJobs": [{"tiles": ["two"]}]})
        with self.assertRaisesRegex(ValueError, "Stale"):
            run(None, "v", index, None, "mock")
        with tempfile.TemporaryDirectory() as tmp, patch("regional_archive.verify_world"), \
                patch("regional_facades.owned", return_value={"b": ({"owner": "one"}, None)}), \
                patch("regional_mapillary.process", return_value=({"tile": "two"}, [], [])):
            path = Path(tmp)
            (path/"world.json").write_bytes(encoded({"tiles": [{"id": "one"}, {"id": "two"}]}))
            result = run(path, "v", index, prior, "mock")
            self.assertEqual(result["walls"], [old])
            self.assertEqual(result["tiles"], [{"tile": "one"}, {"tile": "two"}])
