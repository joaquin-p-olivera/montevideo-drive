"""Exercise bounded retries without downloading, retaining or inventing extra images."""
from collections import Counter
from unittest.mock import patch
import unittest

import numpy as np

import regional_adaptive_comparison as paired
import regional_adaptive_resampling as retry
from test_photometry import camera, scene, tree, visibility
from test_recovery import sample


class DenseGrid(unittest.TestCase):
    def test_one_or_two_missing_sites_only(self):
        for n in range(8,65):
            for kept in range(n+1):
                passed = kept >= 8 and kept >= .45*n
                self.assertEqual(kept >= retry.light.minimum(n), passed)
        for n, passing in ((8,8),(16,8),(48,22),(64,29)):
            for deficit in range(4):
                self.assertEqual(retry.borderline(dict(projected=n, retained=passing-deficit)),
                                 deficit in (1,2))
        self.assertFalse(retry.borderline({}))
        self.assertFalse(retry.borderline(dict(projected=7, retained=7)))

    def test_no_exposure_no_retry_and_non_targets_excluded(self):
        sites = dict(projected=48, retained=21)
        sector = {"frames":{"a":{"fewWalls":True},"b":{"fewWalls":False}},
                  "walls":{"w":{"group":"missing","adaptive":"singleView","views":dict.fromkeys(("a","b"), {"sites":sites})}}}
        self.assertEqual(dict(retry.candidates(sector)), {"w":{"b"}})
        frame = retry.Frame({1:"w"})
        frame.run(None,None,None,None,{0:sites, 1:dict(projected=48,retained=22)},None,None,None)
        self.assertEqual(frame.attempts, {})
        with patch.object(frame, "run") as run:
            retry.light.measure(camera(), np.full((512,512,3),150,np.uint8), scene(),
                                visibility.Obstacles([]), Counter(), {}, retry=run)
            run.assert_not_called()

    def test_duplicate_centers_are_conservative_and_cannot_manufacture_support(self):
        uv = np.array([[1.5,3.2], [1.1,3.9], [3.2,4.5]])
        centers, hidden = retry.unique_centers(uv, [False, True, False])
        self.assertEqual(centers.tolist(), [[1,3],[3,4]])
        self.assertEqual(hidden.tolist(), [True,False])
        cam = camera()
        cam.f = .001
        frame = retry.Frame({1:"w"})
        original = dict(projected=64, retained=28)
        frame.run(cam, None, scene(), visibility.Obstacles([]), {1:original}, None, None, None)
        record = frame.attempts[1]
        self.assertEqual(retry.status(record, original), "lowResolution")
        self.assertFalse(frame.usable)
        retry.validate_record(record, original)

    def test_dense_nodes_include_original_and_retest_obstacles(self):
        cam, world = camera(), scene()
        coarse = retry.light.sample_points(1, cam, world)
        dense = retry.light.sample_points(1, cam, world, dense=True)
        self.assertEqual(len(dense), 225)
        np.testing.assert_allclose(dense.reshape(15,15,3)[::2,::2].reshape(-1,3), coarse)
        frame = retry.Frame({1:"w"})
        original = dict(projected=64, retained=28)
        image = np.full((512,512,3), 120, np.uint8)
        objects = visibility.Obstacles([tree(0,-8,heightM=6,radiusM=4)])
        frame.run(cam, image, world, objects, {1:original}, None, np.ones(3), 120)
        record = frame.attempts[1]
        retry.validate_record(record, original)
        self.assertGreater(record["sites"]["obstructed"], 0)
        self.assertEqual(retry.status(record, original), "lowSupport")
        self.assertFalse(frame.usable)

    def test_retry_uses_original_exposure_and_gain(self):
        frame = retry.Frame({1:"w"})
        image = np.full((512,512,3), 100, np.uint8)
        gain = np.array([1.05, 1., .96])
        frame.run(camera(), image, scene(), visibility.Obstacles([]),
                  {1:dict(projected=64,retained=28)}, None, gain, 140)
        chroma, rel, n, _ = frame.usable[1]
        self.assertEqual(n, 64)
        self.assertEqual(frame.attempts[1]["sites"]["retained"], 225)
        np.testing.assert_allclose(chroma*rel, gain*100/140)

    def test_support_is_comparable_to_original_density(self):
        self.assertEqual(retry.equivalent_support(110,225,64), 32)
        self.assertEqual(retry.equivalent_support(12,25,9), 8)

    def test_no_retry_for_existing_colors_or_multi_view_walls(self):
        control = paired.Comparison({0:"checked", 1:"measured", 2:"rejected"}, {0: {}})
        self.assertEqual(control.missing, {1,2})
        observations = {0:[sample(3)], 1:[sample(3),sample(4)], 2:[sample(3),sample(4)]}
        control.pending["5"] = (None, None, None, {k:{} for k in range(3)}, None, None, None)
        with patch.object(retry.Frame, "run") as run:
            self.assertEqual(control.recover(observations, None, None), {})
        run.assert_not_called()
        self.assertFalse(control.pending)

    def test_outlier_cannot_hide_behind_two_agreeing_views(self):
        rows = [sample(1), sample(2), dict(sample(3), chroma=[1.15,1.,1.])]
        self.assertIsNotNone(paired.survey.summarize(rows))
        self.assertEqual(retry.assess(rows), ("colorRejected", None))
        self.assertEqual(retry.assess(rows[:1]), ("singleView", None))
        self.assertEqual(retry.assess(rows[:2])[0], "measured")
