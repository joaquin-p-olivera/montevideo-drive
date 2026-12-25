"""Road exposure, cross-boundary occlusion and measured-only packaging."""
from unittest import TestCase
from unittest.mock import patch

import numpy as np
from scipy.spatial import cKDTree
import shapely as geo

from regional_playable_streets import measured_layer, ranked, road_samples, visible


def rectangle(x, y, width, length):
    vertices = [[x, 0, -y], [x+width, 0, -y], [x+width, 0, -y-length], [x, 0, -y-length]]
    return np.array(vertices), np.array([[0, 1, 2], [0, 2, 3]])


class StreetVisibility(TestCase):
    def setUp(self):
        self.wall = dict(wallId="a", buildingId="home", baseLocal=[252, 0, -5], right=[0, 0, -1],
                         sizeM=[12, 3], appearanceSource="mapillary", confidence="higher", ranges={"near": [], "far": []})
        self.tile = dict(id="x0_y0", origin=[0, 0, 0], buildingIds=["home"], assets={"buildings":{"sha256":"pin"}})
        self.road = cKDTree([[260, 8], [260, 12], [260, 16]])
        self.empty = geo.STRtree([])

    def test_samples_exclude_walk_and_too_narrow_road(self):
        layers = dict(road=rectangle(0, 0, 50, 50), sidewalk=rectangle(0, 0, 20, 50))
        with patch("regional_playable_streets.primitives", return_value=layers):
            pts = road_samples(b"", [256, 512, 0])
            self.assertTrue(len(pts))
            self.assertTrue((pts[:, 0] > 276).all())
            layers["road"] = rectangle(40, 0, 2, 50)
            self.assertFalse(len(road_samples(b"", [0, 0, 0])))

    def test_two_independent_road_views_across_boundary(self):
        result = visible(self.wall, self.tile["origin"], self.road, self.empty)
        self.assertEqual(result["clearSamples"], 3)
        self.assertTrue(all(x > 256 for x, _ in result["eyesXY"]))
        for points in ([[260, 10]], [[260, 10], [260, 11]], [[246, 8], [246, 12]], [[296, 8], [296, 12]]):
            self.assertIsNone(visible(self.wall, self.tile["origin"], cKDTree(points), self.empty))
        screen = geo.STRtree([geo.box(254, 0, 256, 28)])
        self.assertIsNone(visible(self.wall, self.tile["origin"], self.road, screen))

    def test_deterministic_priority_and_no_procedural_promotion(self):
        other = dict(self.wall, wallId="b", appearanceSource="procedural", confidence="procedural")
        rows = ranked([other, self.wall], self.tile, self.road, self.empty)
        self.assertEqual(rows, ranked([self.wall, other], self.tile, self.road, self.empty))
        self.assertEqual(rows[0]["wall"], "a")
        self.assertIsNone(measured_layer(self.tile, rows[1:], [other], None, None, 1024, far=None))

    def test_budget_never_publishes_partial_shell(self):
        rows = ranked([self.wall], self.tile, self.road, self.empty)
        with patch("regional_playable_streets.primitives", return_value={"home": rectangle(0, 0, 10, 10)}), \
             patch("regional_playable_streets.clip", side_effect=lambda tris, wall: tris[:1]), \
             patch("regional_playable_streets.extract", return_value=[dict(wall="a", position="AAAAAA==", color="AAAAAA==")]):
            self.assertIsNone(measured_layer(self.tile, rows, [self.wall], None, None, 20, far=None))
            self.assertEqual(rows[0]["hold"], "budget")
            self.assertNotIn("selected", rows[0])
            result = measured_layer(self.tile, rows, [self.wall], None, None, 1024, far=None)
            self.assertEqual(result["buildings"][0]["id"], "home")
            self.assertTrue(rows[0]["selected"])
