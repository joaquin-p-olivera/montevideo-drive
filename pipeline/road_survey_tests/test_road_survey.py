"""Fixtures for regional road observations. No network requests or image downloads."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch, MagicMock

import laspy
import numpy as np
from pyproj import CRS, Transformer
import shapely as geo

from regional_road_lanes import lane_count
from regional_road_paint import Ortho, cloud_ortho, longitudinal
from regional_road_survey import axis_normal, observe, run, street_features
from regional_world import digest, encoded, read
from survey_signs import mapillary
from world_grid import GRID, tile_bounds


def save(path, doc):
    doc = dict(doc, schemaVersion=1)
    doc["revision"] = digest(encoded(doc))
    path.write_bytes(encoded(doc))
    return doc["revision"]


class PaintTests(unittest.TestCase):
    def setUp(self):
        self.rgb = np.full((80, 80, 3), 90, np.uint8)
        self.image = Ortho((0, 0, 20, 20), self.rgb, "fixture")
        self.road = geo.box(2, 0, 18, 20)

    def probe(self, kind="crossing"):
        return observe(self.image, self.road, [10, 10], [1, 0], 7, kind)

    def test_repeated_bands_and_solid_patches(self):
        self.rgb[32:48, 24:56] = 240
        self.assertEqual(self.probe()["result"], "inconclusive")
        self.rgb[:] = 90
        for i in range(24, 56, 4):
            self.rgb[32:48, i:i+2] = 240
        self.assertEqual(self.probe()["result"], "zebra-candidate")
        self.assertGreaterEqual(self.probe()["headingVotes"], 2)

    def test_stop_line_needs_context_and_paired_lines_need_separation(self):
        self.rgb[38:40, 15:65] = 230
        self.assertEqual(self.probe("stop")["result"], "stop-line-candidate")
        self.assertEqual(self.probe()["result"], "transverse-candidate")
        self.rgb[50:52, 15:65] = 230
        self.assertEqual(self.probe()["result"], "paired-lines-candidate")

    def test_yellow_longitudinal_geometry_and_interrupted_road(self):
        self.rgb[40:42, :] = [200, 175, 30]
        axis = geo.LineString([(3, 10), (17, 10)])
        found = longitudinal(self.image, self.road, axis)
        self.assertEqual([l["color"] for l in found], ["yellow"])
        with_gap = self.road.difference(geo.box(9, 0, 11, 20))
        self.assertFalse(longitudinal(self.image, with_gap, axis))

    def test_holes_no_data_and_geometry_mismatch(self):
        self.image.valid = np.zeros((80, 80), bool)
        self.assertEqual(self.probe()["result"], "insufficient-coverage")
        self.road = geo.box(0, 0, 5, 5)
        self.assertEqual(self.probe()["result"], "road-mismatch")
        self.image = None
        self.assertEqual(self.probe()["result"], "no-image")

    def test_ambiguous_street_heading(self):
        axes = [dict(axis="a", pts=[[0, 10], [20, 10]]), dict(axis="b", pts=[[10, 0], [10, 20]])]
        self.assertIsNone(axis_normal(axes, [10, 10]))
        np.testing.assert_allclose(axis_normal(axes, [3, 10]), [0, 1])

    def test_projected_laz_highest_point_and_missing_pixels(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"color.laz"
            cloud = laspy.create(point_format=3, file_version="1.2")
            cloud.header.add_crs(CRS.from_epsg(5382))
            cloud.x = np.array([1., 1., 1., 5.])
            cloud.y = np.array([1., 1., 1., 5.])
            cloud.z = np.array([2., 5., 7., 3.])
            cloud.red = np.array([1, 180, 40, 65])*256
            cloud.classification = np.array([2, 2, 7, 2])
            cloud.write(path)
            rgb, valid = cloud_ortho(path).sample(np.array([[1, 1], [3, 3], [12, 9]]))
            self.assertEqual(valid.tolist(), [True, False, False])
            self.assertEqual(rgb[0, 0], 180)


class SurveyTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.sid = "x0_y0"
        bounds = tile_bounds(0, 0)
        self.xy = [v+40 for v in bounds[:2]]
        tile = dict(id=self.sid, bounds=bounds, road=geo.geometry.mapping(geo.box(*bounds)),
                    nodes=[dict(id=9, xy=self.xy, tags={"highway": "stop"}, date="2026-01-01")],
                    axes=[dict(axis="s", direction="unknown", pts=[self.xy, bounds[2:]])])
        (self.root/"x0_y0.json").write_bytes(encoded(tile))
        save(self.root/"streets.json", dict(kind="street-context-review", attribution="test",
             crs=GRID["crs"], directionHash="a", directions={"uy.osm.pbf": {"sha256": "pbf"}},
             tiles=[dict(id=self.sid, sha256=digest(encoded(tile)))]))

    def test_lane_agreement_does_not_imply_legal_direction(self):
        axis = dict(osm=[dict(id=1), dict(id=2)], matchedSamples=5, samples=5, reason="no-explicit-direction")
        tags = {1: {"lanes": "2"}, 2: {"lanes": "2"}}
        self.assertEqual(lane_count(axis, tags), (2, "explicit-osm"))
        for fields in ({"lanes": "3"}, {}, {"lanes": "2", "lanes:conditional": "3 @ Mo"}, {"lanes": "2;3"}):
            tags[2] = fields
            self.assertIsNone(lane_count(axis, tags)[0])
        axis["matchedSamples"] = 4
        self.assertEqual(lane_count(axis, tags)[1], "unresolved-match")

    def test_mismatched_lane_snapshot_and_corrupt_sector(self):
        path = self.root/"lanes.json"
        save(path, dict(kind="regional-lane-evidence", directionHash="b", osmHash="pbf"))
        with self.assertRaisesRegex(ValueError, "Lane source"):
            run(self.root, self.root/"out", lanes=path)
        (self.root/"x0_y0.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "Damaged"):
            run(self.root, self.root/"out")
        self.assertFalse((self.root/"out").exists())

    def test_network_replay_and_unknown_coverage(self):
        edge = dict(id="cross", worldXY=self.xy, pathXY=[[1, 1], [1, 9]], basis="inferred-corners")
        raw = encoded(dict(kind="regional-pedestrian-network", schemaVersion=1, crossings=[edge]))
        path = f"metadata/{digest(raw)}.json"
        (self.root/"metadata").mkdir()
        (self.root/path).write_bytes(raw)
        rev = save(self.root/"world.json", dict(kind="regional-world", grid=GRID, tiles=[dict(id=self.sid)],
            pedestrianNetwork=dict(path=path, sha256=digest(raw), bytes=len(raw))))
        with self.assertRaisesRegex(ValueError, "Wrong world"):
            run(self.root, self.root/"a", world=self.root, revision="wrong")
        a = run(self.root, self.root/"a", world=self.root, revision=rev)
        b = run(self.root, self.root/"b", world=self.root, revision=rev)
        self.assertEqual(a, b)
        result = read(self.root/"a/x0_y0.json")
        self.assertTrue(a["inspectionOnly"])
        self.assertEqual(result["crossings"][0]["paint"]["result"], "no-image")
        self.assertEqual(result["axes"][0]["direction"], "unknown")
        self.assertIsNone(result["axes"][0]["laneEvidence"]["lanes"])
        (self.root/path).write_bytes(b"bad")
        with self.assertRaisesRegex(ValueError, "Damaged pedestrian"):
            run(self.root, self.root/"c", world=self.root, revision=rev)

    def test_derived_sign_metadata_only(self):
        lon, lat = Transformer.from_crs(5382, 4326, always_xy=True).transform(*self.xy)
        path = self.root/"features.json"
        path.write_bytes(encoded([dict(id=12, lon=lon, lat=lat, value="regulatory--stop--g1", url="private")]))
        result = street_features(path, {})
        self.assertEqual(result[self.sid][0]["kind"], "stop")
        self.assertNotIn("private", str(result))

    @patch.dict("os.environ", MAPILLARY_ACCESS_TOKEN="fixture")
    @patch("survey_signs.urlopen")
    @patch("survey_signs.decode")
    def test_vector_tile_and_feature_deduplication(self, decode, open_url):
        item = dict(id=23, properties={}, geometry=dict(coordinates=[2048, 2048]))
        decode.return_value = dict(signs=dict(extent=4096, features=[item, item]))
        open_url.return_value = MagicMock()
        bounds = (0.001, -0.021, 0.021, -0.001)
        self.assertEqual([x["id"] for x in mapillary([bounds, bounds])], [23])
        self.assertEqual(open_url.call_count, 1)
