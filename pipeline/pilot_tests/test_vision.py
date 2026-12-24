import unittest
from types import SimpleNamespace

import numpy as np

from regional_pilot import associate, context_tiles
from regional_pilot_vision import HEIGHT, WIDTH, compare, components, metrics, rectify
from facade_photos import Camera


class Vision(unittest.TestCase):
    def test_semantics_ignore_masked_regions_and_specks(self):
        labels = np.zeros((100, 100), int)
        for i, value in enumerate((8, 9, 48, 50, 23, 49)):
            labels[10*i:10*i+6, :3] = value
        labels[0, 30] = 48
        labels[80:, :] = 9
        detections = components(labels, np.indices(labels.shape)[0] < 70)
        self.assertEqual([x["kind"] for x in detections],
                         ["crossing", "crossing", "curb-ramp", "signal", "sign", "sign"])
        self.assertEqual(detections[2]["boxXYXY"], [0, 10, 3, 16])

    def test_pose_and_road_association(self):
        projection = SimpleNamespace(transform=lambda x, y: (x, y))
        terrain = SimpleNamespace(at=lambda *p: 0)
        meta = dict(computed_geometry={"coordinates": [0, 0]}, camera_parameters=[420/WIDTH])
        cam = Camera(meta, (0, 0), terrain, projection, WIDTH, HEIGHT)
        image = np.random.default_rng(72).integers(0, 255, (HEIGHT, WIDTH, 3), dtype=np.uint8)
        corrected, valid, fov = rectify(cam, image)
        np.testing.assert_array_equal(corrected[valid], image[valid])
        items = [dict(kind="crossing", boxXYXY=[310, 245, 330, 260])]
        associate(items, [dict(id="x", pathXY=[[-3, 10], [3, 10]]),
                          dict(id="y", pathXY=[[-3, -10], [3, -10]])], cam, terrain, fov)
        self.assertEqual(items[0]["projectedLinks"], [dict(crossing="x", point=2)])

    def test_masked_scoring_reports_support_and_detects_displacement(self):
        photo = np.zeros((80, 100, 3), dtype=np.uint8)
        photo[:, 35:] = 180
        mask = np.ones(photo.shape[:2], bool)
        same = metrics(photo, photo, mask)
        self.assertEqual((same["edgeF1"], same["rgbMAE"]), (1., 0.))
        moved = metrics(photo, np.roll(photo, 20, axis=1), mask)
        self.assertLess(moved["edgeF1"], .1)
        self.assertGreater(moved["rgbMAE"], 30.)
        self.assertEqual(metrics(photo, photo, ~mask)["status"], "insufficient-support")

    def test_neighboring_ground_without_building_dependencies(self):
        keys = ["x-21_y-7", "x-21_y-6", "x-20_y-8", "x-23_y-7"]
        self.assertEqual(context_tiles(keys, keys[0]), set(keys[:3]))

    def test_by_region_ignores_vehicles_and_sky(self):
        photo = np.zeros((80, 100, 3), dtype=np.uint8)
        labels = np.full(photo.shape[:2], 17)
        labels[:20] = 27
        labels[-20:] = 55
        render = np.where(labels[:, :, None] == 17, photo+2, photo+255)
        score = compare(photo, render, labels, np.ones_like(labels, dtype=bool))
        self.assertEqual(score["rgbMAE"], 2.)
        self.assertEqual(score["regions"], {"building": {"pixels": 4000, "rgbMAE": 2.}})

    def test_camera_spread_prioritizes_distinct_crossings(self):
        from unittest.mock import patch
        from regional_pilot_views import select
        images = {str(x): dict(x=x, computed_compass_angle=0, captured_at=date)
                  for date, x in enumerate([110, 12, 10, 20, 300])}
        with patch("regional_pilot_views.survey.location", side_effect=lambda r: (r["x"], 10)):
            chosen = select(images, [0, 0, 256, 256], [(10, 25), (110, 25)], 3)
        self.assertEqual([r["x"] for r in chosen], [10, 110, 20])
