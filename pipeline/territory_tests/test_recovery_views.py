import unittest
from unittest.mock import patch

import numpy as np

from regional_recovery_views import RecoveryPass, diversify, windows


class RecoveryViews(unittest.TestCase):
    def test_spare_views_must_be_independent_and_preserve_pairs(self):
        positions = dict(a=(0, 0), b=(3, 0), c=(3.1, 0), d=(4, 8))
        visible = dict.fromkeys(positions, {0})
        self.assertEqual(diversify(["a", "b"], positions, visible, 4), ["a", "b", "d"])
        self.assertEqual(diversify(["a", "b"], positions, visible, 2), ["a", "b"])

    def test_bounded_search_and_unresolved_diagnostics(self):
        focus = np.arange(2), np.array([[1, 2], [2, 3]]), np.array([[1, 4], [2, 5]]), np.array([[1, 0], [1, 0]])
        bounds = (0, 0, 64, 64)
        self.assertEqual(list(windows(focus, bounds)), [(0, 0, 44, 44)])
        job = RecoveryPass(True)
        with patch("regional_revisit_views.inventory", return_value=({}, True)), \
                patch("regional_mapillary.inventory", return_value=({}, False)):
            self.assertEqual(job.select(bounds, "", set(), {}, focus, None, 4, {0:"x", 1:"y"})[2], [])
        job.assess({1: [{"id":"a"}]}, [], [])
        result = job.report({}, [])["recoveryViews"]
        self.assertEqual(result["pending"], {"x":"no-fresh-pair", "y":"single-sample"})
