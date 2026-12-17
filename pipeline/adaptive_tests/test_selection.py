"""Offline camera selection before any pixel transfers."""
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_selection as selection
import regional_adaptive_visibility as visibility
import regional_revisit_views as revisit
from test_photometry import scene
from test_recovery import DAY, STAMP


def photo(key, x, y, days=0):
    return dict(id=key, computed_geometry=dict(coordinates=(x, y)), computed_compass_angle=0,
                captured_at=STAMP+days*DAY)


class Screening(unittest.TestCase):
    def setUp(self):
        self.scene = scene()
        self.terrain = SimpleNamespace(at=lambda x, y: 0.)
        self.empty = visibility.Obstacles([])
        identity = SimpleNamespace(transform=lambda x, y: (x, y))
        for mock in (patch.object(selection.survey, "PROJECT", identity),
                     patch.object(revisit.world_grid, "tile_id", return_value="s"),
                     patch.object(selection.survey, "fetch", side_effect=AssertionError("Unexpected download"))):
            mock.start()
            self.addCleanup(mock.stop)

    def test_exposure_references_outside_target_and_history_filter(self):
        # Both close cameras see the center target, but each loses a different
        # reference at the edge of the frame. The distant pair sees all three.
        items = [photo("a", -2, -8), photo("b", 2, -8), photo("c", -2, -18),
                 photo("d", 2, -18), photo("z", 0, -18)]
        target = tuple(row[1:2] for row in self.scene[0])
        for order in (items, items[::-1]):
            images = {i["id"]: i for i in order}
            screen = selection.Screen(images, self.terrain, self.scene, self.empty)
            args = (images, {"z"}, {"s"}, target, self.scene[-1], 2)
            self.assertEqual(revisit.select(*args, prefer_support=True), (["a", "b"], 1))
            trace = diagnostics.Trace()
            self.assertEqual(revisit.select(*args, trace=trace, prefer_support=True, preflight=screen),
                             (["c", "d"], 1))
            self.assertEqual(trace.photos["history"], 1)
            self.assertEqual(screen.changed, {"c", "d"})
            self.assertEqual(screen.summary({"c"}, {"c"}), dict(tested=2, weak=2, alternatives=2,
                             replaced=2, analyzed=1, analyzedIds=["c"], withSamples=1))

    def test_panorama_ground_and_occlusion(self):
        item = dict(photo("1", 0, -18), is_pano=True, computed_compass_angle=180)
        def viable():
            return selection.viable(item, self.terrain, self.scene, self.empty, {1})
        self.assertTrue(viable())
        with patch.object(self.empty, "blocked", side_effect=lambda c,p: np.ones(len(p), bool)):
            self.assertFalse(viable())
        self.terrain.at = lambda x, y: np.nan
        self.assertFalse(viable())

    def pick(self, extras, checks=False):
        base = [photo("a", 0, 0), photo("b", 3, 0)]
        if checks:
            base.append(photo("c", 6, 0))
        images = {i["id"]: i for i in base+extras}
        trace = diagnostics.Trace()
        visible = {k: {1} for k in images}
        for key, item in images.items():
            trace.visible(key, item, item["computed_geometry"]["coordinates"], {1} if checks else set())
        pairs = {} if checks else revisit.pair_options(trace.positions, visible)
        control = ([i["id"] for i in base], int(bool(pairs)))
        screen = selection.Screen(images, self.terrain, self.scene, self.empty)
        with patch.object(selection, "viable", side_effect=lambda i,*_: i["id"] != "a"):
            keys, _ = screen(control, visible, pairs, {1: ""} if checks else {}, trace)
        return keys, screen

    def test_spacing_dates_and_complete_triples_are_preserved(self):
        for checks, original in ((False, ["a", "b"]), (True, ["a", "b", "c"])):
            for bad in (photo("z", 3.5, 0), photo("z", -3, 0, -1), photo("z", -3, 0, 91)):
                self.assertEqual(self.pick([bad], checks)[0], original)
            self.assertEqual(self.pick([photo("z", -3, 0, 90)], checks)[0], original[1:]+["z"])

    def test_bound_and_no_alternative_leave_selection_intact(self):
        self.assertEqual(self.pick([])[1].tested, 0)
        keys, screen = self.pick([photo(str(i), 3, 0) for i in range(100)])
        self.assertEqual(keys, ["a", "b"])
        self.assertEqual(screen.alternatives, selection.ALTERNATIVES)

    def test_validate_replacements_and_skips(self):
        data = dict(tested=2, weak=2, alternatives=2, replaced=2, analyzed=1, analyzedIds=["c"], withSamples=1)
        photos = dict(notSelected=2, skipped=1, missingOnly=1)
        report = dict(selected=2, analyzed=1, analyzedIds=["c"], diagnostics=dict(preflight=data, photos=photos))
        selection.validate(report, 2)
        for change in (dict(weak=0), dict(tested=True), dict(alternatives=9), dict(analyzedIds=["x"]),
                       dict(analyzedIds=["c","c"]), dict(withSamples=2), dict(analyzed=0, analyzedIds=[])):
            report["diagnostics"]["preflight"] = dict(data, **change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                selection.validate(report, 2)
