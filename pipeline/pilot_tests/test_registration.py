import math
from unittest import TestCase
from unittest.mock import patch

import numpy as np
import shapely as geo

from regional_pilot_location import locate
from regional_pilot_refine import improve
from regional_pilot_registration import accept, moved, project, register
from regional_pilot_views import frontage
from regional_reconstruction_surface import align, check
from test_location import frame, GROUND, ORIGIN


class Registration(TestCase):
    def test_pose_recovery_and_independent_depth_bands(self):
        pose = frame(1, 110)["pose"]
        points = np.array([[x, y, 10] for x in (107, 113) for y in np.arange(106., 131., .3)])
        for shift, angle in ((.18, .012), (-.19, .009), (.11, -.014)):
            actual = moved(pose, shift, angle)
            boundary, _ = project(actual, points)
            corrected, stats = register(pose, points, boundary)
            self.assertAlmostEqual(stats["lateralM"], shift, delta=.002)
            self.assertAlmostEqual(stats["yawDeg"], math.degrees(angle), delta=.01)
            self.assertLess(stats["afterPx"], stats["beforePx"])
            self.assertGreater(stats["validationSamples"], 5)
            self.assertAlmostEqual(np.linalg.det(corrected["rotation"]), 1.)
        self.assertIsNone(register(pose, points[:5], boundary))
        self.assertIsNone(register(pose, points, project(pose, points)[0]))

    def test_hold_when_only_one_render_metric_improves(self):
        original = dict(status="compared", edgeF1=.2, rgbMAE=44.)
        self.assertFalse(accept(original, dict(original, rgbMAE=43.)))
        self.assertFalse(accept(original, dict(original, edgeF1=.3, rgbMAE=45.)))
        self.assertTrue(accept(original, dict(original, edgeF1=.3, rgbMAE=43.)))

    def test_short_post_correction_rechecks_both_rays(self):
        rows = [frame(i, x) for i, x in enumerate((106, 114))]
        source = locate(rows, ORIGIN, GROUND)
        for gap, expected in ((.04, True), (.16, False), (1., False)):
            result = improve(source, rows, ORIGIN, GROUND)
            road, walk = geo.box(0, 0, 256, 120+gap), geo.box(0, 120+gap, 256, 256)
            align(result, rows, ORIGIN, GROUND, road, walk)
            track = result["landmarks"][0]
            self.assertEqual(track["alignment"]["applied"], expected)
            if expected:
                self.assertTrue(check(track, ORIGIN, road, walk)["compatible"])
                self.assertLessEqual(track["rmsPx"], .8)
                self.assertAlmostEqual(track["alignment"]["distanceM"], .12)
            else:
                self.assertEqual(track["position"], track["alignment"]["original"])

    def test_replace_a_spare_camera_only_for_new_pairs(self):
        images = {str(i): dict(id=str(i), computed_compass_angle=0) for i in range(7)}
        wall = dict(appearanceSource="procedural", baseLocal=[15, 2, -28], right=[1, 0, 0], sizeM=[10, 4])
        xy = [(20, 10), (65, 10), (85, 10), (100, 10), (120, 10), (140, 10), (24, 10)]
        with patch("regional_pilot_views.survey.location", side_effect=lambda v: xy[int(v["id"])]):
            with patch("regional_pilot_views.overlapping", return_value=list(images.values())[:6]):
                selected, stats = frontage(images, (0, 0, 256, 256), [], [wall], 6)
        self.assertEqual(len(selected), 6)
        self.assertEqual(len({i["id"] for i in selected}), 6)
        self.assertEqual(stats, dict(swaps=1, estimatedPairsBefore=0, estimatedPairsAfter=1))
        self.assertEqual(selected[:4], list(images.values())[:4])

    def test_explicit_rounding_orders_for_oblique_trim(self):
        from regional_reconstruction_mesh import fused, split
        # Two nearly cancelling products differ on AVX2 and AVX512 BLAS kernels.
        eps = 2.**-27
        basis = np.array([[1., 0., -1.+eps], [0., 1., 0.], [1.-eps, 0., 1.]])
        vector = [-1., 3., 1.+eps]
        self.assertEqual(split(vector, basis)[0], 0.)
        self.assertEqual(fused(vector, basis)[0], -eps**2)
        self.assertEqual(fused(vector, basis)[1], 3.)
        np.testing.assert_equal(fused([1., 2., 0.], basis), split([1., 2., 0.], basis))
