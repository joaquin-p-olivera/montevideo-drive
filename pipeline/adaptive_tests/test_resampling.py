"""Exercise bounded retries without downloading, retaining or inventing extra images."""
from collections import Counter
from copy import deepcopy
from unittest.mock import patch
import unittest

import numpy as np

import regional_adaptive_comparison as paired
import regional_adaptive_resampling as retry
from test_photometry import camera, scene, tree, visibility
from test_recovery import limited, sample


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
                  "walls":{"w":{"views":dict.fromkeys(("a","b"), {"sites":sites})}}}
        self.assertEqual(dict(retry.candidates(sector)), {"w":{"b"}})
        frame = retry.Frame({1:"w"})
        frame.run(None,None,None,None,{0:sites, 1:dict(projected=48,retained=22)},None,None,None)
        self.assertEqual(frame.attempts, {})
        with patch.object(frame, "run") as run:
            retry.light.measure(camera(), np.full((512,512,3),150,np.uint8), scene(),
                                visibility.Obstacles([]), Counter(), {}, retry=frame)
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

    def test_triple_ranking_compares_support_at_the_original_density(self):
        self.assertEqual(retry.equivalent_support(110,225,64), 32)
        self.assertEqual(retry.equivalent_support(12,25,9), 8)
        # An inconsistent fourth view must not displace a stronger, equally recent triple.
        control = paired.Comparison({0:"w"})
        control.attempts[0]["6"] = {}
        extra = dict(sample(6), chroma=np.array([1.15,1.,1.]))
        baseline = {0:[sample(3),sample(4),sample(5)]}
        for support, reason in ((110, "chromaRange"), (retry.equivalent_support(110,225,64), "confirmed")):
            control.extra[0] = [dict(extra, samples=support)]
            self.assertEqual(control.evaluate_retries(baseline, {0:limited()}, None, [])["w"]["decision"], reason)

    def test_check_needs_independent_cameras_and_consistent_color(self):
        wall = limited()
        wid = wall["wallId"]
        control = paired.Comparison({0:wid})
        control.attempts[0]["5"] = {}
        observations = {0:[sample(3), sample(4)]}
        before = deepcopy(observations)
        for extra, expected in ((sample(5), "confirmed"), (dict(sample(5),xy=sample(4)["xy"]), "cameraSpacing"),
                                (dict(sample(5),chroma=np.array([1.15,1.,1.])), "chromaRange")):
            control.extra[0] = [extra]
            trials = control.evaluate_retries(observations, {0:wall}, None, [])
            self.assertEqual(trials[wid]["decision"], expected)
        self.assertEqual([x["id"] for x in observations[0]], [x["id"] for x in before[0]])
        self.assertEqual(retry.transition({"group":"checks","adaptive":"confirmed"}, "chromaRange"), "lost")
