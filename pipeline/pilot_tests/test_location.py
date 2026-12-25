import math
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

from regional_pilot_location import locate
from regional_pilot_views import overlapping

ORIGIN = [573856, 6136928, 0]
GROUND = SimpleNamespace(at=lambda *args: 10.)


def frame(i, x, point=(110, 120, 13), kind="signal", shift=0):
    u = 320+420*(point[0]-x)/(point[1]-100)
    v = 192-420*(point[2]-11.45)/(point[1]-100)+shift
    return dict(imageId=str(i), pose=dict(position=[x, 100, 11.45], fov=2*math.atan(192/420),
                rotation=[[1, 0, 0], [0, 0, -1], [0, 1, 0]]),
                candidates=[dict(kind=kind, boxXYXY=[u-6, v-6, u+6, v+6])])


class Location(unittest.TestCase):
    def test_recover_known_world_point_with_outlier(self):
        frames = [frame(1, 105), frame(2, 110), frame(3, 115), frame(4, 109, shift=48)]
        result = locate(frames, ORIGIN, GROUND)
        self.assertEqual(result, locate(frames[::-1], ORIGIN, GROUND))
        self.assertEqual(len(result["landmarks"]), 1)
        item = result["landmarks"][0]
        self.assertEqual(item["support"], ["1/0", "2/0", "3/0"])
        np.testing.assert_allclose(item["position"], np.add(ORIGIN, [110, 120, 13]), atol=1e-6, rtol=0)
        self.assertLess(item["rmsPx"], .001)
        self.assertEqual(item["owner"], "x-24_y-12")
        self.assertIsNone(result["pending"][0]["groundEstimate"])

    def test_ground_only_and_missing_terrain(self):
        a = frame(1, 110, (110, 120, 10), "crossing")
        b = frame(2, 105, (110, 120, 10), "crossing")
        single = locate([a], ORIGIN, GROUND)
        self.assertFalse(single["landmarks"])
        self.assertAlmostEqual(single["pending"][0]["groundEstimate"][1], ORIGIN[1]+120, delta=.5)
        self.assertEqual(len(locate([a,b], ORIGIN, GROUND)["landmarks"]), 1)
        unsupported = locate([a,b], ORIGIN, SimpleNamespace(at=lambda *a: math.nan))
        self.assertFalse(unsupported["landmarks"])
        self.assertTrue(all(p["groundEstimate"] is None for p in unsupported["pending"]))

    def test_invalid_camera_reuse_and_weak_evidence(self):
        a = frame(1, 108)
        with self.assertRaisesRegex(ValueError, "Repeated"):
            locate([a, a], ORIGIN, GROUND)
        for b in (frame(2, 109), frame(2, 112, kind="sign"), frame(2, 112, shift=50)):
            self.assertFalse(locate([a, b], ORIGIN, GROUND)["landmarks"])
        b = frame(2, 112)
        b["pose"]["rotation"][0][0] = -1
        with self.assertRaisesRegex(ValueError, "Invalid camera"):
            locate([a, b], ORIGIN, GROUND)

    def test_no_repeated_object_or_observation(self):
        frames = [frame(i, x) for i, x in enumerate((105, 110, 115))]
        for row in frames:
            row["candidates"] *= 2
        output = locate(frames, ORIGIN, GROUND)
        self.assertEqual(len(output["landmarks"]), 1)
        self.assertEqual(len(output["pending"]), 3)

    def test_views_share_a_target_within_budget(self):
        images = {str(y): dict(id=str(y), computed_compass_angle=0, captured_at=y)
                  for y in (10, 18, 26, 150)}
        with patch("regional_pilot_views.survey.location", side_effect=lambda r: (20, int(r["id"]))):
            selected = overlapping(images, (0, 0, 256, 256), [(20, 40)], 3)
        self.assertEqual({item["id"] for item in selected}, {"10", "18", "26"})

    def test_blank_frame_is_distinct_from_camera_contract_errors(self):
        from io import BytesIO
        from unittest.mock import Mock
        from PIL import Image
        from regional_pilot import BlankCapture, capture
        page, path = Mock(), Mock()
        page.evaluate.return_value = 3
        for width, error in ((640, BlankCapture), (639, ValueError)):
            png = BytesIO()
            Image.new("RGB", (width, 384)).save(png, format="PNG")
            page.locator.return_value.screenshot.return_value = png.getvalue()
            with self.assertRaises(error) as thrown:
                capture(page, {}, path)
            self.assertIs(type(thrown.exception), error)
        path.write_bytes.assert_not_called()
