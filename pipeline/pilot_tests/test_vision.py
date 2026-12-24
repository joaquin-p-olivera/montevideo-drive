import unittest
from types import SimpleNamespace

import numpy as np

from regional_pilot import associate
from regional_pilot_vision import HEIGHT, WIDTH, components, metrics, rectify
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
