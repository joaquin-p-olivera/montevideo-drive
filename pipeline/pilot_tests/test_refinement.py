"""Paired measurements against known camera geometry."""
import unittest

import numpy as np

from regional_pilot_location import locate, rays, solve
from regional_pilot_refine import adjust, improve, residual
from test_location import frame, GROUND, ORIGIN


def experiment():
    rng = np.random.default_rng(116)
    errors = []
    for _ in range(200):
        rows = []
        for i, (x, y) in enumerate([(106, 95), (111, 100), (113, 108), (109, 111)]):
            row = frame(i, x, (110, 120+100-y, 13))
            row["pose"]["position"][1] = y
            detection = row["candidates"][0]
            noise = np.tile(rng.normal(0, 1.5, 2), 2)
            detection["boxXYXY"] = np.add(detection["boxXYXY"], noise).tolist()
            rows.append(row)
        group = rays(rows, ORIGIN)
        start = solve(group)
        xyz, _ = adjust(group, start)
        target = np.add(ORIGIN, [110, 120, 13])
        errors.append([np.linalg.norm(start-target), np.linalg.norm(xyz-target),
                       np.linalg.norm(residual(group, start))/2, np.linalg.norm(residual(group, xyz))/2])
    return np.array(errors)


class Refinement(unittest.TestCase):
    def test_known_target_with_pixel_noise(self):
        errors = experiment()
        self.assertLess(errors[:, 1].mean(), .9*errors[:, 0].mean())
        self.assertLess(np.percentile(errors[:, 1], 95), np.percentile(errors[:, 0], 95))
        self.assertTrue(np.all(errors[:, 3] <= errors[:, 2]+1e-7))

    def test_weak_depth_despite_exact_pixel_fit(self):
        rows = [frame(i, x, (110, 140, 13)) for i, x in enumerate((108, 112))]
        matched = locate(rows, ORIGIN, GROUND)
        updated = improve(matched, rows, ORIGIN, GROUND)["landmarks"][0]
        self.assertLess(updated["rmsPx"], 1e-6)
        self.assertEqual(updated["refinement"]["reason"], "depth-uncertainty")
        self.assertFalse(updated["refinement"]["stable"])

    def test_independent_predictions_and_evidence_preservation(self):
        rows = [frame(i, x, shift=i % 2) for i, x in enumerate((105, 110, 115))]
        matched = locate(rows, ORIGIN, GROUND)
        updated = improve(matched, rows, ORIGIN, GROUND)
        self.assertEqual(updated, improve(matched, rows[::-1], ORIGIN, GROUND))
        original, result = matched["landmarks"][0], updated["landmarks"][0]
        for key in ("owner", "support", "kind", "id"):
            self.assertEqual(original[key], result[key])
        self.assertNotIn("refinement", original)
        self.assertEqual(result["refinement"]["predictedViews"], 3)
        self.assertTrue(result["refinement"]["stable"])
